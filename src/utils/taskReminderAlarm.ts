import { Platform } from 'react-native';
import { Task } from '../types';

const firedAlarmKeys = new Set<string>();

/**
 * Plays a gentle two-tone chime using the browser Web Audio API.
 */
export function playReminderChime(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [880, 1174.66].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.36);
    });
  } catch {
    // Ignore autoplay/audio restrictions
  }
}

function parseTimeSlotToHHMM(slot?: string): string | null {
  if (!slot) return null;
  const trimmed = slot.trim().toUpperCase();
  const ampm = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = parseInt(ampm[2], 10);
    if (ampm[3] === 'PM' && h < 12) h += 12;
    if (ampm[3] === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const h24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (h24) {
    return `${String(parseInt(h24[1], 10)).padStart(2, '0')}:${h24[2]}`;
  }
  return null;
}

/**
 * Checks open tasks with reminderEnabled and fires a chime + browser notification
 * when their scheduled time matches the current minute.
 */
export function checkAndFireTaskAlarms(
  tasks: Task[],
  onInAppAlert?: (title: string) => void,
  now: Date = new Date()
): void {
  const todayIso = now.toISOString().slice(0, 10);
  const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  for (const task of tasks) {
    if (task.completed || !task.reminderEnabled) continue;
    if (task.dueDate && task.dueDate !== todayIso) continue;
    const targetHHMM = parseTimeSlotToHHMM(task.timeSlot);
    if (!targetHHMM || targetHHMM !== currentHHMM) continue;

    const key = `${task.id}-${todayIso}-${currentHHMM}`;
    if (firedAlarmKeys.has(key)) continue;
    firedAlarmKeys.add(key);

    playReminderChime();
    if (Platform.OS === 'web' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification('LifeOS Task Reminder', {
          body: `${task.title} (${task.timeSlot})`,
          icon: '/icon-192.png',
        });
      } catch {
        // Ignore notification errors
      }
    }
    onInAppAlert?.(`Reminder: ${task.title} (${task.timeSlot})`);
  }
}
