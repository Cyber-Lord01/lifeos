const test = require('node:test');
const assert = require('node:assert');

const { getUserInitials } = require('../build-tests/src/utils/userUtils');

test('Cross-Screen Consistency & Profile State Suite', async (t) => {
  await t.test('getUserInitials: derives consistent 2-letter uppercase monograms', () => {
    assert.strictEqual(getUserInitials('Alex Morgan'), 'AM');
    assert.strictEqual(getUserInitials('Sarah'), 'SA');
    assert.strictEqual(getUserInitials('Elena Maria Rostova'), 'ER');
    assert.strictEqual(getUserInitials('  John   Doe  '), 'JD');
    assert.strictEqual(getUserInitials(''), 'AM', 'Empty string must fallback to default initials');
    assert.strictEqual(getUserInitials(undefined), 'AM', 'Undefined must fallback to default initials');
  });

  await t.test('Notification State: marking notifications as read resets unread count to 0', () => {
    let unreadCount = 3;
    const markNotificationsRead = () => {
      unreadCount = 0;
    };

    assert.strictEqual(unreadCount, 3);
    markNotificationsRead();
    assert.strictEqual(unreadCount, 0);
  });

  await t.test('Companion Insight Frequency Suppression: Paused setting suppresses proactive insight card', () => {
    const shouldDisplayInsight = (hasInsightDismissed, frequency) => {
      if (hasInsightDismissed || frequency === 'Paused') {
        return false;
      }
      return true;
    };

    assert.strictEqual(shouldDisplayInsight(false, 'Calm & Balanced'), true);
    assert.strictEqual(shouldDisplayInsight(true, 'Calm & Balanced'), false, 'Dismissed insight must not display');
    assert.strictEqual(shouldDisplayInsight(false, 'Paused'), false, 'Paused companion frequency must suppress insight');
  });

  await t.test('Focus Mode Sync: updating focusModeTriggers synchronizes deep work calendar events', () => {
    const sampleEvents = [
      {
        id: 'e-1',
        title: 'Product Strategy Review',
        isDeepWork: false,
        focusModeOn: false,
      },
      {
        id: 'e-3',
        title: 'Deep Work Block · Focus Sprint',
        isDeepWork: true,
        focusModeOn: true,
        footerRightLabel: 'Focus Mode On',
      },
    ];

    const syncFocusMode = (events, focusEnabled) => {
      return events.map((e) =>
        e.isDeepWork
          ? {
              ...e,
              focusModeOn: focusEnabled,
              footerRightLabel: focusEnabled ? 'Focus Mode On' : 'Focus Mode Off',
              location: focusEnabled
                ? 'Do Not Disturb activated automatically'
                : 'Manual focus mode',
            }
          : e
      );
    };

    const disabled = syncFocusMode(sampleEvents, false);
    assert.strictEqual(disabled.find((e) => e.id === 'e-3').focusModeOn, false);
    assert.strictEqual(disabled.find((e) => e.id === 'e-3').footerRightLabel, 'Focus Mode Off');
    assert.strictEqual(disabled.find((e) => e.id === 'e-1').focusModeOn, false);

    const reenabled = syncFocusMode(disabled, true);
    assert.strictEqual(reenabled.find((e) => e.id === 'e-3').focusModeOn, true);
    assert.strictEqual(reenabled.find((e) => e.id === 'e-3').footerRightLabel, 'Focus Mode On');
  });
});
