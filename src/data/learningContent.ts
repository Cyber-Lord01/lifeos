import type { TutorialModuleId } from '../services/learningService';

export type PracticeKind =
  | 'quick_actions_quiz'
  | 'task_name_priority'
  | 'task_schedule_alarm'
  | 'task_save_preview'
  | 'task_complete_check'
  | 'calendar_create_form'
  | 'calendar_save_preview'
  | 'finance_log_expense'
  | 'copilot_try_prompt'
  | 'copilot_approval_demo';

export interface TutorialStepDefinition {
  id: string;
  title: string;
  description: string;
  actionHint: string;
  route: string;
  targetIds?: string[];
  padding?: number;
  borderRadius?: number;
  practiceKind?: PracticeKind;
}

export interface TutorialModuleDefinition {
  id: TutorialModuleId;
  title: string;
  shortTitle: string;
  summary: string;
  estimatedMinutes: string;
  route: string;
  icon: 'home' | 'zap' | 'tasks' | 'calendar' | 'finance' | 'copilot' | 'profile';
  steps: TutorialStepDefinition[];
}

export interface AppOverviewItem {
  id: string;
  title: string;
  description: string;
  icon: 'home' | 'tasks' | 'calendar' | 'finance' | 'copilot';
}

export interface LearningFaqItem {
  id: string;
  moduleId: TutorialModuleId | 'general';
  question: string;
  answer: string;
}

export interface ContextualCopilotQuestion {
  id: string;
  label: string;
  prompt: string;
}

