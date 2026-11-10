import React, { createContext, useContext, useState, useMemo } from 'react';
import { Task, CalendarEvent, Bill, UserProfile, ChatMessage } from '../types';

interface LifeOSContextType {
  user: UserProfile;
  tasks: Task[];
  events: CalendarEvent[];
  bills: Bill[];
  chatMessages: ChatMessage[];
  hasInsightDismissed: boolean;
  budgetLimit: number;
  currentSpending: number;
  completedTasksCount: number;
  totalTasksCount: number;
  momentumPercentage: number;
  toggleTask: (id: string) => void;
  payBill: (id: string) => void;
  dismissInsight: () => void;
  rescheduleConflictingMeeting: () => void;
  applyBentoAction: (actionId: string) => void;
  sendChatMessage: (text: string) => void;
}

const initialTasks: Task[] = [
  {
    id: 't-1',
    title: 'Morning mindfulness & journal',
    domain: 'health',
    ritualTime: 'morning',
    completed: true,
    timeSlot: '07:30 AM',
  },
  {
    id: 't-2',
    title: 'Cold shower & hydration ritual',
    domain: 'health',
    ritualTime: 'morning',
    completed: true,
    timeSlot: '08:00 AM',
  },
  {
    id: 't-3',
    title: 'Review daily priorities & calendar sync',
    domain: 'work',
    ritualTime: 'morning',
    completed: true,
    timeSlot: '08:30 AM',
  },
  {
    id: 't-4',
    title: 'Healthy protein breakfast & vitamins',
    domain: 'health',
    ritualTime: 'morning',
    completed: true,
    timeSlot: '09:00 AM',
  },
  {
    id: 't-5',
    title: 'Finalise Q4 Product Roadmap presentation',
    domain: 'work',
    ritualTime: 'afternoon',
    completed: false,
    isPriority: true,
    timeSlot: '11:30 AM',
    checklistTotal: 4,
    checklistCompleted: 2,
  },
  {
    id: 't-6',
    title: 'Review quarterly dental insurance renewal',
    domain: 'personal',
    ritualTime: 'afternoon',
    completed: false,
    isPriority: true,
    timeSlot: '02:00 PM',
  },
  {
    id: 't-7',
    title: 'Send weekly financial summary to accountant',
    domain: 'finance',
    ritualTime: 'afternoon',
    completed: false,
    isPriority: true,
    timeSlot: '04:30 PM',
  },
  {
    id: 't-8',
    title: '45-min Zone 2 cardio run & stretching',
    domain: 'health',
    ritualTime: 'evening',
    completed: false,
    timeSlot: '06:00 PM',
  },
];

const initialEvents: CalendarEvent[] = [
  {
    id: 'e-1',
    title: 'Weekly Leadership Alignment',
    startTime: '09:00 AM',
    endTime: '09:45 AM',
    date: '2024-10-24',
    category: 'work',
    location: 'Virtual Studio Room A',
    attendees: ['Sarah K.', 'Liam D.'],
  },
  {
    id: 'e-2',
    title: 'Design Sprint Review: Mobile App',
    startTime: '10:30 AM',
    endTime: '11:30 AM',
    date: '2024-10-24',
    category: 'work',
    location: 'Studio Meeting Room 3',
    attendees: ['Marcus L.', 'Elena V.', 'You'],
  },
  {
    id: 'e-3',
    title: 'Deep Focus: Financial Planning & Budget Q4',
    startTime: '01:00 PM',
    endTime: '03:00 PM',
    date: '2024-10-24',
    category: 'deep-work',
    isDeepWork: true,
    location: 'Focus Mode Active',
  },
  {
    id: 'e-4',
    title: 'Tennis with Marcus',
    startTime: '05:30 PM',
    endTime: '06:45 PM',
    date: '2024-10-24',
    category: 'health',
    location: 'Riverside Club Court 2',
  },
  {
    id: 'e-5',
    title: 'Evening Reflection Ritual',
    startTime: '09:30 PM',
    endTime: '09:45 PM',
    date: '2024-10-24',
    category: 'ritual',
  },
];

const initialBills: Bill[] = [
  {
    id: 'b-1',
    merchant: 'Nordic Clean Energy',
    amount: 128.4,
    dueDate: 'Due tomorrow, Oct 25',
    category: 'utilities',
    isPaid: false,
    iconName: 'zap',
  },
  {
    id: 'b-2',
    merchant: 'Google One & Cloud Suite',
    amount: 19.99,
    dueDate: 'Due in 3 days, Oct 27',
    category: 'software',
    isPaid: false,
    isSubscription: true,
    cycleInterval: 'monthly',
    iconName: 'cloud',
  },
  {
    id: 'b-3',
    merchant: 'Equinox Health & Fitness',
    amount: 195.0,
    dueDate: 'Due in 6 days, Oct 30',
    category: 'fitness',
    isPaid: false,
    isSubscription: true,
    cycleInterval: 'monthly',
    iconName: 'activity',
  },
  {
    id: 'b-4',
    merchant: 'Spotify Family Subscription',
    amount: 16.99,
    dueDate: 'Due Nov 02',
    category: 'lifestyle',
    isPaid: false,
    isSubscription: true,
    cycleInterval: 'monthly',
    iconName: 'music',
  },
];

