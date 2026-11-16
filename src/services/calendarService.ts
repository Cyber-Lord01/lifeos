import { API_ENDPOINTS } from '../constants/api';
import { CalendarEvent, CalendarEventCategory } from '../types';
import {
  calculateEventDurationMinutes,
  getDayNumber,
  getMonthShort,
} from '../utils/dateUtils';
import { apiClient } from './apiClient';
import { classifySyncError, SyncApiTransport } from './syncUtils';

export interface BackendCalendarEventCreatePayload {
  client_id: string;
  title: string;
  calendar_title: string | null;
  description: string | null;
  date: string;
  start_time: string;
  end_time: string;
  display_start_time: string | null;
  display_end_time: string | null;
  duration_minutes: number | null;
  category: string;
  tag_label: string | null;
  location: string | null;
  room_label: string | null;
  header_right_label: string | null;
  footer_left_label: string | null;
  footer_right_label: string | null;
  has_video_call: boolean;
  video_provider: string | null;
  attendees: string[];
  attendee_avatars: string[];
  extra_attendees_count: number | null;
  is_deep_work: boolean;
  focus_mode_on: boolean;
  is_tennis_habit: boolean;
}

export interface BackendCalendarEventResponse {
  id: number;
  user_id?: number;
  client_id: string;
  title: string;
  calendar_title?: string | null;
  description?: string | null;
  date: string;
  start_time: string;
  end_time: string;
  display_start_time?: string | null;
  display_end_time?: string | null;
  duration_minutes?: number | null;
  category: string;
  tag_label?: string | null;
  location?: string | null;
  room_label?: string | null;
  header_right_label?: string | null;
  footer_left_label?: string | null;
  footer_right_label?: string | null;
  has_video_call?: boolean;
  video_provider?: string | null;
  attendees?: string[] | null;
  attendee_avatars?: string[] | null;
  extra_attendees_count?: number | null;
  is_deep_work?: boolean;
  focus_mode_on?: boolean;
  is_tennis_habit?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface BackendCalendarEventSyncRequest {
  events: BackendCalendarEventCreatePayload[];
  deleted_client_ids: string[];
}

export interface BackendCalendarEventSyncResponse {
  events: BackendCalendarEventResponse[];
  deleted_client_ids: string[];
}

const VALID_CATEGORIES: ReadonlySet<string> = new Set([
  'work',
  'product',
  'finance',
  'health',
  'deep-work',
  'ritual',
  'personal',
]);

function normalizeIsoDateString(dateStr?: string): string {
  const trimmed = (dateStr || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

/**
 * Maps a frontend CalendarEvent entity into the FastAPI CalendarEventCreate payload.
 */
export function localEventToRemotePayload(
  event: CalendarEvent
): BackendCalendarEventCreatePayload {
  const safeTitle = (event.title || '').trim().slice(0, 160) || 'Untitled Event';
  const safeCalendarTitle = event.calendarTitle
    ? event.calendarTitle.trim().slice(0, 160)
    : safeTitle;
  const duration =
    typeof event.durationMinutes === 'number' && event.durationMinutes > 0
      ? Math.min(1440, Math.round(event.durationMinutes))
      : calculateEventDurationMinutes(event.startTime, event.endTime, 60);

  return {
    client_id: event.id,
    title: safeTitle,
    calendar_title: safeCalendarTitle,
    description:
      event.description !== undefined ? event.description.slice(0, 1000) : null,
    date: normalizeIsoDateString(event.date),
    start_time: (event.startTime || '09:00 AM').trim().slice(0, 20),
    end_time: (event.endTime || '10:00 AM').trim().slice(0, 20),
    display_start_time: event.displayStartTime
      ? event.displayStartTime.slice(0, 20)
      : null,
    display_end_time: event.displayEndTime
      ? event.displayEndTime.slice(0, 20)
      : null,
    duration_minutes: duration,
    category: VALID_CATEGORIES.has(event.category) ? event.category : 'work',
    tag_label: event.tagLabel ? event.tagLabel.slice(0, 50) : null,
    location: event.location ? event.location.slice(0, 200) : null,
    room_label: event.roomLabel ? event.roomLabel.slice(0, 120) : null,
    header_right_label: event.headerRightLabel
      ? event.headerRightLabel.slice(0, 80)
      : null,
    footer_left_label: event.footerLeftLabel
      ? event.footerLeftLabel.slice(0, 120)
      : null,
    footer_right_label: event.footerRightLabel
      ? event.footerRightLabel.slice(0, 120)
      : null,
    has_video_call: Boolean(event.hasVideoCall),
    video_provider: event.videoProvider ? event.videoProvider.slice(0, 50) : null,
    attendees: Array.isArray(event.attendees) ? event.attendees.map(String) : [],
    attendee_avatars: Array.isArray(event.attendeeAvatars)
      ? event.attendeeAvatars.map(String)
      : [],
    extra_attendees_count:
      typeof event.extraAttendeesCount === 'number' && event.extraAttendeesCount >= 0
        ? event.extraAttendeesCount
        : null,
    is_deep_work: Boolean(event.isDeepWork),
    focus_mode_on: Boolean(event.focusModeOn),
    is_tennis_habit: Boolean(event.isTennisHabit),
  };
}

/**
 * Maps a backend CalendarEventResponse record into the canonical frontend CalendarEvent,
 * preserving `client_id` as permanent `CalendarEvent.id` and deriving UI date labels.
 */
export function remoteEventToLocalEvent(
  remote: BackendCalendarEventResponse
): CalendarEvent {
  const category: CalendarEventCategory = VALID_CATEGORIES.has(remote.category || '')
    ? (remote.category as CalendarEventCategory)
    : 'work';

  const attendees =
    Array.isArray(remote.attendees) && remote.attendees.length > 0
      ? remote.attendees.map(String)
      : undefined;
  const attendeeAvatars =
    Array.isArray(remote.attendee_avatars) && remote.attendee_avatars.length > 0
      ? remote.attendee_avatars.map(String)
      : undefined;

  const durationMinutes =
    typeof remote.duration_minutes === 'number' && remote.duration_minutes > 0
      ? remote.duration_minutes
      : calculateEventDurationMinutes(remote.start_time, remote.end_time, 60);

  return {
    id: remote.client_id,
    backendId: remote.id,
    syncStatus: 'synced',
    lastSyncedAt: remote.updated_at || remote.created_at || new Date().toISOString(),
    syncError: undefined,
    title: remote.title,
    calendarTitle: remote.calendar_title || remote.title,
    description: remote.description || undefined,
    date: remote.date,
    monthShort: getMonthShort(remote.date),
    dayNumber: getDayNumber(remote.date),
    startTime: remote.start_time,
    endTime: remote.end_time,
    displayStartTime:
      remote.display_start_time ||
      remote.start_time.replace(/\s*(AM|PM)/i, '').padStart(5, '0'),
    displayEndTime: remote.display_end_time || remote.end_time,
    durationMinutes,
    category,
    tagLabel: remote.tag_label || undefined,
    location: remote.location || undefined,
    roomLabel: remote.room_label || undefined,
    headerRightLabel: remote.header_right_label || undefined,
    footerLeftLabel: remote.footer_left_label || undefined,
    footerRightLabel: remote.footer_right_label || undefined,
    hasVideoCall: Boolean(remote.has_video_call),
    videoProvider: remote.video_provider || undefined,
    attendees,
    attendeeAvatars,
    extraAttendeesCount:
      typeof remote.extra_attendees_count === 'number'
        ? remote.extra_attendees_count
        : undefined,
    isDeepWork: Boolean(remote.is_deep_work),
    focusModeOn: Boolean(remote.focus_mode_on),
    isTennisHabit: Boolean(remote.is_tennis_habit),
    createdAt: remote.created_at,
    updatedAt: remote.updated_at || remote.created_at,
  };
}

export class CalendarService {
  private readonly transport: SyncApiTransport;

  constructor(transport: SyncApiTransport = apiClient) {
    this.transport = transport;
  }

  async fetchEvents(): Promise<CalendarEvent[]> {
    const response = await this.transport.get<BackendCalendarEventResponse[]>(
      API_ENDPOINTS.CALENDAR_EVENTS
    );
    return Array.isArray(response) ? response.map(remoteEventToLocalEvent) : [];
  }

  async upsertEvent(event: CalendarEvent): Promise<CalendarEvent> {
    const payload = localEventToRemotePayload(event);
    const response = await this.transport.post<BackendCalendarEventResponse>(
      API_ENDPOINTS.CALENDAR_EVENTS,
      payload
    );
    return remoteEventToLocalEvent(response);
  }

  async patchEventByClientId(
    clientId: string,
    fullEvent: CalendarEvent
  ): Promise<CalendarEvent> {
    const payload = localEventToRemotePayload(fullEvent);
    try {
      const response = await this.transport.patch<BackendCalendarEventResponse>(
        API_ENDPOINTS.CALENDAR_EVENT_BY_CLIENT_ID(clientId),
        payload
      );
      return remoteEventToLocalEvent(response);
    } catch (err) {
      const classified = classifySyncError(err, 'calendar event');
      if (classified.category === 'not_found') {
        return this.upsertEvent(fullEvent);
      }
      throw err;
    }
  }

  async deleteEventByClientId(clientId: string): Promise<{ deleted: boolean }> {
    try {
      await this.transport.delete(
        API_ENDPOINTS.CALENDAR_EVENT_BY_CLIENT_ID(clientId)
      );
      return { deleted: true };
    } catch (err) {
      const classified = classifySyncError(err, 'calendar event');
      if (classified.category === 'not_found') {
        return { deleted: true };
      }
      throw err;
    }
  }

  async syncEventsBatch(
    pendingEvents: CalendarEvent[],
    deletedClientIds: string[]
  ): Promise<{ events: CalendarEvent[]; deletedClientIds: string[] }> {
    const requestPayload: BackendCalendarEventSyncRequest = {
      events: pendingEvents.map(localEventToRemotePayload),
      deleted_client_ids: deletedClientIds,
    };
    const response = await this.transport.post<BackendCalendarEventSyncResponse>(
      API_ENDPOINTS.CALENDAR_EVENTS_SYNC,
      requestPayload
    );
    return {
      events: Array.isArray(response?.events)
        ? response.events.map(remoteEventToLocalEvent)
        : [],
      deletedClientIds: Array.isArray(response?.deleted_client_ids)
        ? response.deleted_client_ids
        : deletedClientIds,
    };
  }
}

export const calendarService = new CalendarService();
