import { Bill, CalendarEvent, Task } from '../types';
import { formatCurrency } from './financeUtils';

export interface BriefingHighlight {
  id: string;
  domain: 'tasks' | 'calendar' | 'finance';
  tone: 'info' | 'warning' | 'positive';
  text: string;
}

export interface DailyBriefing {
  periodLabel: string;
  headline: string;
  highlights: BriefingHighlight[];
  copilotPrompt: string;
}

export interface IntelligenceInput {
  tasks: Task[];
  events: CalendarEvent[];
  bills: Bill[];
  currentSpending: number;
  budgetLimit: number;
  allowFinanceContext: boolean;
  now?: Date;
}

/**
 * Stage 7.0 Cross-Module Intelligence Engine.
 * Synthesizes real Tasks, Calendar, and (when authorized) Finance state
 * into a concise, actionable daily briefing.
 */
export function generateDailyBriefing(input: IntelligenceInput): DailyBriefing {
  const now = input.now ?? new Date();
  const hour = now.getHours();
  const todayIso = now.toISOString().slice(0, 10);

  const periodLabel =
    hour < 12 ? 'Morning Briefing' : hour < 17 ? 'Afternoon Check-In' : 'Evening Wrap-Up';

  const openTasks = input.tasks.filter((t) => !t.completed);
  const overdueTasks = openTasks.filter((t) => Boolean(t.dueDate && t.dueDate < todayIso));
  const highPriorityOpen = openTasks.filter(
    (t) => t.priority === 'urgent' || t.priority === 'high'
  );
  const todayEvents = input.events.filter((e) => e.date === todayIso);
  const unpaidBills = input.bills.filter((b) => !b.isPaid);

  const highlights: BriefingHighlight[] = [];

  if (overdueTasks.length > 0) {
    highlights.push({
      id: 'overdue',
      domain: 'tasks',
      tone: 'warning',
      text: `${overdueTasks.length} overdue ${overdueTasks.length === 1 ? 'task needs' : 'tasks need'} attention today.`,
    });
  } else if (highPriorityOpen.length > 0) {
    highlights.push({
      id: 'priority',
      domain: 'tasks',
      tone: 'info',
      text: `Top focus: "${highPriorityOpen[0].title}"${highPriorityOpen.length > 1 ? ` (+${highPriorityOpen.length - 1} more)` : ''}.`,
    });
  } else if (openTasks.length === 0) {
    highlights.push({
      id: 'all-clear',
      domain: 'tasks',
      tone: 'positive',
      text: 'All tasks are completed — great momentum today.',
    });
  }

  if (todayEvents.length > 0) {
    highlights.push({
      id: 'calendar',
      domain: 'calendar',
      tone: 'info',
      text: `${todayEvents.length} ${todayEvents.length === 1 ? 'event' : 'events'} on your calendar today (next: ${todayEvents[0].title}).`,
    });
  } else {
    highlights.push({
      id: 'calendar-open',
      domain: 'calendar',
      tone: 'positive',
      text: 'Open calendar today — ideal window for deep work.',
    });
  }

  if (input.allowFinanceContext) {
    if (input.budgetLimit > 0 && input.currentSpending >= input.budgetLimit * 0.85) {
      highlights.push({
        id: 'budget-alert',
        domain: 'finance',
        tone: 'warning',
        text: `Spending is at ${formatCurrency(input.currentSpending)} of your ${formatCurrency(input.budgetLimit)} budget.`,
      });
    } else if (unpaidBills.length > 0) {
      highlights.push({
        id: 'bills',
        domain: 'finance',
        tone: 'info',
        text: `${unpaidBills.length} upcoming ${unpaidBills.length === 1 ? 'bill' : 'bills'} due (${unpaidBills[0].merchant}).`,
      });
    }
  }

  const headline =
    overdueTasks.length > 0
      ? `Clear ${overdueTasks.length} overdue ${overdueTasks.length === 1 ? 'item' : 'items'} first, then protect your schedule.`
      : openTasks.length > 0
        ? `You have ${openTasks.length} open ${openTasks.length === 1 ? 'task' : 'tasks'} and ${todayEvents.length} ${todayEvents.length === 1 ? 'event' : 'events'} today.`
        : 'Your workspace is clear and ready for what matters next.';

  const copilotPrompt =
    overdueTasks.length > 0
      ? 'Help me prioritize my overdue tasks and plan the rest of today.'
      : 'Help me organize my top priorities and schedule for today.';

  return {
    periodLabel,
    headline,
    highlights: highlights.slice(0, 3),
    copilotPrompt,
  };
}