const initialChatMessages: ChatMessage[] = [
  {
    id: 'msg-1',
    sender: 'user',
    text: 'Help me organise my week.',
    timestamp: '09:12 AM',
  },
  {
    id: 'msg-2',
    sender: 'assistant',
    text: 'I reviewed your commitments for Thursday, Oct 24. You have a potential collision between your Design Sprint wrap-up and scheduled focus block.',
    timestamp: '09:12 AM',
    bentoAction: {
      id: 'ba-1',
      type: 'schedule_adjust',
      title: 'Optimal Deep Focus Reallocation',
      description: 'Move Deep Work block 30 minutes later to allow full buffer after the Design Sprint.',
      primaryActionLabel: 'Apply schedule adjustments',
      secondaryActionLabel: 'Customize',
      applied: false,
    },
  },
];

const initialUser: UserProfile = {
  name: 'Alex Mercer',
  email: 'alex.mercer@serene.life',
  tier: 'LifeOS Member',
  wakeTime: '7:30 AM',
  windDownTime: '10:00 PM',
  dailyRitualGoal: 8,
  themePreference: 'light',
  hapticsEnabled: true,
};

const LifeOSContext = createContext<LifeOSContextType | undefined>(undefined);

export const LifeOSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile>(initialUser);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [events, setEvents] = useState<CalendarEvent[]>(initialEvents);
  const [bills, setBills] = useState<Bill[]>(initialBills);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(initialChatMessages);
  const [hasInsightDismissed, setHasInsightDismissed] = useState<boolean>(false);
  const [budgetLimit] = useState<number>(3800);
  const [currentSpending, setCurrentSpending] = useState<number>(2480);

  const completedTasksCount = useMemo(() => tasks.filter(t => t.completed).length, [tasks]);
  const totalTasksCount = tasks.length;
  const momentumPercentage = useMemo(
    () => (totalTasksCount > 0 ? Math.round((completedTasksCount / totalTasksCount) * 100) : 0),
    [completedTasksCount, totalTasksCount]
  );

  const toggleTask = (id: string) => {
    setTasks(prev =>
      prev.map(t => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  };

  const payBill = (id: string) => {
    setBills(prev =>
      prev.map(b => {
        if (b.id === id && !b.isPaid) {
          setCurrentSpending(curr => curr + b.amount);
          return { ...b, isPaid: true };
        }
        return b;
      })
    );
  };

  const dismissInsight = () => {
    setHasInsightDismissed(true);
  };

  const rescheduleConflictingMeeting = () => {
    setEvents(prev =>
      prev.map(e =>
        e.id === 'e-2'
          ? { ...e, startTime: '11:00 AM', endTime: '12:00 PM' }
          : e
      )
    );
    setHasInsightDismissed(true);
  };

  const applyBentoAction = (actionId: string) => {
    setChatMessages(prev =>
      prev.map(m =>
        m.bentoAction && m.bentoAction.id === actionId
          ? { ...m, bentoAction: { ...m.bentoAction, applied: true } }
          : m
      )
    );
    rescheduleConflictingMeeting();
  };

  const sendChatMessage = (text: string) => {
    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setChatMessages(prev => [...prev, userMsg]);

    // Simulated mindful assistant reply
    setTimeout(() => {
      const replyMsg: ChatMessage = {
        id: `msg-reply-${Date.now()}`,
        sender: 'assistant',
        text: `Understood, Alex. I've noted that for your day. Everything is aligned with your peaceful cadence.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setChatMessages(prev => [...prev, replyMsg]);
    }, 600);
  };

  return (
    <LifeOSContext.Provider
      value={{
        user,
        tasks,
        events,
        bills,
        chatMessages,
        hasInsightDismissed,
        budgetLimit,
        currentSpending,
        completedTasksCount,
        totalTasksCount,
        momentumPercentage,
        toggleTask,
        payBill,
        dismissInsight,
        rescheduleConflictingMeeting,
        applyBentoAction,
        sendChatMessage,
      }}
    >
      {children}
    </LifeOSContext.Provider>
  );
};

export const useLifeOS = () => {
  const context = useContext(LifeOSContext);
  if (!context) {
    throw new Error('useLifeOS must be used within a LifeOSProvider');
  }
  return context;
};