export const TUTORIAL_MODULES: readonly TutorialModuleDefinition[] = [
  {
    id: 'dashboard',
    title: 'Home Dashboard',
    shortTitle: 'Dashboard',
    summary: 'Understand your daily overview, progress counter, briefings, and priority list.',
    estimatedMinutes: '2 min',
    route: '/(tabs)',
    icon: 'home',
    steps: [
      {
        id: 'dash-top-bar',
        title: 'Your Daily Header',
        description:
          'See your greeting, live task completion count, quick Search, and the Notifications bell all in one bar.',
        actionHint: 'Tap the bell anytime for reminders, or Search to find items fast.',
        route: '/(tabs)',
        targetIds: ['dashboard-top-bar'],
        padding: 6,
        borderRadius: 28,
      },
      {
        id: 'dash-focus-hero',
        title: "Today's Focus Card",
        description:
          'The big number shows how many tasks remain today. Below it, the milestone bar tracks progress alongside meetings and today’s spending.',
        actionHint: 'Tap the Meetings or Spent tile to jump straight to that summary.',
        route: '/(tabs)',
        targetIds: ['todays-focus-hero-card'],
        padding: 6,
        borderRadius: 26,
      },
      {
        id: 'dash-briefing',
        title: 'Morning Briefing',
        description:
          'Get a quick summary of your open tasks and events for the day, plus a 1-tap button to plan your day with Copilot.',
        actionHint: 'You can dismiss this card with the × button anytime.',
        route: '/(tabs)',
        targetIds: ['morning-briefing-card'],
        padding: 6,
        borderRadius: 22,
      },
      {
        id: 'dash-priorities',
        title: 'Priority Tasks',
        description:
          'Your highest-focus tasks appear right on Home so you can check them off without switching tabs.',
        actionHint: 'Tap a circle to mark done — an Undo toast appears if you tap by mistake.',
        route: '/(tabs)',
        targetIds: ['dashboard-priority-tasks-section'],
        padding: 6,
        borderRadius: 24,
      },
      {
        id: 'dash-switcher',
        title: 'Up Next & Spending',
        description:
          'Toggle smoothly between your next scheduled calendar item and a snapshot of your monthly budget and upcoming bills.',
        actionHint: 'You now know the whole Home screen. Tap Finish to complete this guide.',
        route: '/(tabs)',
        targetIds: ['dashboard-module-switcher-card'],
        padding: 6,
        borderRadius: 24,
      },
    ],
  },
  {
    id: 'quick_actions',
    title: 'Quick Actions & Search',
    shortTitle: 'Quick Actions',
    summary: 'Add tasks, events, or expenses in one tap and find anything across LifeOS.',
    estimatedMinutes: '1 min',
    route: '/(tabs)',
    icon: 'zap',
    steps: [
      {
        id: 'qa-row',
        title: 'One-Tap Shortcuts',
        description:
          'The Quick Actions row sits right under your header on Home for the three things you do most: New Task, New Event, and Log Expense.',
        actionHint: 'Each button jumps directly to the matching workspace.',
        route: '/(tabs)',
        targetIds: ['home-quick-actions-row'],
        padding: 6,
        borderRadius: 18,
      },
      {
        id: 'qa-new-task',
        title: 'Start From Any Need',
        description:
          'Need to remember something fast? Tap New Task to jump to Tasks, or New Event / Log Expense for Calendar and Finance.',
        actionHint: 'No digging through menus required.',
        route: '/(tabs)',
        targetIds: ['home-quick-action-task'],
        padding: 6,
        borderRadius: 16,
      },
      {
        id: 'qa-search-bell',
        title: 'Global Search & Alerts',
        description:
          'Tap the magnifying glass to search tasks, events, and bills at once. Tap the bell for overdue tasks, upcoming events, and unpaid bills.',
        actionHint: 'Everything stays synchronized with your live records.',
        route: '/(tabs)',
        targetIds: ['dashboard-search-button', 'dashboard-notifications-button'],
        padding: 6,
        borderRadius: 20,
      },
      {
        id: 'qa-quiz',
        title: 'Quick Check',
        description: 'Try picking the right shortcut below to see how fast LifeOS flows.',
        actionHint: 'Select an answer in the practice card to finish.',
        route: '/(tabs)',
        practiceKind: 'quick_actions_quiz',
      },
    ],
  },
  {
    id: 'tasks',
    title: 'Tasks & Routines',
    shortTitle: 'Tasks',
    summary: 'Hands-on guide: create a task, set priority & alarm chime, save, and complete it.',
    estimatedMinutes: '3 min',
    route: '/(tabs)/tasks',
    icon: 'tasks',
    steps: [
      {
        id: 'tasks-intro',
        title: 'What Tasks & Routines Are',
        description:
          'Tasks are single action items you want to finish. Routines are repeating habits organized by time of day: Morning, Afternoon, and Evening.',
        actionHint: 'Use the Search icon here to filter by category or priority.',
        route: '/(tabs)/tasks',
        targetIds: ['tasks-top-bar'],
        padding: 6,
        borderRadius: 28,
      },
      {
        id: 'tasks-add-button',
        title: 'Where to Add a Task',
        description:
          'Tap the + button to open the Task Editor sheet anytime you want to capture something new.',
        actionHint: 'Next, we will practice creating a task safely in a sandbox.',
        route: '/(tabs)/tasks',
        targetIds: ['tasks-add-fab', 'tasks-desktop-add-btn'],
        padding: 8,
        borderRadius: 30,
      },
      {
        id: 'tasks-practice-name',
        title: 'Practice: Name & Priority',
        description:
          'Give your task a clear title and pick a priority (Low, Medium, High, or Urgent). High & Urgent tasks automatically surface on Home.',
        actionHint: 'Type a title or tap a quick suggestion, then choose a priority.',
        route: '/(tabs)/tasks',
        practiceKind: 'task_name_priority',
      },
      {
        id: 'tasks-practice-alarm',
        title: 'Practice: Ritual, Time & Alarm',
        description:
          'Choose Morning, Afternoon, or Evening ritual, pick a scheduled time, and toggle Remind me (Alarm) to play an alert chime when it is due.',
        actionHint: 'Set the ritual and turn on the practice alarm toggle below.',
        route: '/(tabs)/tasks',
        practiceKind: 'task_schedule_alarm',
      },
      {
        id: 'tasks-practice-save',
        title: 'Practice: Save Your Task',
        description:
          'In the real Task Editor, tapping Create Task saves it instantly. Try saving your practice task here without changing your real account.',
        actionHint: 'Tap Save Practice Task to preview it in the list.',
        route: '/(tabs)/tasks',
        practiceKind: 'task_save_preview',
      },
      {
        id: 'tasks-where-appears',
        title: 'Where Your Tasks Appear',
        description:
          'Saved tasks group cleanly inside Morning, Afternoon, or Evening sections under Today. Future items live under Upcoming.',
        actionHint: 'Tap any section header to collapse or expand it.',
        route: '/(tabs)/tasks',
        targetIds: ['tasks-section-morning', 'tasks-section-afternoon', 'tasks-empty-state'],
        padding: 6,
        borderRadius: 22,
      },
      {
        id: 'tasks-practice-complete',
        title: 'Practice: Complete & Undo',
        description:
          'Tap the circle beside a task to mark it done. It moves to Completed and shows an Undo toast in case you tap by accident.',
        actionHint: 'Check off your practice task below to finish this guide.',
        route: '/(tabs)/tasks',
        practiceKind: 'task_complete_check',
      },
    ],
  },
  {
    id: 'calendar',
    title: 'Calendar & Schedule',
    shortTitle: 'Calendar',
    summary: 'Switch between Day, Week, and Month views and practice scheduling an event.',
    estimatedMinutes: '2 min',
    route: '/(tabs)/calendar',
    icon: 'calendar',
    steps: [
      {
        id: 'cal-views',
        title: 'Calendar Views',
        description:
          'Switch effortlessly between Day, Week, and Month views to inspect today’s timeline or plan ahead.',
        actionHint: 'Use the arrows in the top bar or tap Today to jump back.',
        route: '/(tabs)/calendar',
        targetIds: ['calendar-view-segmented'],
        padding: 6,
        borderRadius: 22,
      },
      {
        id: 'cal-add-btn',
        title: 'Creating a New Event',
        description:
          'Tap the + button in the Calendar header to add a meeting, focus block, or personal appointment.',
        actionHint: 'Next, practice setting date, category, and time slot safely.',
        route: '/(tabs)/calendar',
        targetIds: ['calendar-add-event-btn'],
        padding: 8,
        borderRadius: 24,
      },
      {
        id: 'cal-practice-form',
        title: 'Practice: Title, Category & Time',
        description:
          'Enter an event title, choose a category, and pick a time slot. The real Event Editor automatically warns you if two events overlap.',
        actionHint: 'Fill in the practice event details below.',
        route: '/(tabs)/calendar',
        practiceKind: 'calendar_create_form',
      },
      {
        id: 'cal-practice-save',
        title: 'Practice: Save & Preview Entry',
        description:
          'Save your practice event to see how it appears on your timeline with its category badge and start/end time.',
        actionHint: 'Tap Save Practice Event below — nothing touches your real calendar.',
        route: '/(tabs)/calendar',
        practiceKind: 'calendar_save_preview',
      },
      {
        id: 'cal-timeline',
        title: 'Your Day Schedule',
        description:
          'All events for the selected day display chronologically here. Tap any event row to edit details or delete it.',
        actionHint: 'You are ready to plan your schedule confidently.',
        route: '/(tabs)/calendar',
        targetIds: ['calendar-day-schedule-card'],
        padding: 6,
        borderRadius: 24,
      },
    ],
  },
  {
    id: 'finance',
    title: 'Finance & Budgets',
    shortTitle: 'Finance',
    summary: 'Track spending, income, weekly pace, monthly budgets, bills, and subscriptions.',
    estimatedMinutes: '2 min',
    route: '/(tabs)/finance',
    icon: 'finance',
    steps: [
      {
        id: 'fin-hero',
        title: 'Your Financial Dashboard',
        description:
          'See monthly spending, remaining budget, and the segmented budget bar at a glance. Use the tabs above to switch between Overview, Bills, Transactions, and Subscriptions.',
        actionHint: 'Use the month arrows in the top bar to browse earlier months.',
        route: '/(tabs)/finance',
        targetIds: ['finance-hero-card'],
        padding: 6,
        borderRadius: 26,
      },
      {
        id: 'fin-add-btn',
        title: 'Tracking Income & Expenses',
        description:
          'Tap the + button in the Finance header to record a new Expense (money out) or Income (money in), add a Bill, or log a Subscription.',
        actionHint: 'Next, practice logging an expense in our isolated sandbox.',
        route: '/(tabs)/finance',
        targetIds: ['finance-add-btn'],
        padding: 8,
        borderRadius: 24,
      },
      {
        id: 'fin-practice-expense',
        title: 'Practice: Record an Expense',
        description:
          'Try logging a sample expense (like Coffee or Groceries). It calculates against a practice budget without saving fake money to your real account.',
        actionHint: 'Enter or pick a sample amount and tap Log Practice Expense.',
        route: '/(tabs)/finance',
        practiceKind: 'finance_log_expense',
      },
      {
        id: 'fin-weekly-pace',
        title: 'Weekly Pace & Summaries',
        description:
          'Tap any bar in Weekly Pace to inspect how much you spent during that week of the month compared to your average.',
        actionHint: 'Search transactions anytime inside the Activity tab.',
        route: '/(tabs)/finance',
        targetIds: ['finance-weekly-pace-card'],
        padding: 6,
        borderRadius: 24,
      },
      {
        id: 'fin-budget-bills',
        title: 'Budgets & Recurring Bills',
        description:
          'Tap Edit Budget to adjust your monthly spending cap. Open Bills to mark due bills Paid with instant Undo, and Subscriptions to track monthly/annual totals.',
        actionHint: 'Tap Finish to complete your Finance guide.',
        route: '/(tabs)/finance',
        targetIds: ['finance-edit-budget-btn', 'finance-bills-card'],
        padding: 6,
        borderRadius: 20,
      },
    ],
  },
  {
    id: 'copilot',
    title: 'LifeOS Copilot AI',
    shortTitle: 'Copilot',
    summary: 'Learn how to ask questions, draft tasks safely, and stay in control of AI actions.',
    estimatedMinutes: '2 min',
    route: '/copilot',
    icon: 'copilot',
    steps: [
      {
        id: 'cop-intro',
        title: 'What Copilot Does',
        description:
          'Copilot helps you organize your day, break goals into steps, summarize permitted tasks or calendar events, and draft new actions.',
        actionHint: 'Tap the left sidebar icon anytime to view past conversations.',
        route: '/copilot',
        targetIds: ['copilot-hero-card', 'copilot-top-bar'],
        padding: 6,
        borderRadius: 22,
      },
      {
        id: 'cop-input',
        title: 'Ask Anything in Plain Language',
        description:
          'Type a question or request here — like "Help me organise my week" or "How do I create a task?" — and tap send.',
        actionHint: 'Next, try a sample productivity prompt safely.',
        route: '/copilot',
        targetIds: ['lifeos-input-group'],
        padding: 6,
        borderRadius: 24,
      },
      {
        id: 'cop-practice-prompt',
        title: 'Practice: Supported Requests',
        description:
          'Tap a realistic request below to preview how Copilot responds with helpful structure instead of guessing.',
        actionHint: 'Pick one prompt card to preview the answer.',
        route: '/copilot',
        practiceKind: 'copilot_try_prompt',
      },
      {
        id: 'cop-approval-demo',
        title: 'Suggestions vs Confirmed Actions',
        description:
          'Copilot never silently changes your data. Task and calendar writes go through Draft → Pending Approval → Confirmed only after you tap Confirm.',
        actionHint: 'Toggle the practice approval step below to see how authorization works.',
        route: '/copilot',
        practiceKind: 'copilot_approval_demo',
      },
      {
        id: 'cop-permissions',
        title: 'Your Permissions & Privacy',
        description:
          'You control which domains Copilot can read in Profile → AI Data & Privacy. Finance access is OFF by default until you turn it on.',
        actionHint: 'Tap ? in the top bar anytime inside Copilot to reopen Help.',
        route: '/copilot',
        targetIds: ['copilot-top-bar'],
        padding: 6,
        borderRadius: 22,
      },
    ],
  },
  {
    id: 'profile',
    title: 'Profile & Settings',
    shortTitle: 'Profile',
    summary: 'Customize theme, currency, AI permissions, notifications, backup, and guides.',
    estimatedMinutes: '1 min',
    route: '/(tabs)/profile',
    icon: 'profile',
    steps: [
      {
        id: 'prof-theme',
        title: 'Appearance & Theme',
        description:
          'Switch live between Light, Dark, and System themes. Your choice updates every screen immediately.',
        actionHint: 'Try Light for Studio Silver or Dark for Matte Graphite.',
        route: '/(tabs)/profile',
        targetIds: ['profile-theme-segmented'],
        padding: 6,
        borderRadius: 18,
      },
      {
        id: 'prof-ai-privacy',
        title: 'AI Data & Privacy',
        description:
          'Open this row anytime to choose whether Copilot can read or draft Tasks, Calendar, or Finance records, and set your timezone.',
        actionHint: 'Finance context stays OFF by default for extra privacy.',
        route: '/(tabs)/profile',
        targetIds: ['profile-row-ai-permissions'],
        padding: 6,
        borderRadius: 16,
      },
      {
        id: 'prof-currency',
        title: 'Currency & Personalization',
        description:
          'Your currency is auto-detected from your region and can be changed here anytime. Above, customize your wake rhythm and Morning Briefing.',
        actionHint: 'Currency updates all amounts across Home and Finance.',
        route: '/(tabs)/profile',
        targetIds: ['profile-currency-card'],
        padding: 6,
        borderRadius: 22,
      },
      {
        id: 'prof-learning',
        title: 'Learning Centre Anytime',
        description:
          'Come back here anytime to open the Interactive Learning Centre, export a JSON backup, read Privacy/Terms, or sign out.',
        actionHint: 'You can also tap the ? Help button from any main screen.',
        route: '/(tabs)/profile',
        targetIds: ['profile-replay-app-tour-btn'],
        padding: 6,
        borderRadius: 20,
      },
    ],
  },
];

