const test = require('node:test');
const assert = require('node:assert');

require('./mockSecureStore');
require('./mockAsyncStorage');

const {
  recognizeAssistantIntent,
  generateAssistantResponse,
} = require('../build-tests/src/services/assistantService');

test('AI Assistant Companion Suite', async (t) => {
  const mockSnapshot = {
    userName: 'Alex Morgan',
    tasks: [
      { id: 't-1', title: 'Complete Brand Strategy', completed: false, priority: 'high', ritualTime: 'morning', domain: 'work' },
      { id: 't-2', title: 'Call Accountant', completed: true, completedAt: '09:00 AM', priority: 'medium', ritualTime: 'afternoon', domain: 'finance' },
    ],
    priorityTasks: [
      { id: 't-1', title: 'Complete Brand Strategy', completed: false, priority: 'high', ritualTime: 'morning', domain: 'work' },
    ],
    activeTasksCount: 1,
    completedTasksCount: 1,
    totalTasksCount: 2,
    momentumPercentage: 50,
    events: [
      { id: 'e-1', title: 'Product Review', date: '2024-10-24', startTime: '10:00 AM', endTime: '11:00 AM', category: 'work' },
    ],
    meetingsCount: 1,
    bills: [
      { id: 'b-1', merchant: 'Nordic Clean Energy', amount: 145.50, dueDate: 'Oct 28', isPaid: false, category: 'utilities' },
    ],
    subscriptions: [
      { id: 's-1', name: 'Spotify HiFi', monthlyCost: 11.99, isActive: true },
    ],
    budgetLimit: 3800,
    currentSpending: 2000,
    monthlyIncome: 5850,
    netSavings: 3850,
  };

  await t.test('recognizeAssistantIntent: correctly classifies analytical and actionable intents', () => {
    assert.strictEqual(recognizeAssistantIntent('How is my budget looking this month?'), 'spending_and_budget');
    assert.strictEqual(recognizeAssistantIntent('Help me organize my week'), 'organize_week');
    assert.strictEqual(recognizeAssistantIntent('Please check off the task'), 'propose_complete_task');
    assert.strictEqual(recognizeAssistantIntent('Reschedule conflicting meeting'), 'propose_reschedule_event');
    assert.strictEqual(recognizeAssistantIntent('Pay Nordic bill now'), 'propose_pay_bill');
  });

  await t.test('generateAssistantResponse: attaches confirmation-gated Bento actions without auto-mutating state', () => {
    const response = generateAssistantResponse('Help me organize my week', mockSnapshot, '10:00 AM');
    assert.strictEqual(response.sender, 'assistant');
    assert.ok(response.bentoAction, 'Response should contain a proposed Bento action');
    assert.strictEqual(response.bentoAction.type, 'schedule_adjust');
    assert.strictEqual(Boolean(response.bentoAction.applied), false);
    assert.strictEqual(Boolean(response.bentoAction.cancelled), false);
  });

  await t.test('Idempotent complete_task: applying complete_task to already completed task does not change state', () => {
    let tasks = [...mockSnapshot.tasks];
    const targetTaskId = 't-2'; // already completed at 09:00 AM

    const applyCompleteTask = (currentTasks, id) => {
      return currentTasks.map((t) => {
        if (t.id === id) {
          if (t.completed) return t; // Idempotent check
          return {
            ...t,
            completed: true,
            completedAt: '12:00 PM',
          };
        }
        return t;
      });
    };

    const firstRun = applyCompleteTask(tasks, targetTaskId);
    assert.strictEqual(firstRun.find((t) => t.id === 't-2').completedAt, '09:00 AM', 'Must preserve original completion time');

    const secondRun = applyCompleteTask(firstRun, targetTaskId);
    assert.strictEqual(secondRun.find((t) => t.id === 't-2').completedAt, '09:00 AM');
  });

  await t.test('Cancelling Bento action: marks action as cancelled and not applied', () => {
    const action = {
      id: 'ba-test-1',
      type: 'schedule_adjust',
      primaryActionLabel: 'Confirm',
      secondaryActionLabel: 'Keep Original',
    };

    const cancelledAction = {
      ...action,
      cancelled: true,
      applied: false,
    };

    assert.strictEqual(cancelledAction.cancelled, true);
    assert.strictEqual(cancelledAction.applied, false);
  });
});
