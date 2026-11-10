import {
  Task,
  CalendarEvent,
  Bill,
  SubscriptionService,
  ChatMessage,
  BentoAction,
} from '../types';
import { formatCurrency, calculateSubscriptionsSummary } from '../utils/financeUtils';

export type AssistantIntent =
  | 'organize_week'
  | 'summarize_priorities'
  | 'explain_progress'
  | 'upcoming_commitments'
  | 'plan_lunch_break'
  | 'optimize_deep_work'
  | 'spending_and_budget'
  | 'review_subscriptions'
  | 'upcoming_bills'
  | 'propose_complete_task'
  | 'propose_reschedule_event'
  | 'propose_pay_bill'
  | 'propose_create_reminder'
  | 'general_assistance';

export interface AssistantContextSnapshot {
  userName: string;
  tasks: Task[];
  priorityTasks: Task[];
  activeTasksCount: number;
  completedTasksCount: number;
  totalTasksCount: number;
  momentumPercentage: number;
  events: CalendarEvent[];
  meetingsCount: number;
  bills: Bill[];
  subscriptions: SubscriptionService[];
  budgetLimit: number;
  currentSpending: number;
  monthlyIncome: number;
  netSavings: number;
}

export interface AssistantQuickPrompt {
  id: string;
  label: string;
  query: string;
  iconName: 'timeline' | 'restaurant' | 'card' | 'hourglass' | 'check' | 'wallet';
}

export const SUGGESTED_COMPANION_PROMPTS: AssistantQuickPrompt[] = [
  {
    id: 'qp-1',
    label: 'Help me organise my week',
    query: 'Help me organise my week.',
    iconName: 'timeline',
  },
  {
    id: 'qp-2',
    label: 'Plan lunch break around meetings',
    query: 'Plan lunch break around meetings.',
    iconName: 'restaurant',
  },
  {
    id: 'qp-3',
    label: 'Review upcoming subscriptions',
    query: 'Review upcoming subscriptions.',
    iconName: 'card',
  },
  {
    id: 'qp-4',
    label: 'Optimize deep work hours',
    query: 'Optimize deep work hours.',
    iconName: 'hourglass',
  },
];

/**
 * Classifies natural-language user queries into deterministic LifeOS assistant intents.
 * Distinguishes read-only informational intents from state-mutating action proposals.
 */
export function recognizeAssistantIntent(rawQuery: string): AssistantIntent {
  const q = rawQuery.trim().toLowerCase();

  // State-mutating action proposal intents (require explicit user confirmation)
  if (
    (q.includes('pay') || q.includes('settle') || q.includes('pre-authorize') || q.includes('mark')) &&
    (q.includes('bill') || q.includes('nordic') || q.includes('energy') || q.includes('figma') || q.includes('equinox'))
  ) {
    return 'propose_pay_bill';
  }

  if (
    (q.includes('complete') || q.includes('finish') || q.includes('check off') || q.includes('mark')) &&
    (q.includes('task') || q.includes('roadmap') || q.includes('dental') || q.includes('accountant'))
  ) {
    return 'propose_complete_task';
  }

  if (
    q.includes('reschedule') ||
    q.includes('move meeting') ||
    q.includes('move my') ||
    q.includes('shift schedule') ||
    q.includes('conflict')
  ) {
    return 'propose_reschedule_event';
  }

  if (
    q.startsWith('remind me') ||
    q.startsWith('add task') ||
    q.startsWith('create task') ||
    q.includes('remind me to')
  ) {
    return 'propose_create_reminder';
  }

  // Informational / analytical intents
  if (q.includes('lunch') || q.includes('break')) {
    return 'plan_lunch_break';
  }

  if (q.includes('subscription') || q.includes('spotify') || q.includes('netflix')) {
    return 'review_subscriptions';
  }

  if (q.includes('deep work') || q.includes('focus hour') || q.includes('optimize')) {
    return 'optimize_deep_work';
  }

  if (q.includes('organise my week') || q.includes('organize my week') || q.includes('plan my week')) {
    return 'organize_week';
  }

  if (q.includes('progress') || q.includes('momentum') || q.includes('how am i doing')) {
    return 'explain_progress';
  }

  if (q.includes('task') || q.includes('priorit') || q.includes('todo') || q.includes('pending')) {
    return 'summarize_priorities';
  }

  if (
    q.includes('calendar') ||
    q.includes('schedule') ||
    q.includes('meeting') ||
    q.includes('appointment') ||
    q.includes('commitments')
  ) {
    return 'upcoming_commitments';
  }

  if (q.includes('bill') || q.includes('due')) {
    return 'upcoming_bills';
  }

  if (
    q.includes('spend') ||
    q.includes('budget') ||
    q.includes('finance') ||
    q.includes('money') ||
    q.includes('saving')
  ) {
    return 'spending_and_budget';
  }

  return 'general_assistance';
}