export const APP_OVERVIEW_ITEMS: readonly AppOverviewItem[] = [
  {
    id: 'ov-home',
    title: 'Home Dashboard',
    description: 'Your daily command center with Focus count, Morning Briefing, Priority Tasks, and Quick Actions.',
    icon: 'home',
  },
  {
    id: 'ov-tasks',
    title: 'Tasks & Routines',
    description: 'Organize Morning, Afternoon, and Evening rituals with priorities, subtasks, and alarm chimes.',
    icon: 'tasks',
  },
  {
    id: 'ov-calendar',
    title: 'Calendar & Schedule',
    description: 'Plan Day, Week, and Month views with conflict warnings before saving overlapping events.',
    icon: 'calendar',
  },
  {
    id: 'ov-finance',
    title: 'Finance & Budgets',
    description: 'Track spending, income, weekly pace, monthly budget cap, upcoming bills, and subscriptions.',
    icon: 'finance',
  },
  {
    id: 'ov-copilot',
    title: 'LifeOS Copilot',
    description: 'Ask planning questions or draft tasks and events — nothing saves without your explicit confirmation.',
    icon: 'copilot',
  },
];

export const LEARNING_FAQS: readonly LearningFaqItem[] = [
  {
    id: 'faq-real-data',
    moduleId: 'general',
    question: 'Do tutorial practice exercises change my real data?',
    answer:
      'No. Every hands-on task, event, expense, and Copilot exercise runs inside an isolated Practice Sandbox that is cleared automatically and never saved to your account.',
  },
  {
    id: 'faq-task-alarm',
    moduleId: 'tasks',
    question: 'How do task alarm reminders work?',
    answer:
      'When creating or editing a task in Tasks, toggle "Remind me (Alarm)" on and pick a time. While LifeOS is open, it plays a gentle Web Audio chime and shows an alert when the task time arrives.',
  },
  {
    id: 'faq-copilot-safety',
    moduleId: 'copilot',
    question: 'Can Copilot delete events or spend money without asking?',
    answer:
      'Never. Copilot cannot execute payments, and every task or calendar change stops at Pending Approval until you explicitly tap Confirm. Finance reading is also OFF by default.',
  },
  {
    id: 'faq-finance-currency',
    moduleId: 'finance',
    question: 'How do I change my currency symbol?',
    answer:
      'Go to Profile, scroll to the Currency card, and select your preferred currency. Every amount on Home and Finance updates immediately.',
  },
  {
    id: 'faq-calendar-overlap',
    moduleId: 'calendar',
    question: 'What happens if two calendar events overlap?',
    answer:
      'The Event Editor highlights the conflicting event and lets you choose a different time slot or explicitly confirm the overlap before saving.',
  },
  {
    id: 'faq-progress-accounts',
    moduleId: 'general',
    question: 'Is my tutorial progress saved separately for each account?',
    answer:
      'Yes. Progress is stored per signed-in user ID so switching accounts or signing out never mixes up your completed or skipped guides.',
  },
  {
    id: 'faq-replay',
    moduleId: 'general',
    question: 'How do I revisit one guide without restarting everything?',
    answer:
      'Tap the ? Help button on any main screen (or Profile → Learning Centre & Guides) and tap Start, Resume, or Replay on whichever module you want.',
  },
  {
    id: 'faq-privacy',
    moduleId: 'profile',
    question: 'Where can I control what Copilot is allowed to see?',
    answer:
      'Open Profile → AI Data & Privacy. You can toggle Tasks, Calendar, Finance, and write permissions individually at any time.',
  },
];

