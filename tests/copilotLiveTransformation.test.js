'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('Single Live AI Assistant architecture: copilot.tsx has persistent orb, zero chat bubbles, zero sidebar, zero white forms', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/app/copilot.tsx'), 'utf8');

  // Must maintain persistent intelligence orb
  assert.ok(src.includes('LiveVoiceOrb'), 'Expected LiveVoiceOrb in copilot.tsx');
  assert.ok(
    src.includes('testID="copilot-persistent-orb"'),
    'Expected persistent orb testID in copilot.tsx'
  );
  assert.ok(
    src.includes("backgroundColor: '#09090E'"),
    'Expected deep obsidian #09090E canvas'
  );

  // Prohibited chatbot patterns MUST NOT be rendered
  assert.strictEqual(
    src.includes('CopilotSidebar'),
    false,
    'CopilotSidebar must not exist in Single Live AI Assistant'
  );
  assert.strictEqual(
    src.includes('CopilotMessageItem'),
    false,
    'ChatGPT-style CopilotMessageItem bubbles must not exist in Single Live AI Assistant'
  );
  assert.strictEqual(
    src.includes('AITaskComposerCard'),
    false,
    'White AITaskComposerCard modal must not exist in Single Live AI Assistant'
  );

  // Required capabilities
  assert.ok(src.includes('LiveActionCard'), 'Expected inline dark-obsidian LiveActionCard');
  assert.ok(src.includes('getProactiveInsights'), 'Expected proactive intelligence integration');
  assert.ok(src.includes('updatePendingAiAction'), 'Expected in-place PATCH edit handler');
  assert.ok(src.includes('peakRmsRef'), 'Expected RMS energy noise gate before Whisper upload');
  assert.ok(
    src.includes('testID="copilot-live-mic-btn"'),
    'Expected prominent voice mic button'
  );
});

test('LiveVoiceOrb supports all 7 required visual states with adaptive FPS and reduced motion', () => {
  const src = fs.readFileSync(
    path.join(ROOT, 'src/components/live/LiveVoiceOrb.tsx'),
    'utf8'
  );

  for (const state of [
    'idle',
    'listening',
    'processing',
    'responding',
    'executing',
    'success',
    'error',
  ]) {
    assert.ok(
      src.includes(`${state}:`),
      `Expected visual state target '${state}' in LiveVoiceOrb.tsx`
    );
  }
  assert.ok(src.includes('targetFps: 30'), 'Expected 30fps power-saving idle state');
  assert.ok(src.includes('reducedMotion'), 'Expected reduced-motion support');
});

test('LiveActionCard renders dark-obsidian inline cards with lifecycle pills and in-place Edit', () => {
  const src = fs.readFileSync(
    path.join(ROOT, 'src/components/live/LiveActionCard.tsx'),
    'utf8'
  );

  assert.ok(src.includes("backgroundColor: '#13131C'"), 'Expected dark obsidian card surface');
  for (const label of ['PENDING', 'EXECUTING', 'COMPLETED', 'CANCELLED', 'FAILED']) {
    assert.ok(src.includes(`'${label}'`), `Expected lifecycle status pill '${label}'`);
  }
  for (const actionType of [
    'create_task',
    'update_task',
    'complete_task',
    'create_calendar_event',
    'update_calendar_event',
    'delete_calendar_event',
    'draft_message',
  ]) {
    assert.ok(
      src.includes(`'${actionType}'`),
      `Expected action type '${actionType}' support in LiveActionCard`
    );
  }
  assert.ok(src.includes('Save Changes'), 'Expected inline Edit mode');
  assert.ok(src.includes('Copy Draft'), 'Expected Copy Draft action for approved message drafts');
});

test('API endpoints and voice service include PATCH action update, proactive insights, and English/domain Whisper hint', () => {
  const apiSrc = fs.readFileSync(path.join(ROOT, 'src/constants/api.ts'), 'utf8');
  const voiceSrc = fs.readFileSync(
    path.join(ROOT, 'src/services/liveVoiceService.ts'),
    'utf8'
  );

  assert.ok(apiSrc.includes("AI_PROACTIVE: '/api/v1/ai/proactive'"), 'Expected AI_PROACTIVE endpoint');
  assert.ok(apiSrc.includes('AI_ACTION_UPDATE:'), 'Expected AI_ACTION_UPDATE endpoint');
  assert.ok(voiceSrc.includes("language = 'en'"), 'Expected English default in transcribeVoiceAudio');
  assert.ok(
    voiceSrc.includes('DEFAULT_WHISPER_PROMPT'),
    'Expected LifeOS domain vocabulary prompt hint for Whisper'
  );
});
