const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const {
  WEB_INPUT_STYLE_ELEMENT_ID,
  WEB_THEME_ATTRIBUTE,
  LIFEOS_WEB_INPUT_CSS,
  injectWebInputStyles,
  applyWebThemeAttribute,
} = require('../build-tests/src/utils/webInputStyles');

test('Global Web Input Focus & Autofill Styles Suite', async (suite) => {
  await suite.test('injectWebInputStyles is a safe no-op when document is unavailable', () => {
    const prevDoc = global.document;
    global.document = undefined;
    try {
      assert.doesNotThrow(() => injectWebInputStyles());
      assert.doesNotThrow(() => applyWebThemeAttribute('dark'));
    } finally {
      global.document = prevDoc;
    }
  });

  await suite.test('injectWebInputStyles injects stylesheet once idempotently and removes inner boxes cleanly', () => {
    const prevDoc = global.document;
    const appended = [];
    const byId = new Map();

    global.document = {
      head: {
        appendChild(node) {
          appended.push(node);
          if (node.id) byId.set(node.id, node);
          return node;
        },
      },
      getElementById(id) {
        return byId.get(id) || null;
      },
      createElement(tag) {
        return { tagName: tag.toUpperCase(), id: '', textContent: '' };
      },
    };

    try {
      injectWebInputStyles();
      injectWebInputStyles();

      assert.strictEqual(appended.length, 1);
      assert.strictEqual(appended[0].tagName, 'STYLE');
      assert.strictEqual(appended[0].id, WEB_INPUT_STYLE_ELEMENT_ID);
      assert.strictEqual(appended[0].textContent, LIFEOS_WEB_INPUT_CSS);
    } finally {
      global.document = prevDoc;
    }
  });

  await suite.test('stylesheet removes default rectangular focus/autofill boxes while preserving Light & Dark theme variables and accessibility indicators', () => {
    assert.strictEqual(LIFEOS_WEB_INPUT_CSS.includes('outline: none !important;'), true);
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes(
        '[data-testid="lifeos-input-group"] input:is(:autofill, :-webkit-autofill)'
      ),
      true
    );
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes(
        '[data-testid="lifeos-input-group"]:has(input:focus-visible, textarea:focus-visible)'
      ),
      true
    );

    // Light defaults preserved on :root for legacy unmigrated screens
    assert.strictEqual(LIFEOS_WEB_INPUT_CSS.includes(':root {'), true);
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('--lifeos-input-autofill-bg: #eff6ff;'),
      true
    );
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('--lifeos-input-focus-border: #2563eb;'),
      true
    );
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('border-color: var(--lifeos-input-focus-border, #2563eb) !important;'),
      true
    );

    // Obsidian Dark + Electric Cyan overrides scoped under [data-lifeos-theme="dark"]
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes(`[${WEB_THEME_ATTRIBUTE}="dark"] {`),
      true
    );
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('--lifeos-input-autofill-bg: #182235;'),
      true
    );
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('--lifeos-input-autofill-fg: #f2f7fc;'),
      true
    );
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('--lifeos-input-focus-border: #36d9f5;'),
      true
    );

    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('@media (forced-colors: active)'),
      true
    );
    assert.strictEqual(
      LIFEOS_WEB_INPUT_CSS.includes('outline: 2px solid Highlight !important;'),
      true
    );
  });

  await suite.test('applyWebThemeAttribute sets and clears data-lifeos-theme safely without global startup activation in _layout.tsx', () => {
    const prevDoc = global.document;
    const attrs = new Map();
    global.document = {
      documentElement: {
        setAttribute(k, v) {
          attrs.set(k, v);
        },
        removeAttribute(k) {
          attrs.delete(k);
        },
      },
    };

    try {
      applyWebThemeAttribute('dark');
      assert.strictEqual(attrs.get(WEB_THEME_ATTRIBUTE), 'dark');
      applyWebThemeAttribute('light');
      assert.strictEqual(attrs.get(WEB_THEME_ATTRIBUTE), 'light');
      applyWebThemeAttribute(null);
      assert.strictEqual(attrs.has(WEB_THEME_ATTRIBUTE), false);
    } finally {
      global.document = prevDoc;
    }

    const rootLayoutSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/app/_layout.tsx'),
      'utf8'
    );
    assert.strictEqual(rootLayoutSrc.includes('applyWebThemeAttribute'), false);
  });

  await suite.test('root layout wires injectWebInputStyles and all composite TextInput wrappers are tagged', () => {
    const rootLayoutSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/app/_layout.tsx'),
      'utf8'
    );
    assert.strictEqual(rootLayoutSrc.includes('injectWebInputStyles'), true);
    assert.strictEqual(rootLayoutSrc.includes("Platform.OS === 'web'"), true);

    const compositeFiles = [
      { rel: '../src/app/(auth)/login.tsx', expectedCount: 2 },
      { rel: '../src/app/(auth)/register.tsx', expectedCount: 4 },
      { rel: '../src/components/tasks/TasksSearchBar.tsx', expectedCount: 1 },
      { rel: '../src/components/copilot/CopilotInputDock.tsx', expectedCount: 1 },
      { rel: '../src/components/calendar/CalendarEventModal.tsx', expectedCount: 1 },
    ];

    for (const entry of compositeFiles) {
      const content = fs.readFileSync(path.resolve(__dirname, entry.rel), 'utf8');
      const matches = content.match(/testID="lifeos-input-group"/g) || [];
      assert.strictEqual(
        matches.length,
        entry.expectedCount,
        `${entry.rel} expected ${entry.expectedCount} tagged composite wrappers, found ${matches.length}`
      );
    }
  });

  await suite.test('composite input wrapper keeps unbroken outer rings without parent inset-shadow occlusion', () => {
    const groupAutofillMatch = LIFEOS_WEB_INPUT_CSS.match(
      /\[data-testid="lifeos-input-group"\]:has\(input:is\(:autofill, :-webkit-autofill\), textarea:is\(:autofill, :-webkit-autofill\)\)\s*\{[^}]*\}/
    );
    assert.ok(groupAutofillMatch, 'Expected composite autofill rule block');
    assert.strictEqual(
      groupAutofillMatch[0].includes('inset'),
      false,
      'Composite wrapper must not use inset box-shadow that child input autofill paints over'
    );
    assert.strictEqual(
      groupAutofillMatch[0].includes('background-color: var(--lifeos-input-autofill-bg, #eff6ff) !important;'),
      true
    );

    const groupAutofillFocusMatch = LIFEOS_WEB_INPUT_CSS.match(
      /\[data-testid="lifeos-input-group"\]:has\(input:is\(:autofill, :-webkit-autofill\), textarea:is\(:autofill, :-webkit-autofill\)\):has\(input:focus-visible, textarea:focus-visible\)\s*\{[^}]*\}/
    );
    assert.ok(groupAutofillFocusMatch, 'Expected composite autofill+focus-visible rule block');
    assert.strictEqual(
      groupAutofillFocusMatch[0].includes('inset'),
      false,
      'Composite autofill+focus wrapper must use outer shadows rather than inset'
    );

    assert.strictEqual(LIFEOS_WEB_INPUT_CSS.includes('overflow: hidden;'), true);
    assert.strictEqual(LIFEOS_WEB_INPUT_CSS.includes('min-width: 0;'), true);
    assert.strictEqual(LIFEOS_WEB_INPUT_CSS.includes('@media (prefers-reduced-motion: reduce)'), true);
  });
});