export const CONTEXTUAL_COPILOT_QUESTIONS: Readonly<
  Record<TutorialModuleId, readonly ContextualCopilotQuestion[]>
> = {
  dashboard: [
    {
      id: 'cp-dash-1',
      label: 'What does this dashboard information mean?',
      prompt: 'What does this dashboard information mean?',
    },
    {
      id: 'cp-dash-2',
      label: 'How do I organise my day?',
      prompt: 'How do I organise my day?',
    },
  ],
  quick_actions: [
    {
      id: 'cp-qa-1',
      label: 'How do I create a task?',
      prompt: 'How do I create a task?',
    },
    {
      id: 'cp-qa-2',
      label: 'How do I track expenses?',
      prompt: 'How do I track expenses?',
    },
  ],
  tasks: [
    {
      id: 'cp-task-1',
      label: 'How do I create a task?',
      prompt: 'How do I create a task?',
    },
    {
      id: 'cp-task-2',
      label: 'How do I organise my day?',
      prompt: 'How do I organise my day?',
    },
  ],
  calendar: [
    {
      id: 'cp-cal-1',
      label: 'How do I schedule an event?',
      prompt: 'How do I schedule an event?',
    },
    {
      id: 'cp-cal-2',
      label: 'How do I organise my day?',
      prompt: 'How do I organise my day?',
    },
  ],
  finance: [
    {
      id: 'cp-fin-1',
      label: 'How do I track expenses?',
      prompt: 'How do I track expenses?',
    },
    {
      id: 'cp-fin-2',
      label: 'How do I manage budgets and bills?',
      prompt: 'How do I track expenses and budgets in LifeOS?',
    },
  ],
  copilot: [
    {
      id: 'cp-ai-1',
      label: 'How does Copilot ask before acting?',
      prompt: 'How does Copilot ask for permission before making changes?',
    },
    {
      id: 'cp-ai-2',
      label: 'How do I organise my day?',
      prompt: 'How do I organise my day?',
    },
  ],
  profile: [
    {
      id: 'cp-prof-1',
      label: 'How do I change AI privacy permissions?',
      prompt: 'How do I manage AI permissions in LifeOS?',
    },
    {
      id: 'cp-prof-2',
      label: 'What does this dashboard information mean?',
      prompt: 'What does this dashboard information mean?',
    },
  ],
};

export function getTutorialModuleById(
  moduleId: TutorialModuleId | null | undefined
): TutorialModuleDefinition {
  if (!moduleId) return TUTORIAL_MODULES[0];
  return TUTORIAL_MODULES.find((m) => m.id === moduleId) ?? TUTORIAL_MODULES[0];
}

export function getNextTutorialModuleId(
  moduleId: TutorialModuleId
): TutorialModuleId | null {
  const idx = TUTORIAL_MODULES.findIndex((m) => m.id === moduleId);
  if (idx < 0 || idx >= TUTORIAL_MODULE_IDS_ORDER.length - 1) {
    return null;
  }
  return TUTORIAL_MODULE_IDS_ORDER[idx + 1];
}

const TUTORIAL_MODULE_IDS_ORDER: readonly TutorialModuleId[] = TUTORIAL_MODULES.map(
  (m) => m.id
);