/**
 * Generates a structured assistant response message using live LifeOSContext data.
 * Never mutates application state directly; any requested state modification is attached
 * as a confirmation-gated BentoAction proposal.
 */
export function generateAssistantResponse(
  rawQuery: string,
  snapshot: AssistantContextSnapshot,
  timestamp: string
): ChatMessage {
  const intent = recognizeAssistantIntent(rawQuery);
  const unpaidBills = snapshot.bills.filter((b) => !b.isPaid);
  const primaryUnpaidBill =
    unpaidBills.find((b) => b.isDueTomorrow) || unpaidBills[0];
  const pendingPriorityTasks = snapshot.priorityTasks.filter((t) => !t.completed);
  const nextPendingTask =
    pendingPriorityTasks[0] || snapshot.tasks.find((t) => !t.completed);
  const todayEvents = snapshot.events.filter((e) => e.date === '2024-10-24');
  const remainingBudget = Math.max(0, snapshot.budgetLimit - snapshot.currentSpending);
  const budgetPct =
    snapshot.budgetLimit > 0
      ? Math.round((snapshot.currentSpending / snapshot.budgetLimit) * 100)
      : 0;

  switch (intent) {
    case 'organize_week': {
      const proposal: BentoAction = {
        id: `ba-${Date.now()}`,
        type: 'schedule_adjust',
        headerOverline: 'SMART ALIGNMENT',
        headerRightLabel: 'Thu, Oct 24',
        title: 'Optimal Deep Focus',
        description: '3.5h window between Design Sprint and Tennis',
        bullets: [
          {
            title: 'Optimal Deep Focus',
            subtitle: '3.5h window between Design Sprint and Tennis',
            dotTone: 'primary',
          },
          {
            title: 'Reallocated Routine',
            subtitle: primaryUnpaidBill
              ? `Shift ${primaryUnpaidBill.merchant} bill review to 2:15 PM`
              : 'Keep 2:15 PM open for mindful recovery',
            dotTone: 'secondary',
          },
        ],
        primaryActionLabel: 'Apply schedule adjustments',
        secondaryActionLabel: 'Customize',
        appliedLabel: 'Applied to Calendar',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${snapshot.activeTasksCount} tasks, ${snapshot.meetingsCount} appointments, and ${unpaidBills.length === 1 ? 'one upcoming utility payment' : `${unpaidBills.length} upcoming bills`}. Let's gently organize them around your open focus slots.`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'summarize_priorities': {
      const topTitles = pendingPriorityTasks
        .slice(0, 3)
        .map((t) => `• ${t.title} (${t.timeSlot || t.dueLabel || 'Today'})`)
        .join('\n');

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text:
          pendingPriorityTasks.length > 0
            ? `You have ${pendingPriorityTasks.length} priority ${pendingPriorityTasks.length === 1 ? 'task' : 'tasks'} remaining today (${snapshot.activeTasksCount} active across all buckets):\n${topTitles}`
            : `All high-priority tasks for today are complete! You have ${snapshot.activeTasksCount} upcoming routine or secondary tasks remaining.`,
        syncedBadgeText: `${snapshot.completedTasksCount} of ${snapshot.totalTasksCount} Daily Goals Completed`,
        timestamp,
      };
    }

    case 'explain_progress': {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Your daily momentum is at ${snapshot.momentumPercentage}% (${snapshot.completedTasksCount} of ${snapshot.totalTasksCount} daily milestones finished). ${nextPendingTask ? `Your next focus milestone is "${nextPendingTask.title}" scheduled for ${nextPendingTask.timeSlot || 'this afternoon'}.` : 'Every milestone for today is complete.'}`,
        syncedBadgeText: `Momentum: ${snapshot.momentumPercentage}% Complete`,
        timestamp,
      };
    }

    case 'upcoming_commitments': {
      const eventSummary = todayEvents
        .map(
          (e) =>
            `• ${e.startTime} – ${e.endTime}: ${e.calendarTitle || e.title}`
        )
        .join('\n');

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${todayEvents.length} scheduled blocks on Thursday, Oct 24 (${snapshot.meetingsCount} team meetings and 3.5 hrs of free space):\n${eventSummary}`,
        syncedBadgeText: 'Oct 24 Schedule Verified',
        timestamp,
      };
    }

    case 'plan_lunch_break': {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Your Design Sprint Review wraps up at 12:30 PM and your Deep Focus block begins at 3:00 PM. I've protected 01:15 PM – 02:00 PM for your Free Time & Lunch Block, including a 20-minute outdoor walk.`,
        syncedBadgeText: '01:15 PM Decompression Window Protected',
        timestamp,
      };
    }

    case 'optimize_deep_work': {
      const proposal: BentoAction = {
        id: `ba-dw-${Date.now()}`,
        type: 'schedule_adjust',
        headerOverline: 'FOCUS PROTECTION',
        headerRightLabel: '03:00 PM – 04:30 PM',
        title: 'Safeguard Q4 Financial Deep Work',
        description:
          'Keep Do Not Disturb active from 3:00 PM to 4:30 PM and align evening cardio to 7:45 PM (post-tennis).',
        bullets: [
          {
            title: '90-Min Uninterrupted Block',
            subtitle: 'Deep Focus: Financial Planning & Budget Q4',
            dotTone: 'primary',
          },
          {
            title: 'Evening Buffer',
            subtitle: 'Schedule Zone 2 cardio at 7:45 PM (after Tennis)',
            dotTone: 'secondary',
          },
        ],
        primaryActionLabel: 'Apply focus protection',
        secondaryActionLabel: 'Dismiss',
        appliedLabel: 'Focus Schedule Applied',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Your peak cognitive window today is between 2:30 PM and 5:00 PM. Would you like me to lock in your 90-minute Deep Focus block and shift evening routines to 7:45 PM?`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'spending_and_budget': {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `In October 2024, your spending is ${formatCurrency(snapshot.currentSpending)} of your ${formatCurrency(snapshot.budgetLimit)} monthly target (${budgetPct}% used), leaving ${formatCurrency(remainingBudget)} remaining. With ${formatCurrency(snapshot.monthlyIncome)} in income, your net savings stand at +${formatCurrency(snapshot.netSavings)}.`,
        syncedBadgeText: `${formatCurrency(remainingBudget)} Remaining in October Budget`,
        timestamp,
      };
    }

    case 'review_subscriptions': {
      const subSummary = calculateSubscriptionsSummary(snapshot.subscriptions);
      const subList = snapshot.subscriptions
        .filter((s) => s.isActive !== false)
        .map((s) => `${s.name} (${s.priceLabel})`)
        .join(', ');
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${subSummary.activeCount} active subscriptions totaling ${subSummary.formattedMonthlyCost}/mo.${subList ? ` Key recurring services include ${subList}.` : ''}`,
        syncedBadgeText: 'Active Subscriptions Audited',
        timestamp,
      };
    }

    case 'upcoming_bills': {
      if (unpaidBills.length === 0) {
        return {
          id: `msg-${Date.now()}`,
          sender: 'assistant',
          text: `All scheduled bills for the next 7 days have been settled! You have zero unpaid utility or subscription commitments remaining.`,
          syncedBadgeText: 'All Upcoming Bills Settled',
          timestamp,
        };
      }
      const billLines = unpaidBills
        .map((b) => `• ${b.merchant}: ${formatCurrency(b.amount)} (${b.dueDate})`)
        .join('\n');
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `You have ${unpaidBills.length} upcoming ${unpaidBills.length === 1 ? 'bill' : 'bills'} in the next 7 days:\n${billLines}`,
        timestamp,
      };
    }

    case 'propose_pay_bill': {
      if (!primaryUnpaidBill) {
        return {
          id: `msg-${Date.now()}`,
          sender: 'assistant',
          text: `All of your upcoming bills are already marked as paid in your October ledger.`,
          timestamp,
        };
      }
      const proposal: BentoAction = {
        id: `ba-bill-${Date.now()}`,
        type: 'bill_preauthorize',
        headerOverline: 'PAYMENT CONFIRMATION REQUIRED',
        headerRightLabel: formatCurrency(primaryUnpaidBill.amount),
        title: `Settle ${primaryUnpaidBill.merchant}`,
        description: `${primaryUnpaidBill.dueDate} • Records a single ${formatCurrency(primaryUnpaidBill.amount)} debit in October spending.`,
        bullets: [
          {
            title: primaryUnpaidBill.merchant,
            subtitle: `${formatCurrency(primaryUnpaidBill.amount)} • ${primaryUnpaidBill.dueDate}`,
            dotTone: 'primary',
          },
          {
            title: 'Budget Impact',
            subtitle: `Remaining budget becomes ${formatCurrency(Math.max(0, remainingBudget - primaryUnpaidBill.amount))}`,
            dotTone: 'secondary',
          },
        ],
        targetEntityId: primaryUnpaidBill.id,
        primaryActionLabel: `Confirm Payment (${formatCurrency(primaryUnpaidBill.amount)})`,
        secondaryActionLabel: 'Cancel',
        appliedLabel: `Paid ${formatCurrency(primaryUnpaidBill.amount)}`,
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Please confirm before I mark ${primaryUnpaidBill.merchant} (${formatCurrency(primaryUnpaidBill.amount)}) as paid and record the transaction in your October ledger:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'propose_complete_task': {
      if (!nextPendingTask) {
        return {
          id: `msg-${Date.now()}`,
          sender: 'assistant',
          text: `All of your tasks are already completed!`,
          timestamp,
        };
      }
      const proposal: BentoAction = {
        id: `ba-task-${Date.now()}`,
        type: 'complete_task',
        headerOverline: 'TASK COMPLETION CONFIRMATION',
        headerRightLabel: nextPendingTask.timeSlot || 'Today',
        title: nextPendingTask.title,
        description: `Marking this task complete will increase your daily momentum from ${snapshot.momentumPercentage}% to ${Math.min(100, Math.round(((snapshot.completedTasksCount + 1) / snapshot.totalTasksCount) * 100))}%.`,
        bullets: [
          {
            title: nextPendingTask.title,
            subtitle: `${nextPendingTask.projectTag || nextPendingTask.domain} • ${nextPendingTask.priority.toUpperCase()} priority`,
            dotTone: 'primary',
          },
        ],
        targetEntityId: nextPendingTask.id,
        primaryActionLabel: 'Confirm & Complete Task',
        secondaryActionLabel: 'Cancel',
        appliedLabel: 'Task Completed',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Would you like me to mark "${nextPendingTask.title}" as completed? Please confirm below:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'propose_reschedule_event': {
      const proposal: BentoAction = {
        id: `ba-resched-${Date.now()}`,
        type: 'schedule_adjust',
        headerOverline: 'SCHEDULE ADJUSTMENT PROPOSAL',
        headerRightLabel: 'Thu, Oct 24',
        title: 'Resolve Evening Overlap',
        description: 'Align 45-min Zone 2 cardio run for 7:45 PM after Tennis with Marcus.',
        bullets: [
          {
            title: '45-min Zone 2 cardio run',
            subtitle: 'Shift from 5:30 PM to 7:45 PM post-tennis slot',
            dotTone: 'primary',
          },
          {
            title: 'Deep Focus Protected',
            subtitle: '03:00 PM – 04:30 PM remains uninterrupted',
            dotTone: 'secondary',
          },
        ],
        primaryActionLabel: 'Confirm Reschedule',
        secondaryActionLabel: 'Cancel',
        appliedLabel: 'Schedule Updated',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `I found a timing overlap around your evening routine. Please confirm if you would like to apply this schedule adjustment:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'propose_create_reminder': {
      const cleanedTitle = rawQuery
        .replace(/^(remind me to|remind me|add task|create task)\s*/i, '')
        .trim();
      const reminderTitle =
        cleanedTitle.length > 2
          ? cleanedTitle.charAt(0).toUpperCase() + cleanedTitle.slice(1)
          : 'Call Marcus re: Court booking';

      const proposal: BentoAction = {
        id: `ba-create-${Date.now()}`,
        type: 'create_task',
        headerOverline: 'NEW REMINDER CONFIRMATION',
        headerRightLabel: '6:00 PM Routine',
        title: reminderTitle,
        description: 'Will be added to your Today Evening routine and synced with Tasks.',
        bullets: [
          {
            title: reminderTitle,
            subtitle: 'Personal • Evening Routine (6:00 PM)',
            dotTone: 'primary',
          },
        ],
        payloadTitle: reminderTitle,
        primaryActionLabel: 'Confirm & Add Reminder',
        secondaryActionLabel: 'Cancel',
        appliedLabel: 'Added to Tasks & Routine',
        applied: false,
      };

      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `I've prepared a new reminder for your 6:00 PM routine: "${reminderTitle}". Confirm below to add it to your task list:`,
        timestamp,
        bentoAction: proposal,
      };
    }

    case 'general_assistance':
    default: {
      return {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        text: `Here is your live LifeOS snapshot for Thursday, Oct 24: ${snapshot.completedTasksCount}/${snapshot.totalTasksCount} daily goals finished (${snapshot.momentumPercentage}% momentum), ${snapshot.meetingsCount} meetings on your calendar, and ${formatCurrency(remainingBudget)} remaining in your October budget. Ask me to summarize priorities, check bills, or propose a schedule adjustment anytime.`,
        syncedBadgeText: 'Live Context Synchronized',
        timestamp,
      };
    }
  }
}
