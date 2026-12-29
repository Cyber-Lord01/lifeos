const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const path = require('path');

require('./mockSecureStore');

const {
  stripMarkdownForSpeech,
  classifyVoiceConfirmationIntent,
  splitProgressiveCaption,
  executeLiveVoiceTurn,
} = require('../build-tests/src/services/liveVoiceService');

test('LifeOS Live Voice Service & Card-Free Conversational Flow', async (t) => {
  await t.test('stripMarkdownForSpeech cleans markdown, bullets, and links for TTS', () => {
    const input = '## Plan\n- **Python task**: Review `lists` at [docs](https://example.com)\n- Tomorrow at 4 PM';
    const cleaned = stripMarkdownForSpeech(input);
    assert.equal(cleaned.includes('**'), false);
    assert.equal(cleaned.includes('##'), false);
    assert.equal(cleaned.includes('https://'), false);
    assert.match(cleaned, /Python task/);
    assert.match(cleaned, /Tomorrow at 4 PM/);
  });

  await t.test('classifyVoiceConfirmationIntent distinguishes confirm, cancel, and detail edits', () => {
    assert.equal(classifyVoiceConfirmationIntent('Yes'), 'confirm');
    assert.equal(classifyVoiceConfirmationIntent('Yeah, save it!'), 'confirm');
    assert.equal(classifyVoiceConfirmationIntent('Go ahead and save it'), 'confirm');
    assert.equal(classifyVoiceConfirmationIntent('No, cancel it'), 'cancel');
    assert.equal(classifyVoiceConfirmationIntent('Never mind'), 'cancel');
    // Refinement clauses must stay in conversation, never prematurely confirm
    assert.equal(classifyVoiceConfirmationIntent('Yes, but change the time to 5 PM'), 'continue');
    assert.equal(classifyVoiceConfirmationIntent('Finish the data structures exercises'), 'continue');
  });

  await t.test('splitProgressiveCaption dims earlier words and highlights the newest words', () => {
    const res = splitProgressiveCaption(
      'Which films are currently showing nearby and trending this week?',
      5
    );
    assert.equal(res.dimmedPrefix, 'Which films are currently showing ');
    assert.equal(res.highlightedSuffix, 'nearby and trending this week?');

    const shortRes = splitProgressiveCaption('Create a Python task', 5);
    assert.equal(shortRes.dimmedPrefix, '');
    assert.equal(shortRes.highlightedSuffix, 'Create a Python task');
  });

  await t.test('multi-turn card-free voice flow slot-fills details and confirms verbally', async () => {
    const chatCalls = [];
    const confirmedIds = [];

    const mockSendChat = async (msg, opts) => {
      chatCalls.push({ msg, opts });
      if (chatCalls.length === 1) {
        return {
          request_id: 'req-1',
          user_id: 1,
          conversation_id: 'conv-live-1',
          reply: "Sure, what's the description for this Python task?",
          task_composer: {
            title: 'Python task',
            description: null,
            due_date: null,
            time_slot: null,
            priority: 'medium',
            domain: 'personal',
            ritual_time: 'anytime',
          },
        };
      }
      if (chatCalls.length === 2) {
        return {
          request_id: 'req-2',
          user_id: 1,
          conversation_id: 'conv-live-1',
          reply: 'Got it. What date and time should I set?',
          task_composer: {
            title: 'Python task',
            description: 'Finish data structures exercises',
            due_date: null,
            time_slot: null,
            priority: 'medium',
            domain: 'personal',
            ritual_time: 'anytime',
          },
        };
      }
      return {
        request_id: 'req-3',
        user_id: 1,
        conversation_id: 'conv-live-1',
        reply: "I'll add Python task for tomorrow at 4 PM. Should I save it?",
        pending_action: {
          action_id: 'act-python-1',
          action_type: 'create_task',
          status: 'pending',
          proposed_task: { title: 'Python task' },
        },
      };
    };

    const mockConfirmAction = async (actionId) => {
      confirmedIds.push(actionId);
      return {
        action_id: actionId,
        action_type: 'create_task',
        status: 'executed',
        task: { id: 99, title: 'Python task' },
      };
    };

    // Turn 1: Initial request
    const turn1 = await executeLiveVoiceTurn('Create a Python task for me', {}, {
      sendChat: mockSendChat,
      confirmAction: mockConfirmAction,
    });
    assert.equal(chatCalls[0].opts.voiceMode, true);
    assert.match(turn1.spokenText, /description/i);
    assert.equal(turn1.nextSession.activeTaskDraft.title, 'Python task');

    // Turn 2: Provide description
    const turn2 = await executeLiveVoiceTurn(
      'Finish data structures exercises',
      turn1.nextSession,
      { sendChat: mockSendChat, confirmAction: mockConfirmAction }
    );
    assert.equal(chatCalls[1].opts.activeTaskDraft.title, 'Python task');
    assert.match(turn2.spokenText, /date and time/i);

    // Turn 3: Provide time -> pending action queued silently in memory
    const turn3 = await executeLiveVoiceTurn('Tomorrow at 4 PM', turn2.nextSession, {
      sendChat: mockSendChat,
      confirmAction: mockConfirmAction,
    });
    assert.equal(turn3.nextSession.pendingActionId, 'act-python-1');
    assert.match(turn3.spokenText, /Should I save it/i);

    // Turn 4: Verbal confirmation -> executes silently without any card
    const turn4 = await executeLiveVoiceTurn('Yes, save it', turn3.nextSession, {
      sendChat: mockSendChat,
      confirmAction: mockConfirmAction,
    });
    assert.deepEqual(confirmedIds, ['act-python-1']);
    assert.equal(turn4.didMutateTasks, true);
    assert.equal(turn4.nextSession.pendingActionId, null);
    assert.match(turn4.spokenText, /Done/i);
  });

  await t.test('verbal cancellation cancels pending action and clears draft', async () => {
    const cancelledIds = [];
    const res = await executeLiveVoiceTurn(
      'No, cancel it',
      {
        conversationId: 'conv-live-2',
        pendingActionId: 'act-cancel-1',
        pendingActionLabel: 'Python task',
      },
      {
        cancelAction: async (id) => {
          cancelledIds.push(id);
          return { id, status: 'cancelled' };
        },
      }
    );
    assert.deepEqual(cancelledIds, ['act-cancel-1']);
    assert.equal(res.nextSession.pendingActionId, null);
    assert.equal(res.nextSession.activeTaskDraft, null);
    assert.match(res.spokenText, /cancelled/i);
  });
});
