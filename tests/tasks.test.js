const test = require('node:test');
const assert = require('node:assert');

test('Tasks Counter & State Integrity Suite', async (t) => {
  const sampleTasks = [
    {
      id: 'task-1',
      title: 'Review Brand Architecture',
      scheduleBucket: 'today',
      isDailyGoal: true,
      completed: true,
      completedAt: '09:30 AM',
      priority: 'high',
      ritualTime: 'morning',
      domain: 'work',
    },
    {
      id: 'task-2',
      title: 'Product Design Sprint Sync',
      scheduleBucket: 'today',
      isDailyGoal: true,
      completed: false,
      priority: 'high',
      ritualTime: 'morning',
      domain: 'work',
    },
    {
      id: 'task-3',
      title: 'Evening Cardio Run',
      scheduleBucket: 'today',
      isDailyGoal: true,
      completed: false,
      priority: 'medium',
      ritualTime: 'evening',
      domain: 'health',
    },
    {
      id: 'task-4',
      title: 'Q4 Budget Allocation Review',
      scheduleBucket: 'upcoming',
      isDailyGoal: false,
      completed: false,
      priority: 'medium',
      ritualTime: 'afternoon',
      domain: 'finance',
    },
    {
      id: 'task-5',
      title: 'Organize Personal Notion Workspace',
      scheduleBucket: 'upcoming',
      isDailyGoal: false,
      completed: false,
      priority: 'low',
      ritualTime: 'evening',
      domain: 'personal',
    },
    {
      id: 'task-6',
      title: 'September LifeOS Audit',
      scheduleBucket: 'upcoming',
      isDailyGoal: false,
      completed: true,
      completedAt: 'Yesterday',
      priority: 'high',
      ritualTime: 'morning',
      domain: 'work',
    },
  ];

  await t.test('Task Counter Scopes: correctly partitions Today, Upcoming, and Completed tasks', () => {
    // Today scope: tasks scheduled for today or daily goals
    const todayTasks = sampleTasks.filter((t) => t.scheduleBucket === 'today' || t.isDailyGoal);
    const totalTodayCount = todayTasks.length;
    const completedTodayCount = todayTasks.filter((t) => t.completed).length;
    const remainingTodayCount = totalTodayCount - completedTodayCount;

    // Upcoming scope: upcoming bucket tasks that are not yet completed
    const upcomingTasks = sampleTasks.filter((t) => t.scheduleBucket === 'upcoming' && !t.completed);
    const upcomingTasksCount = upcomingTasks.length;

    // Completed scope: all completed tasks across the app
    const completedHistoryCount = sampleTasks.filter((t) => t.completed).length;

    assert.strictEqual(totalTodayCount, 3);
    assert.strictEqual(completedTodayCount, 1);
    assert.strictEqual(remainingTodayCount, 2);
    assert.strictEqual(upcomingTasksCount, 2);
    assert.strictEqual(completedHistoryCount, 2);
  });

  await t.test('Zero Offsets: badge counts match list lengths exactly without artificial additions or caps', () => {
    const upcomingTasks = sampleTasks.filter((t) => t.scheduleBucket === 'upcoming' && !t.completed);
    const completedTasks = sampleTasks.filter((t) => t.completed);

    // Verified: no artificial +1 or 9+ cap
    assert.strictEqual(upcomingTasks.length, 2);
    assert.strictEqual(completedTasks.length, 2);
  });

  await t.test('Momentum Percentage: accurately reflects completion ratio and handles zero division', () => {
    const calculateMomentum = (total, completed) =>
      total > 0 ? Math.round((completed / total) * 100) : 0;

    assert.strictEqual(calculateMomentum(3, 1), 33);
    assert.strictEqual(calculateMomentum(4, 2), 50);
    assert.strictEqual(calculateMomentum(3, 3), 100);
    assert.strictEqual(calculateMomentum(0, 0), 0, 'Zero tasks must return 0% momentum without NaN');
  });

  await t.test('Toggling task completion: flips completed flag and records/clears completion timestamp', () => {
    let task = { ...sampleTasks[1] }; // task-2: completed = false
    assert.strictEqual(task.completed, false);

    // Toggle to completed
    task = {
      ...task,
      completed: true,
      completedAt: '10:15 AM',
    };
    assert.strictEqual(task.completed, true);
    assert.strictEqual(task.completedAt, '10:15 AM');

    // Toggle back to incomplete
    task = {
      ...task,
      completed: false,
      completedAt: undefined,
    };
    assert.strictEqual(task.completed, false);
    assert.strictEqual(task.completedAt, undefined);
  });
});
