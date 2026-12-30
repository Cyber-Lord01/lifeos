import React from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  ListChecks,
  MapPin,
  Video,
  X,
} from 'lucide-react-native';
import { Colors, Fonts as FontFamily } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import {
  AIActionType,
  AIPendingCalendarEventUpdateProposal,
  CopilotPendingActionState,
} from '../../types';
import {
  formatPendingTaskDueSummary,
  isPendingActionExpired,
} from '../../utils/aiActionUtils';

interface PendingTaskActionCardProps {
  messageId: string;
  action: CopilotPendingActionState;
  onConfirm?: (messageId: string, actionId: string) => void;
  onCancel?: (messageId: string, actionId: string) => void;
  onAskAgain?: () => void;
}

function capitalizeWord(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

interface CalendarUpdateDiffRow {
  key: string;
  label: string;
  beforeText: string;
  afterText: string;
}

function buildCalendarUpdateDiffRows(
  update: AIPendingCalendarEventUpdateProposal
): CalendarUpdateDiffRow[] {
  const rows: CalendarUpdateDiffRow[] = [];
  const { before, after, changed_fields } = update;
  let emittedTime = false;

  for (const field of changed_fields) {
    if (field === 'start_time' || field === 'end_time') {
      if (emittedTime) continue;
      emittedTime = true;
      rows.push({
        key: 'time',
        label: 'Time',
        beforeText: `${before.start_time} - ${before.end_time}`,
        afterText: `${after.start_time} - ${after.end_time}`,
      });
      continue;
    }

    switch (field) {
      case 'title':
        rows.push({
          key: 'title',
          label: 'Title',
          beforeText: before.title,
          afterText: after.title,
        });
        break;
      case 'date':
        rows.push({
          key: 'date',
          label: 'Date',
          beforeText: before.date,
          afterText: after.date,
        });
        break;
      case 'category':
        rows.push({
          key: 'category',
          label: 'Category',
          beforeText: capitalizeWord(before.category) ?? before.category,
          afterText: capitalizeWord(after.category) ?? after.category,
        });
        break;
      case 'location':
        rows.push({
          key: 'location',
          label: 'Location',
          beforeText: before.location ?? 'None',
          afterText: after.location ?? 'None',
        });
        break;
      case 'description':
        rows.push({
          key: 'description',
          label: 'Notes',
          beforeText: before.description ?? 'None',
          afterText: after.description ?? 'None',
        });
        break;
      case 'has_video_call':
        rows.push({
          key: 'has_video_call',
          label: 'Video Call',
          beforeText: before.has_video_call ? 'Yes' : 'No',
          afterText: after.has_video_call ? 'Yes' : 'No',
        });
        break;
      case 'is_deep_work':
        rows.push({
          key: 'is_deep_work',
          label: 'Deep Work',
          beforeText: before.is_deep_work ? 'Yes' : 'No',
          afterText: after.is_deep_work ? 'Yes' : 'No',
        });
        break;
      case 'focus_mode_on':
        rows.push({
          key: 'focus_mode_on',
          label: 'Focus Mode',
          beforeText: before.focus_mode_on ? 'On' : 'Off',
          afterText: after.focus_mode_on ? 'On' : 'Off',
        });
        break;
      default:
        break;
    }
  }

  return rows;
}

function getStatusBadgeConfig(
  effectiveStatus: CopilotPendingActionState['status'],
  actionType: AIActionType
): {
  label: string;
  pillStyle: object;
  textStyle: object;
} {
  switch (effectiveStatus) {
    case 'executed':
      return {
        label:
          actionType === 'complete_task'
            ? 'Completed'
            : actionType === 'update_calendar_event'
              ? 'Updated'
              : actionType === 'delete_calendar_event'
                ? 'Deleted'
                : 'Created',
        pillStyle: styles.badgeExecuted,
        textStyle: styles.badgeExecutedText,
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        pillStyle: styles.badgeNeutral,
        textStyle: styles.badgeNeutralText,
      };
    case 'expired':
      return {
        label: 'Expired',
        pillStyle: styles.badgeWarning,
        textStyle: styles.badgeWarningText,
      };
    case 'unavailable':
      return {
        label: 'Unavailable',
        pillStyle: styles.badgeNeutral,
        textStyle: styles.badgeNeutralText,
      };
    case 'error':
      return {
        label: 'Action Error',
        pillStyle: styles.badgeError,
        textStyle: styles.badgeErrorText,
      };
    case 'confirming':
      return {
        label: actionType === 'delete_calendar_event' ? 'Deleting...' : 'Confirming...',
        pillStyle: styles.badgePending,
        textStyle: styles.badgePendingText,
      };
    case 'cancelling':
      return {
        label: 'Cancelling...',
        pillStyle: styles.badgeNeutral,
        textStyle: styles.badgeNeutralText,
      };
    case 'pending':
    default:
      return {
        label: 'Awaiting Confirmation',
        pillStyle: styles.badgePending,
        textStyle: styles.badgePendingText,
      };
  }
}

/**
 * Renders the structured backend-issued Task confirmation card inside a Copilot message.
 * Keeps proposed write details transparent and requires explicit confirmation prior to creation.
 */
export const PendingTaskActionCard: React.FC<PendingTaskActionCardProps> = ({
  messageId,
  action,
  onConfirm,
  onCancel,
  onAskAgain,
}) => {
  const { colors, isDark } = useTheme();
  const isCompleteAction = action.actionType === 'complete_task';
  const isCalendarCreateAction = action.actionType === 'create_calendar_event';
  const isCalendarUpdateAction = action.actionType === 'update_calendar_event';
  const isCalendarDeleteAction = action.actionType === 'delete_calendar_event';
  const isCalendarAction =
    isCalendarCreateAction || isCalendarUpdateAction || isCalendarDeleteAction;
  const proposedTask = action.proposedTask;
  const proposedCompletion = action.proposedCompletion;
  const proposedCalendarEvent = action.proposedCalendarEvent;
  const proposedCalendarEventUpdate = action.proposedCalendarEventUpdate;
  const proposedCalendarEventDelete = action.proposedCalendarEventDelete;

  if (action.actionType === 'create_task' && !proposedTask) {
    return null;
  }
  if (isCompleteAction && !proposedCompletion) {
    return null;
  }
  if (isCalendarCreateAction && !proposedCalendarEvent) {
    return null;
  }
  if (isCalendarUpdateAction && !proposedCalendarEventUpdate) {
    return null;
  }
  if (isCalendarDeleteAction && !proposedCalendarEventDelete) {
    return null;
  }

  const locallyExpired =
    action.status === 'pending' && isPendingActionExpired(action.expiresAt);
  const effectiveStatus: CopilotPendingActionState['status'] = locallyExpired
    ? 'expired'
    : action.status;

  const isInFlight =
    effectiveStatus === 'confirming' || effectiveStatus === 'cancelling';
  const isTerminal =
    effectiveStatus === 'executed' ||
    effectiveStatus === 'cancelled' ||
    effectiveStatus === 'expired' ||
    effectiveStatus === 'unavailable';

  const canConfirm =
    effectiveStatus === 'pending' ||
    isInFlight ||
    (effectiveStatus === 'error' && action.retryable !== false);
  const canCancel =
    effectiveStatus === 'pending' ||
    isInFlight ||
    effectiveStatus === 'error';

  const badge = getStatusBadgeConfig(effectiveStatus, action.actionType);
  const displayTitle = isCalendarDeleteAction
    ? proposedCalendarEventDelete!.event.title
    : isCalendarUpdateAction
      ? proposedCalendarEventUpdate!.after.title
      : isCalendarCreateAction
        ? proposedCalendarEvent!.title
        : isCompleteAction
          ? proposedCompletion!.title
          : proposedTask!.title;
  const dueSummary = !isCalendarAction
    ? isCompleteAction
      ? formatPendingTaskDueSummary({ due_date: proposedCompletion!.due_date })
      : formatPendingTaskDueSummary(proposedTask!)
    : null;
  const priorityValue = !isCalendarAction
    ? isCompleteAction
      ? proposedCompletion!.priority
      : proposedTask!.priority
    : undefined;
  const priorityLabel = capitalizeWord(priorityValue);
  const scheduleBucketValue = !isCalendarAction
    ? isCompleteAction
      ? proposedCompletion!.schedule_bucket
      : proposedTask!.schedule_bucket
    : undefined;
  const scheduleLabel = capitalizeWord(scheduleBucketValue);

  const domainLabel =
    !isCalendarAction && !isCompleteAction
      ? capitalizeWord(proposedTask!.domain)
      : null;
  const categoryLabel = isCalendarDeleteAction
    ? capitalizeWord(proposedCalendarEventDelete!.event.category)
    : isCalendarUpdateAction
      ? capitalizeWord(proposedCalendarEventUpdate!.after.category)
      : isCalendarCreateAction
        ? capitalizeWord(proposedCalendarEvent!.category)
        : !isCompleteAction
          ? proposedTask!.project_tag?.trim() || proposedTask!.category?.trim() || null
          : null;
  const ritualLabel =
    !isCalendarAction &&
    !isCompleteAction &&
    proposedTask!.ritual_time &&
    proposedTask!.ritual_time !== 'anytime'
      ? capitalizeWord(proposedTask!.ritual_time)
      : null;

  const scheduleSummaryParts = [scheduleLabel, ritualLabel].filter(Boolean);
  const scheduleSummary =
    scheduleSummaryParts.length > 0 ? scheduleSummaryParts.join(' · ') : null;

  const checklist =
    !isCalendarAction && !isCompleteAction && Array.isArray(proposedTask!.checklist)
      ? proposedTask!.checklist
      : [];

  const calendarConflicts =
    isCalendarUpdateAction && Array.isArray(proposedCalendarEventUpdate?.conflicting_events)
      ? proposedCalendarEventUpdate.conflicting_events
      : isCalendarCreateAction && Array.isArray(proposedCalendarEvent?.conflicting_events)
        ? proposedCalendarEvent.conflicting_events
        : [];
  const calendarUpdateDiffRows = isCalendarUpdateAction
    ? buildCalendarUpdateDiffRows(proposedCalendarEventUpdate!)
    : [];
  const calendarSchedulePreview = isCalendarDeleteAction
    ? proposedCalendarEventDelete!.event
    : isCalendarUpdateAction
      ? proposedCalendarEventUpdate!.after
      : proposedCalendarEvent;

  const webGlassCard: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(24px) saturate(185%)',
          WebkitBackdropFilter: 'blur(24px) saturate(185%)',
          boxShadow: isDark
            ? '0 10px 28px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255,255,255,0.16)'
            : '0 10px 28px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255,255,255,0.9)',
        } as unknown as ViewStyle)
      : undefined;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: isDark
            ? 'rgba(21, 23, 27, 0.68)'
            : 'rgba(251, 251, 253, 0.68)',
          borderColor: isDark
            ? 'rgba(255, 255, 255, 0.14)'
            : 'rgba(255, 255, 255, 0.88)',
        },
        webGlassCard,
      ]}
      testID={`pending-task-action-card-${action.actionId}`}
    >
      {/* Header Row */}
      <View style={styles.headerRow}>
        <Text style={[styles.overline, { color: colors.accentBlue }]}>
          {isCalendarDeleteAction
            ? 'PROPOSED CALENDAR DELETION'
            : isCalendarUpdateAction
              ? 'PROPOSED CALENDAR UPDATE'
              : isCalendarCreateAction
                ? 'PROPOSED CALENDAR EVENT'
                : isCompleteAction
                  ? 'PROPOSED TASK COMPLETION'
                  : 'PROPOSED TASK'}
        </Text>
        <View
          style={[styles.statusBadge, badge.pillStyle]}
          testID={`pending-task-status-${action.actionId}`}
        >
          <Text style={[styles.statusBadgeText, badge.textStyle]}>
            {badge.label}
          </Text>
        </View>
      </View>

      {/* Pre-confirmation clarity banner */}
      {!isTerminal && (
        <Text style={styles.preConfirmNotice}>
          {isCalendarDeleteAction
            ? 'Review this Calendar event carefully before confirming deletion.'
            : isCalendarUpdateAction
              ? 'This Calendar event will only be updated after you confirm.'
              : isCalendarCreateAction
                ? 'This Calendar event will only be created after you confirm.'
                : isCompleteAction
                  ? 'This existing Task will only be marked completed after you confirm.'
                  : 'This Task will only be created after you confirm.'}
        </Text>
      )}

      {/* Proposed Title & Description */}
      <View style={styles.bodySection}>
        <Text style={styles.taskTitle}>{displayTitle}</Text>
        {isCalendarUpdateAction &&
        proposedCalendarEventUpdate!.before.title !== proposedCalendarEventUpdate!.after.title ? (
          <Text style={styles.taskDescription} testID="calendar-update-previous-title">
            Previously: {proposedCalendarEventUpdate!.before.title}
          </Text>
        ) : null}
        {isCalendarDeleteAction && proposedCalendarEventDelete?.event.description ? (
          <Text style={styles.taskDescription}>
            {proposedCalendarEventDelete.event.description}
          </Text>
        ) : isCalendarUpdateAction && proposedCalendarEventUpdate?.after.description ? (
          <Text style={styles.taskDescription}>
            {proposedCalendarEventUpdate.after.description}
          </Text>
        ) : isCalendarCreateAction && proposedCalendarEvent?.description ? (
          <Text style={styles.taskDescription}>{proposedCalendarEvent.description}</Text>
        ) : !isCalendarAction && !isCompleteAction && proposedTask?.description ? (
          <Text style={styles.taskDescription}>{proposedTask.description}</Text>
        ) : null}
      </View>

      {/* Before -> After Diff Preview for Calendar Updates */}
      {isCalendarUpdateAction && calendarUpdateDiffRows.length > 0 ? (
        <View style={styles.checklistBox} testID="calendar-update-diff-list">
          <View style={styles.checklistHeader}>
            <Calendar size={13} color={Colors.secondary} strokeWidth={2} />
            <Text style={styles.checklistHeaderText}>Proposed Changes</Text>
          </View>
          {calendarUpdateDiffRows.map((row) => (
            <View key={row.key} style={styles.checklistItemRow} testID={`calendar-diff-${row.key}`}>
              <View style={styles.checklistBullet} />
              <Text style={styles.checklistItemText}>
                {row.label}: {row.beforeText} → {row.afterText}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Non-empty Structured Field Preview */}
      {isCalendarAction && calendarSchedulePreview ? (
        <View style={styles.metaChipsWrap}>
          <View style={styles.metaChip}>
            <Calendar size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
            <Text style={styles.metaChipText}>{calendarSchedulePreview.date}</Text>
          </View>

          <View style={styles.metaChip}>
            <Clock size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
            <Text style={styles.metaChipText}>
              {calendarSchedulePreview.start_time} - {calendarSchedulePreview.end_time}
            </Text>
          </View>

          {categoryLabel ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>{categoryLabel}</Text>
            </View>
          ) : null}

          {calendarSchedulePreview.location ? (
            <View style={styles.metaChip}>
              <MapPin size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
              <Text style={styles.metaChipText}>{calendarSchedulePreview.location}</Text>
            </View>
          ) : null}

          {calendarSchedulePreview.has_video_call ? (
            <View style={styles.metaChip}>
              <Video size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
              <Text style={styles.metaChipText}>Video Call</Text>
            </View>
          ) : null}

          {calendarSchedulePreview.is_deep_work ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>Deep Work</Text>
            </View>
          ) : null}
        </View>
      ) : (priorityLabel ||
        dueSummary ||
        scheduleSummary ||
        domainLabel ||
        categoryLabel ||
        isCompleteAction ||
        proposedTask?.is_priority ||
        proposedTask?.is_daily_goal ||
        proposedTask?.is_routine) && (
        <View style={styles.metaChipsWrap}>
          {isCompleteAction ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>
                Action: Mark as completed
              </Text>
            </View>
          ) : null}

          {priorityLabel ? (
            <View
              style={[
                styles.metaChip,
                (priorityValue === 'high' || priorityValue === 'urgent') &&
                  styles.metaChipUrgent,
              ]}
            >
              <Text
                style={[
                  styles.metaChipText,
                  (priorityValue === 'high' || priorityValue === 'urgent') &&
                    styles.metaChipTextUrgent,
                ]}
              >
                Priority: {priorityLabel}
              </Text>
            </View>
          ) : null}

          {dueSummary ? (
            <View style={styles.metaChip}>
              <Calendar size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
              <Text style={styles.metaChipText}>{dueSummary}</Text>
            </View>
          ) : null}

          {scheduleSummary ? (
            <View style={styles.metaChip}>
              <Clock size={12} color={Colors.onSurfaceVariant} strokeWidth={2} />
              <Text style={styles.metaChipText}>{scheduleSummary}</Text>
            </View>
          ) : null}

          {domainLabel ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>{domainLabel}</Text>
            </View>
          ) : null}

          {categoryLabel ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>{categoryLabel}</Text>
            </View>
          ) : null}

          {!isCompleteAction && proposedTask?.is_daily_goal ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>Daily Goal</Text>
            </View>
          ) : null}

          {!isCompleteAction && proposedTask?.is_routine ? (
            <View style={styles.metaChip}>
              <Text style={styles.metaChipText}>Routine</Text>
            </View>
          ) : null}
        </View>
      )}

      {/* Permanent Calendar Deletion Warning Banner */}
      {isCalendarDeleteAction && !isTerminal ? (
        <View style={styles.outcomeErrorBox} testID="pending-calendar-delete-warning">
          <AlertCircle size={14} color={Colors.error} strokeWidth={2.2} />
          <Text style={styles.outcomeErrorText}>
            This will permanently delete the Calendar event after you confirm.
          </Text>
        </View>
      ) : null}

      {/* Calendar Overlap Warning Banner (pre-confirmation disclosure) */}
      {isCalendarAction && calendarConflicts.length > 0 && !isTerminal ? (
        <View style={styles.outcomeWarningBox} testID="pending-calendar-conflicts">
          <AlertCircle size={14} color={Colors.warning} strokeWidth={2.2} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.outcomeWarningText}>
              Overlaps with existing calendar event{calendarConflicts.length > 1 ? 's' : ''}:
            </Text>
            {calendarConflicts.map((conflict, idx) => (
              <Text key={`${conflict.title}-${idx}`} style={styles.outcomeWarningText}>
                • {conflict.title} ({conflict.start_time} - {conflict.end_time})
              </Text>
            ))}
          </View>
        </View>
      ) : null}

      {/* Checklist Preview */}
      {checklist.length > 0 ? (
        <View style={styles.checklistBox}>
          <View style={styles.checklistHeader}>
            <ListChecks size={13} color={Colors.secondary} strokeWidth={2} />
            <Text style={styles.checklistHeaderText}>
              Checklist ({checklist.length})
            </Text>
          </View>
          {checklist.map((item) => (
            <View key={item.id} style={styles.checklistItemRow}>
              <View style={styles.checklistBullet} />
              <Text style={styles.checklistItemText}>{item.title}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* Authoritative Terminal / Status Banner */}
      {effectiveStatus === 'executed' ? (
        <View style={styles.outcomeSuccessBox} testID="pending-task-outcome-executed">
          <Check size={14} color={Colors.success} strokeWidth={2.4} />
          <Text style={styles.outcomeSuccessText}>
            {action.statusMessage ||
              (isCalendarDeleteAction
                ? `Deleted "${action.deletedEventTitle || displayTitle}" and removed it from your Calendar.`
                : isCalendarUpdateAction
                  ? `Updated "${action.updatedEventTitle || displayTitle}" and synced it with your Calendar.`
                  : isCalendarCreateAction
                    ? `Created "${action.createdEventTitle || displayTitle}" and synced it with your Calendar.`
                    : isCompleteAction
                      ? `Completed "${action.completedTaskTitle || displayTitle}" and synced it with your Tasks.`
                      : `Created "${action.createdTaskTitle || displayTitle}" and synced it with your Tasks.`)}
          </Text>
        </View>
      ) : null}

      {effectiveStatus === 'cancelled' ? (
        <View style={styles.outcomeNeutralBox} testID="pending-task-outcome-cancelled">
          <X size={14} color={Colors.onSurfaceVariant} strokeWidth={2.2} />
          <Text style={styles.outcomeNeutralText}>
            {action.statusMessage ||
              (isCalendarDeleteAction
                ? 'Cancelled — Calendar event was not deleted.'
                : isCalendarUpdateAction
                  ? 'Cancelled — Calendar event was not updated.'
                  : isCalendarCreateAction
                    ? 'Cancelled — no Calendar event was created.'
                    : isCompleteAction
                      ? 'Cancelled — task was not marked completed.'
                      : 'Cancelled — no Task was created.')}
          </Text>
        </View>
      ) : null}

      {(effectiveStatus === 'expired' || effectiveStatus === 'unavailable') ? (
        <View style={styles.outcomeWarningBox} testID={`pending-task-outcome-${effectiveStatus}`}>
          <Clock size={14} color={Colors.warning} strokeWidth={2.2} />
          <Text style={styles.outcomeWarningText}>
            {action.statusMessage ||
              (effectiveStatus === 'expired'
                ? isCalendarDeleteAction
                  ? 'This Calendar deletion proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
                  : isCalendarUpdateAction
                    ? 'This Calendar update proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
                    : isCalendarCreateAction
                      ? 'This Calendar event proposal expired before confirmation. Ask Copilot to prepare a new event if needed.'
                      : isCompleteAction
                        ? 'This Task completion proposal expired before confirmation. Ask Copilot to prepare a new proposal if needed.'
                        : 'This Task proposal expired before confirmation. Ask Copilot to prepare a new Task if needed.'
                : isCalendarDeleteAction
                  ? 'This Calendar deletion proposal is no longer available.'
                  : isCalendarUpdateAction
                    ? 'This Calendar update proposal is no longer available.'
                    : isCalendarCreateAction
                      ? 'This Calendar event proposal is no longer available.'
                      : 'This Task proposal is no longer available.')}
          </Text>
        </View>
      ) : null}

      {/* Action Error Banner */}
      {effectiveStatus === 'error' && action.errorMessage ? (
        <View style={styles.outcomeErrorBox} testID="pending-task-outcome-error">
          <AlertCircle size={14} color={Colors.error} strokeWidth={2.2} />
          <Text style={styles.outcomeErrorText}>{action.errorMessage}</Text>
        </View>
      ) : null}

      {/* Explicit Confirmation / Cancellation Buttons */}
      {!isTerminal && (canConfirm || canCancel) ? (
        <View style={styles.actionsRow}>
          {canConfirm ? (
            <Pressable
              onPress={() => onConfirm?.(messageId, action.actionId)}
              disabled={isInFlight || !onConfirm}
              style={({ pressed }) => [
                styles.confirmBtn,
                isCalendarDeleteAction && styles.confirmDeleteBtn,
                isInFlight && styles.btnDisabled,
                pressed && !isInFlight && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                effectiveStatus === 'confirming'
                  ? isCalendarDeleteAction
                    ? 'Deleting Calendar Event'
                    : isCalendarUpdateAction
                      ? 'Confirming Calendar Update'
                      : isCalendarCreateAction
                        ? 'Confirming Calendar Event'
                        : isCompleteAction
                          ? 'Completing Task'
                          : 'Confirming Task'
                  : effectiveStatus === 'error'
                    ? isCalendarDeleteAction
                      ? 'Retry Confirm Calendar Deletion'
                      : isCalendarUpdateAction
                        ? 'Retry Confirm Calendar Update'
                      : isCalendarDeleteAction
                        ? 'Retry Confirm Calendar Deletion'
                        : isCalendarCreateAction
                          ? 'Retry Confirm Calendar Event'
                          : 'Retry Confirm Task'
                    : isCalendarDeleteAction
                      ? 'Confirm Delete'
                      : isCalendarUpdateAction
                        ? 'Confirm calendar event update'
                        : isCalendarCreateAction
                          ? 'Confirm Event'
                          : isCompleteAction
                            ? 'Confirm Completion'
                            : 'Confirm Task'
              }
              accessibilityState={{ disabled: isInFlight }}
              testID="confirm-pending-task-btn"
              hitSlop={6}
            >
              {effectiveStatus === 'confirming' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Check size={14} color="#FFFFFF" strokeWidth={2.4} />
              )}
              <Text style={styles.confirmBtnText}>
                {effectiveStatus === 'confirming'
                  ? isCalendarDeleteAction
                    ? 'Deleting...'
                    : 'Confirming...'
                  : effectiveStatus === 'error'
                    ? 'Retry Confirm'
                    : isCalendarDeleteAction
                      ? 'Confirm Delete'
                      : isCalendarUpdateAction
                        ? 'Confirm Update'
                        : isCalendarCreateAction
                          ? 'Confirm Event'
                          : isCompleteAction
                            ? 'Confirm Completion'
                            : 'Confirm Task'}
              </Text>
            </Pressable>
          ) : null}

          {canCancel ? (
            <Pressable
              onPress={() => onCancel?.(messageId, action.actionId)}
              disabled={isInFlight || !onCancel}
              style={({ pressed }) => [
                styles.cancelBtn,
                isInFlight && styles.btnDisabled,
                pressed && !isInFlight && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                effectiveStatus === 'cancelling' ? 'Cancelling Proposal' : 'Cancel'
              }
              accessibilityState={{ disabled: isInFlight }}
              testID="cancel-pending-task-btn"
              hitSlop={6}
            >
              <Text style={styles.cancelBtnText}>
                {effectiveStatus === 'cancelling' ? 'Cancelling...' : 'Cancel'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : (effectiveStatus === 'expired' || effectiveStatus === 'unavailable') && onAskAgain ? (
        <View style={styles.actionsRow}>
          <Pressable
            testID="ask-again-pending-action-btn"
            onPress={onAskAgain}
            style={({ pressed }) => [
              styles.confirmBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Ask Copilot again to renew this proposal"
            hitSlop={6}
          >
            <Text style={styles.confirmBtnText}>Ask again</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    marginTop: 12,
    backgroundColor: '#14141D',
    borderRadius: 20,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingBottom: 9,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.07)',
  },
  overline: {
    fontFamily: FontFamily.semiBold,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 0.75,
    color: 'rgba(148, 163, 184, 0.86)',
    textTransform: 'uppercase',
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 14,
  },
  badgePending: {
    backgroundColor: 'rgba(91, 90, 247, 0.22)',
  },
  badgePendingText: {
    color: '#A5B4FC',
  },
  badgeExecuted: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
  },
  badgeExecutedText: {
    color: '#4ADE80',
  },
  badgeWarning: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
  },
  badgeWarningText: {
    color: '#FBBF24',
  },
  badgeError: {
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
  },
  badgeErrorText: {
    color: '#F87171',
  },
  badgeNeutral: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  badgeNeutralText: {
    color: '#94A3B8',
  },
  preConfirmNotice: {
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 17,
    color: 'rgba(148, 163, 184, 0.78)',
  },
  bodySection: {
    gap: 4,
  },
  taskTitle: {
    fontFamily: FontFamily.semiBold,
    fontSize: 15.5,
    lineHeight: 22,
    color: '#F8FAFC',
  },
  taskDescription: {
    fontFamily: FontFamily.regular,
    fontSize: 13.5,
    lineHeight: 19,
    color: 'rgba(203, 213, 225, 0.74)',
  },
  metaChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: Colors.surfaceContainerLowest,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.35)',
    maxWidth: '100%',
  },
  metaChipUrgent: {
    backgroundColor: Colors.errorContainer,
    borderColor: 'rgba(186, 26, 26, 0.2)',
  },
  metaChipText: {
    fontFamily: FontFamily.medium,
    fontSize: 11,
    lineHeight: 15,
    color: Colors.onSurfaceVariant,
    flexShrink: 1,
  },
  metaChipTextUrgent: {
    color: Colors.error,
  },
  checklistBox: {
    backgroundColor: Colors.surfaceContainerLowest,
    borderRadius: 12,
    padding: 10,
    gap: 5,
    borderWidth: 1,
    borderColor: 'rgba(194, 200, 197, 0.25)',
  },
  checklistHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  checklistHeaderText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 11,
    lineHeight: 15,
    color: Colors.secondary,
  },
  checklistItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
  },
  checklistBullet: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.primary,
    marginTop: 6,
  },
  checklistItemText: {
    flex: 1,
    fontFamily: FontFamily.regular,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.onSurface,
  },
  outcomeSuccessBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    padding: 10,
    borderRadius: 12,
    backgroundColor: Colors.successContainer,
  },
  outcomeSuccessText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.success,
  },
  outcomeNeutralBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    padding: 10,
    borderRadius: 12,
    backgroundColor: Colors.surfaceContainerHighest,
  },
  outcomeNeutralText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.onSurfaceVariant,
  },
  outcomeWarningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    padding: 10,
    borderRadius: 12,
    backgroundColor: Colors.warningContainer,
  },
  outcomeWarningText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.warning,
  },
  outcomeErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    padding: 10,
    borderRadius: 12,
    backgroundColor: Colors.errorContainer,
  },
  outcomeErrorText: {
    flex: 1,
    fontFamily: FontFamily.medium,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.error,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 2,
  },
  confirmBtn: {
    flex: 1,
    minWidth: 132,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: '#5B5AF7',
  },
  confirmDeleteBtn: {
    backgroundColor: Colors.error,
  },
  confirmBtnText: {
    fontFamily: FontFamily.semiBold,
    fontSize: 13,
    lineHeight: 17,
    color: '#FFFFFF',
    textAlign: 'center',
  },
  cancelBtn: {
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontFamily: FontFamily.medium,
    fontSize: 13,
    lineHeight: 17,
    color: '#E2E8F0',
  },
  btnDisabled: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
});
