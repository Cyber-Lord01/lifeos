import { Bill, CalendarEvent, Task } from '../types';
import { formatCurrency } from './financeUtils';

export interface AppNotificationItem {
  id: string;
  category: 'task' | 'calendar' | 'bill' | 'briefing';
  title: string;
  subtitle: string;
  tone: 'info' | 'warning' | 'positive';
  route: string;
}

export interface NotificationInput {
  tasks: Task[];
  events: CalendarEvent[];
  bills: Bill[];
  now?: Date;
}

/**
 * Generates deduplicated, real-time notifications from actual workspace data.
 */
export function buildLiveNotifications(input: NotificationInput): AppNotificationItem[] {
  const now = input.now ?? new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const items: AppNotificationItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: AppNotificationItem) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  };

  // 1. Overdue tasks
  const overdue = input.tasks.filter(
    (t) => !t.completed && Boolean(t.dueDate && t.dueDate < todayIso)
  );
  if (overdue.length > 0) {
    pushUnique({
      id: `overdue-tasks-${overdue.length}`,
      category: 'task',
      title: `${overdue.length} Overdue ${overdue.length === 1 ? 'Task' : 'Tasks'}`,
      subtitle: overdue
        .slice(0, 2)
        .map((t) => t.title)
        .join(' · '),
      tone: 'warning',
      route: '/(tabs)/tasks',
    });
  }

  // 2. High-priority open tasks due today
  const dueToday = input.tasks.filter(
    (t) => !t.completed && t.dueDate === todayIso
  );
  if (dueToday.length > 0) {
    pushUnique({
      id: `today-tasks-${dueToday.length}`,
      category: 'task',
      title: `${dueToday.length} ${dueToday.length === 1 ? 'Task' : 'Tasks'} Due Today`,
      subtitle: dueToday[0].title,
      tone: 'info',
      route: '/(tabs)/tasks',
    });
  }

  // 3. Today's calendar events
  const todayEvents = input.events.filter((e) => e.date === todayIso);
  for (const ev of todayEvents.slice(0, 2)) {
    pushUnique({
      id: `event-${ev.id}`,
      category: 'calendar',
      title: ev.title,
      subtitle: `${ev.startTime} – ${ev.endTime} · Today`,
      tone: 'info',
      route: '/(tabs)/calendar',
    });
  }

  // 4. Upcoming unpaid bills
  const unpaidBills = input.bills.filter((b) => !b.isPaid);
  for (const bill of unpaidBills.slice(0, 2)) {
    pushUnique({
      id: `bill-${bill.id}`,
      category: 'bill',
      title: `Bill Due: ${bill.merchant}`,
      subtitle: `${formatCurrency(bill.amount)} · Due ${bill.dueDate || 'soon'}`,
      tone: 'warning',
      route: '/(tabs)/finance',
    });
  }

  // 5. Daily Briefing shortcut
  pushUnique({
    id: `briefing-${todayIso}`,
    category: 'briefing',
    title: 'Daily Briefing Ready',
    subtitle: 'Ask Copilot to organize your priorities and schedule.',
    tone: 'positive',
    route: '/copilot',
  });

  return items;
}
