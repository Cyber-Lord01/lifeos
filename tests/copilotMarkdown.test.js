const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');

// Install native storage / router / icon mocks before importing TS modules.
require('./mockSecureStore');
require('./mockAsyncStorage');

const React = require('react');
const ReactDOMClient = require('react-dom/client');

const {
  parseMarkdownBlocks,
  parseInlineMarkdown,
  splitTableCells,
  inlineNodesToPlainText,
} = require('../build-tests/src/utils/markdown');

function flattenStyle(style) {
  if (!style) return {};
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map(flattenStyle));
  }
  return typeof style === 'object' ? style : {};
}

function createRnTestInstrumentation() {
  const scrollViewCalls = [];
  const viewCalls = [];
  const textCalls = [];
  const openedUrls = [];

  const mockRn = {
    Platform: { OS: 'ios' },
    StyleSheet: {
      create: (styles) => styles,
    },
    Linking: {
      openURL: async (url) => {
        openedUrls.push(url);
      },
    },
    View: (props) => {
      viewCalls.push({
        style: flattenStyle(props.style),
        props,
      });
      return React.createElement('rn-view', null, props.children || null);
    },
    Text: (props) => {
      textCalls.push({
        style: flattenStyle(props.style),
        accessibilityRole: props.accessibilityRole,
        onPress: props.onPress,
        props,
      });
      return React.createElement('rn-text', null, props.children || null);
    },
    ScrollView: (props) => {
      scrollViewCalls.push({
        horizontal: Boolean(props.horizontal),
        showsHorizontalScrollIndicator: Boolean(
          props.showsHorizontalScrollIndicator
        ),
        nestedScrollEnabled: Boolean(props.nestedScrollEnabled),
        style: flattenStyle(props.style),
        props,
      });
      return React.createElement('rn-scrollview', null, props.children || null);
    },
    Pressable: (props) => {
      const content =
        typeof props.children === 'function'
          ? props.children({ pressed: false })
          : props.children;
      return React.createElement('rn-pressable', null, content || null);
    },
    TextInput: () => null,
    ActivityIndicator: () => null,
    KeyboardAvoidingView: ({ children }) => children || null,
  };

  return {
    mockRn,
    scrollViewCalls,
    viewCalls,
    textCalls,
    openedUrls,
    reset() {
      scrollViewCalls.length = 0;
      viewCalls.length = 0;
      textCalls.length = 0;
      openedUrls.length = 0;
    },
  };
}

function installDomStub() {
  const noopClass = function () {};
  function makeNode(tag) {
    return {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      nodeName: tag.toUpperCase(),
      children: [],
      childNodes: [],
      style: {},
      ownerDocument: null,
      parentNode: null,
      HTMLIFrameElement: noopClass,
      activeElement: null,
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
        this.childNodes.push(c);
        return c;
      },
      removeChild(c) {
        const idx = this.children.indexOf(c);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          this.childNodes.splice(idx, 1);
        }
        c.parentNode = null;
        return c;
      },
      insertBefore(c, ref) {
        const idx = ref ? this.children.indexOf(ref) : -1;
        c.parentNode = this;
        if (idx >= 0) {
          this.children.splice(idx, 0, c);
          this.childNodes.splice(idx, 0, c);
        } else {
          this.children.push(c);
          this.childNodes.push(c);
        }
        return c;
      },
      addEventListener() {},
      removeEventListener() {},
      setAttribute() {},
      removeAttribute() {},
      get firstChild() {
        return this.children[0] || null;
      },
      set textContent(val) {
        this.children.length = 0;
        this.childNodes.length = 0;
        if (val !== undefined && val !== null && String(val) !== '') {
          const tn = { nodeType: 3, nodeValue: String(val), ownerDocument: this.ownerDocument };
          this.children.push(tn);
          this.childNodes.push(tn);
        }
      },
      get textContent() {
        return collectDomText(this);
      },
    };
  }

  const doc = makeNode('#document');
  doc.nodeType = 9;
  doc.defaultView = { HTMLIFrameElement: noopClass };
  doc.createElement = (t) => {
    const node = makeNode(t);
    node.ownerDocument = doc;
    return node;
  };
  doc.createTextNode = (t) => ({ nodeType: 3, nodeValue: String(t), ownerDocument: doc });
  doc.createComment = (t) => ({ nodeType: 8, nodeValue: String(t), ownerDocument: doc });

  const prevDoc = global.document;
  const prevWin = global.window;
  const prevAct = globalThis.IS_REACT_ACT_ENVIRONMENT;

  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  global.document = doc;
  global.window = doc.defaultView;

  return {
    doc,
    restore() {
      global.document = prevDoc;
      global.window = prevWin;
      globalThis.IS_REACT_ACT_ENVIRONMENT = prevAct;
    },
  };
}

function collectDomText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if (!Array.isArray(node.childNodes)) return '';
  return node.childNodes.map(collectDomText).join('');
}

function loadCopilotComponents(rnInstrument) {
  const prevRequire = Module.prototype.require;
  const prevTsExt = require.extensions['.ts'];
  const prevTsxExt = require.extensions['.tsx'];

  Module.prototype.require = function (modulePath) {
    if (modulePath === 'react-native') {
      return rnInstrument.mockRn;
    }
    return prevRequire.call(this, modulePath);
  };

  const compileHook = (mod, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        allowJs: true,
      },
      fileName: filename,
    });
    mod._compile(output.outputText, filename);
  };

  require.extensions['.ts'] = compileHook;
  require.extensions['.tsx'] = compileHook;

  try {
    const markdownCompPath = require.resolve(
      '../src/components/copilot/MarkdownMessageText.tsx'
    );
    const messageItemPath = require.resolve(
      '../src/components/copilot/CopilotMessageItem.tsx'
    );
    delete require.cache[markdownCompPath];
    delete require.cache[messageItemPath];

    const { MarkdownMessageText } = require(markdownCompPath);
    const { CopilotMessageItem } = require(messageItemPath);
    return { MarkdownMessageText, CopilotMessageItem };
  } finally {
    if (prevTsExt) require.extensions['.ts'] = prevTsExt;
    else delete require.extensions['.ts'];
    if (prevTsxExt) require.extensions['.tsx'] = prevTsxExt;
    else delete require.extensions['.tsx'];
  }
}

async function renderToStubDom(doc, element) {
  const container = doc.createElement('div');
  const root = ReactDOMClient.createRoot(container);
  await React.act(async () => {
    root.render(element);
  });
  const text = collectDomText(container);
  await React.act(async () => {
    root.unmount();
  });
  return text;
}

test('Copilot Markdown Parser & Renderer Regression Suite', async (suite) => {
  await suite.test('simple plain-text paragraphs stay clean without spurious formatting', () => {
    const blocks = parseMarkdownBlocks(
      'Good morning.\nEverything looks clear for today.\n\nFirst line  \nSecond line'
    );
    assert.strictEqual(blocks.length, 2);
    assert.strictEqual(blocks[0].type, 'paragraph');
    assert.strictEqual(blocks[1].type, 'paragraph');
    assert.strictEqual(
      inlineNodesToPlainText(blocks[0].inlines),
      'Good morning. Everything looks clear for today.'
    );
    assert.strictEqual(
      inlineNodesToPlainText(blocks[1].inlines),
      'First line\nSecond line'
    );
  });

  await suite.test('headings H1-H6 and inline formatting inside headings', () => {
    const blocks = parseMarkdownBlocks(
      '# Title\n## Section **Two**\n### Sub `code` Heading\n#### Deep Note\n##### Minor Topic\n###### Footnote Header'
    );
    assert.deepStrictEqual(
      blocks.map((b) => [b.type, b.level, inlineNodesToPlainText(b.inlines)]),
      [
        ['heading', 1, 'Title'],
        ['heading', 2, 'Section Two'],
        ['heading', 3, 'Sub code Heading'],
        ['heading', 4, 'Deep Note'],
        ['heading', 5, 'Minor Topic'],
        ['heading', 6, 'Footnote Header'],
      ]
    );
    assert.strictEqual(blocks[1].inlines[1].type, 'bold');
    assert.strictEqual(blocks[2].inlines[1].type, 'code');
  });

  await suite.test('unordered, ordered, nested lists and wrapped continuation lines', () => {
    const blocks = parseMarkdownBlocks(
      [
        '1. First step with',
        '   wrapped continuation text',
        '  - Nested bullet A',
        '  * Nested bullet B',
        '2. **Step Heading**  ',
        '   Hard-break description line',
        '- Standalone bullet item',
      ].join('\n')
    );

    assert.strictEqual(blocks.length, 1);
    assert.strictEqual(blocks[0].type, 'list');
    assert.strictEqual(blocks[0].items.length, 5);

    assert.deepStrictEqual(
      blocks[0].items.map((item) => ({
        ordered: item.ordered,
        marker: item.marker,
        depth: item.depth,
        text: inlineNodesToPlainText(item.inlines),
      })),
      [
        {
          ordered: true,
          marker: '1.',
          depth: 0,
          text: 'First step with wrapped continuation text',
        },
        {
          ordered: false,
          marker: '•',
          depth: 1,
          text: 'Nested bullet A',
        },
        {
          ordered: false,
          marker: '•',
          depth: 1,
          text: 'Nested bullet B',
        },
        {
          ordered: true,
          marker: '2.',
          depth: 0,
          text: 'Step Heading\nHard-break description line',
        },
        {
          ordered: false,
          marker: '•',
          depth: 0,
          text: 'Standalone bullet item',
        },
      ]
    );
  });

  await suite.test('inline bold, italic, boundary whitespace, adjacent markers, nested delimiters, and malformed markers', () => {
    // 1. Boundary whitespace on bold & italic without leaking literal asterisks
    assert.deepStrictEqual(parseInlineMarkdown('**Task Title **'), [
      { type: 'bold', children: [{ type: 'text', text: 'Task Title' }] },
    ]);
    assert.deepStrictEqual(parseInlineMarkdown('** Task Title**'), [
      { type: 'bold', children: [{ type: 'text', text: 'Task Title' }] },
    ]);
    assert.deepStrictEqual(parseInlineMarkdown('** Task Title **'), [
      { type: 'bold', children: [{ type: 'text', text: 'Task Title' }] },
    ]);
    assert.deepStrictEqual(parseInlineMarkdown('*important text*'), [
      { type: 'italic', children: [{ type: 'text', text: 'important text' }] },
    ]);
    assert.deepStrictEqual(parseInlineMarkdown('*important text *'), [
      { type: 'italic', children: [{ type: 'text', text: 'important text' }] },
    ]);
    assert.deepStrictEqual(parseInlineMarkdown('* important text*'), [
      { type: 'italic', children: [{ type: 'text', text: 'important text' }] },
    ]);

    // 2. Multiplication expressions stay plain text
    assert.deepStrictEqual(parseInlineMarkdown('Calculate 5 * 3 * 2 = 30 cleanly.'), [
      { type: 'text', text: 'Calculate 5 * 3 * 2 = 30 cleanly.' },
    ]);

    // 3. Adjacent formatting spans
    const adjacent = parseInlineMarkdown('**First ** and ** Second** with *alpha* **beta**');
    assert.deepStrictEqual(adjacent, [
      { type: 'bold', children: [{ type: 'text', text: 'First' }] },
      { type: 'text', text: ' and ' },
      { type: 'bold', children: [{ type: 'text', text: 'Second' }] },
      { type: 'text', text: ' with ' },
      { type: 'italic', children: [{ type: 'text', text: 'alpha' }] },
      { type: 'text', text: ' ' },
      { type: 'bold', children: [{ type: 'text', text: 'beta' }] },
    ]);

    // 4. Bold containing italic markers and standalone `*` without mis-terminating
    const boldWithInnerItalic = parseInlineMarkdown('**bold *italic* text**');
    assert.strictEqual(boldWithInnerItalic.length, 1);
    assert.strictEqual(boldWithInnerItalic[0].type, 'bold');
    assert.strictEqual(inlineNodesToPlainText(boldWithInnerItalic), 'bold italic text');

    const boldWithTripleEnd = parseInlineMarkdown('**bold *italic***');
    assert.strictEqual(boldWithTripleEnd.length, 1);
    assert.strictEqual(boldWithTripleEnd[0].type, 'bold');
    assert.strictEqual(
      boldWithTripleEnd[0].children.some((n) => n.type === 'italic'),
      true
    );
    assert.strictEqual(inlineNodesToPlainText(boldWithTripleEnd), 'bold italic');

    const boldWithSingleStarMath = parseInlineMarkdown('**Calculate 5 * 3 = 15**');
    assert.deepStrictEqual(boldWithSingleStarMath, [
      { type: 'bold', children: [{ type: 'text', text: 'Calculate 5 * 3 = 15' }] },
    ]);

    const boldWithUnclosedStar = parseInlineMarkdown('**bold with *unclosed star**');
    assert.deepStrictEqual(boldWithUnclosedStar, [
      { type: 'bold', children: [{ type: 'text', text: 'bold with *unclosed star' }] },
    ]);

    const itemPairWithUnclosedInnerStar = parseInlineMarkdown('**item *5** and *other**');
    assert.strictEqual(itemPairWithUnclosedInnerStar[0].type, 'bold');
    assert.strictEqual(
      inlineNodesToPlainText([itemPairWithUnclosedInnerStar[0]]),
      'item *5'
    );

    // 5. Stray spaced `** ` does not swallow a later valid `**real bold**`
    const straySpacedBeforeReal = parseInlineMarkdown('Check ** note and **real bold**');
    assert.strictEqual(
      straySpacedBeforeReal.some(
        (n) => n.type === 'bold' && inlineNodesToPlainText([n]) === 'real bold'
      ),
      true
    );

    // 6. Unclosed `**` inside `*...*` and unclosed `*` before `**...**`
    const unclosedDoubleInsideItalic = parseInlineMarkdown('*start **no close*');
    assert.deepStrictEqual(unclosedDoubleInsideItalic, [
      { type: 'italic', children: [{ type: 'text', text: 'start **no close' }] },
    ]);

    const unclosedItalicBeforeBold = parseInlineMarkdown('*unclosed italic and **Task Title**');
    assert.deepStrictEqual(unclosedItalicBeforeBold, [
      { type: 'text', text: '*unclosed italic and ' },
      { type: 'bold', children: [{ type: 'text', text: 'Task Title' }] },
    ]);
  });

  await suite.test('nested lists with 4-space indentation, multi-level depth, mixed paragraphs & lists', () => {
    const blocks = parseMarkdownBlocks(
      [
        'Today overview:',
        '',
        '- Top bullet',
        '    - Nested 4-space A',
        '      wrapped 4-space continuation',
        '        - Deep 8-space sub-item',
        '    1. Nested 4-space ordered',
        '- Second root bullet',
        '',
        'Summary paragraph after list.',
      ].join('\n')
    );

    assert.strictEqual(blocks.length, 3);
    assert.strictEqual(blocks[0].type, 'paragraph');
    assert.strictEqual(blocks[1].type, 'list');
    assert.strictEqual(blocks[2].type, 'paragraph');

    assert.deepStrictEqual(
      blocks[1].items.map((item) => ({
        ordered: item.ordered,
        marker: item.marker,
        depth: item.depth,
        text: inlineNodesToPlainText(item.inlines),
      })),
      [
        { ordered: false, marker: '•', depth: 0, text: 'Top bullet' },
        {
          ordered: false,
          marker: '•',
          depth: 1,
          text: 'Nested 4-space A wrapped 4-space continuation',
        },
        { ordered: false, marker: '•', depth: 2, text: 'Deep 8-space sub-item' },
        { ordered: true, marker: '1.', depth: 1, text: 'Nested 4-space ordered' },
        { ordered: false, marker: '•', depth: 0, text: 'Second root bullet' },
      ]
    );
  });

  await suite.test('MarkdownMessageText & CopilotMessageItem render left-aligned H1-H6, boundary whitespace, and 4-space nested lists without literal markers', async () => {
    const rnInstrument = createRnTestInstrumentation();
    const dom = installDomStub();
    try {
      const { MarkdownMessageText, CopilotMessageItem } =
        loadCopilotComponents(rnInstrument);

      const stage43Reply = [
        '# Overview H1',
        '## Section H2',
        '### Topic H3',
        '#### Detail H4',
        '##### Note H5',
        '###### Caption H6',
        '',
        'Prioritize **Task Title ** and ** Another Task** with *important text*.',
        '',
        '1. Main Goal',
        '    - Sub-step one',
        '        - Sub-step nested',
      ].join('\n');

      rnInstrument.reset();
      const rendered = await renderToStubDom(
        dom.doc,
        React.createElement(MarkdownMessageText, { text: stage43Reply })
      );

      assert.strictEqual(rendered.includes('**'), false, 'Must not leak literal ** delimiters');
      assert.strictEqual(rendered.includes('*important'), false, 'Must not leak literal * delimiters');
      assert.strictEqual(rendered.includes('Task Title'), true);
      assert.strictEqual(rendered.includes('Another Task'), true);
      assert.strictEqual(rendered.includes('important text'), true);
      assert.strictEqual(rendered.includes('Note H5'), true);
      assert.strictEqual(rendered.includes('Caption H6'), true);
      assert.strictEqual(rendered.includes('Sub-step one'), true);
      assert.strictEqual(rendered.includes('Sub-step nested'), true);

      const headerCalls = rnInstrument.textCalls.filter(
        (c) => c.accessibilityRole === 'header'
      );
      assert.strictEqual(headerCalls.length, 6);
      // Verify monotonic H1 >= H2 >= H3 >= H4 >= H5 >= H6 hierarchy
      for (let i = 1; i < headerCalls.length; i++) {
        assert.ok(
          headerCalls[i - 1].style.fontSize > headerCalls[i].style.fontSize,
          `Heading H${i} fontSize should be larger than H${i + 1}`
        );
      }

      // All rendered text must avoid textAlign: 'justify'
      assert.strictEqual(
        rnInstrument.textCalls.some((c) => c.style.textAlign === 'justify'),
        false
      );

      // Verify CopilotMessageItem assistant output uses left alignment too
      rnInstrument.reset();
      await renderToStubDom(
        dom.doc,
        React.createElement(CopilotMessageItem, {
          message: {
            id: 'stage43-item',
            sender: 'assistant',
            text: 'Check ** Task Title ** below.',
            timestamp: '3:00 PM',
            isEphemeral: true,
          },
          onApplyBentoAction: () => {},
          onCancelBentoAction: () => {},
        })
      );
      assert.strictEqual(
        rnInstrument.textCalls.some((c) => c.style.textAlign === 'justify'),
        false
      );
    } finally {
      dom.restore();
    }
  });

  await suite.test('inline bold, italic, bold_italic, nested markers, escapes, snake_case, and links', () => {
    const nested = parseInlineMarkdown('**bold `code` and *italic***');
    assert.strictEqual(nested[0].type, 'bold');
    assert.strictEqual(inlineNodesToPlainText(nested), 'bold code and italic');

    const boldItalic = parseInlineMarkdown('***urgent*** priority');
    assert.strictEqual(boldItalic[0].type, 'bold_italic');
    assert.strictEqual(inlineNodesToPlainText(boldItalic), 'urgent priority');

    const italicBold = parseInlineMarkdown('*italic with **nested bold** inside*');
    assert.strictEqual(italicBold[0].type, 'italic');
    assert.strictEqual(italicBold[0].children.some((n) => n.type === 'bold'), true);

    const snakeCase = parseInlineMarkdown('Keep access_token and refresh_token safe.');
    assert.deepStrictEqual(snakeCase, [
      { type: 'text', text: 'Keep access_token and refresh_token safe.' },
    ]);

    const escaped = parseInlineMarkdown('Use \\*literal asterisks\\* cleanly.');
    assert.deepStrictEqual(escaped, [
      { type: 'text', text: 'Use *literal asterisks* cleanly.' },
    ]);

    const linked = parseInlineMarkdown(
      'Read [FastAPI docs](https://fastapi.tiangolo.com) today.'
    );
    assert.strictEqual(linked[1].type, 'link');
    assert.strictEqual(linked[1].label, 'FastAPI docs');
    assert.strictEqual(linked[1].url, 'https://fastapi.tiangolo.com');
  });

  await suite.test('fenced code blocks including unclosed EOF fences', () => {
    const blocks = parseMarkdownBlocks(
      [
        '```python',
        'def greet(name: str) -> str:',
        '    return f"Hello, {name}"',
        '```',
        '',
        '```json',
        '{"status": "partial",',
        '  "incomplete": true',
      ].join('\n')
    );

    assert.strictEqual(blocks.length, 2);
    assert.deepStrictEqual(blocks[0], {
      type: 'code_block',
      language: 'python',
      code: 'def greet(name: str) -> str:\n    return f"Hello, {name}"',
    });
    assert.deepStrictEqual(blocks[1], {
      type: 'code_block',
      language: 'json',
      code: '{"status": "partial",\n  "incomplete": true',
    });
  });

  await suite.test('markdown tables with <br> conversion, cell padding, and truncated rows', () => {
    assert.deepStrictEqual(
      splitTableCells('| **Auth** | Uses `access_token` \\| JWT |'),
      ['**Auth**', 'Uses `access_token` | JWT']
    );

    const blocks = parseMarkdownBlocks(
      [
        '| Component | Purpose<br>Details | Status |',
        '| :--- | :---: | ---: |',
        '| **Backend** | FastAPI `auth`<br>Port 8000 | Active |',
        '| Frontend | Mobile & Web |',
        '| **User',
      ].join('\n')
    );

    assert.strictEqual(blocks.length, 1);
    assert.strictEqual(blocks[0].type, 'table');
    assert.strictEqual(blocks[0].headers.length, 3);
    assert.strictEqual(
      inlineNodesToPlainText(blocks[0].headers[1]),
      'Purpose\nDetails'
    );
    assert.strictEqual(blocks[0].rows.length, 3);
    // First row preserves <br> -> \n and inline code/bold
    assert.strictEqual(inlineNodesToPlainText(blocks[0].rows[0][0]), 'Backend');
    assert.strictEqual(
      inlineNodesToPlainText(blocks[0].rows[0][1]),
      'FastAPI auth\nPort 8000'
    );
    // Short row padded cleanly to 3 columns without throwing
    assert.strictEqual(blocks[0].rows[1].length, 3);
    assert.strictEqual(inlineNodesToPlainText(blocks[0].rows[1][2]), '');

    // Truncated '| **User' row pads safely to 3 columns without crashing
    assert.strictEqual(blocks[0].rows[2].length, 3);
    assert.strictEqual(
      inlineNodesToPlainText(blocks[0].rows[2][0]).includes('User'),
      true
    );

    // Standalone truncated pipe text outside a table parses safely as a paragraph
    const standalone = parseMarkdownBlocks('| **User');
    assert.strictEqual(standalone.length, 1);
    assert.strictEqual(standalone[0].type, 'paragraph');
    assert.strictEqual(
      inlineNodesToPlainText(standalone[0].inlines).includes('User'),
      true
    );
  });

  await suite.test('blockquote, horizontal divider, and malformed/unmatched markers fail safely', () => {
    const blocks = parseMarkdownBlocks(
      [
        '> Focus beats busywork every time.',
        '',
        '---',
        '',
        'Calculate 5 * 3 = 15 with unclosed **bold and unclosed `code marker.',
      ].join('\n')
    );

    assert.strictEqual(blocks[0].type, 'blockquote');
    assert.strictEqual(blocks[1].type, 'divider');
    assert.strictEqual(blocks[2].type, 'paragraph');
    const renderedText = inlineNodesToPlainText(blocks[2].inlines);
    assert.strictEqual(renderedText.includes('5 * 3 = 15'), true);
    assert.strictEqual(renderedText.includes('bold'), true);
    assert.strictEqual(renderedText.includes('code marker.'), true);
  });

  await suite.test('MarkdownMessageText & CopilotMessageItem render safely with horizontal ScrollViews and overflow guards', async () => {
    const rnInstrument = createRnTestInstrumentation();
    const dom = installDomStub();
    try {
      const { MarkdownMessageText, CopilotMessageItem } =
        loadCopilotComponents(rnInstrument);

      const complexReply = [
        '## Sprint Plan',
        '',
        'Focus on **high-impact** deliverables first.',
        '',
        '1. Finalize `auth` check',
        '  - Verify [docs](https://example.com/docs)',
        '  - Test edge cases',
        '',
        '```typescript',
        'const status = "ready-for-production-with-a-very-long-horizontal-line";',
        '```',
        '',
        '| Area | Responsibility | Notes |',
        '| --- | --- | --- |',
        '| API | FastAPI endpoint validation | Handles long explanatory strings cleanly |',
        '',
        '> Keep one top priority per block.',
        '',
        '---',
        '',
        'Trailing malformed `unclosed and **User',
      ].join('\n');

      // 1. Render complex MarkdownMessageText
      rnInstrument.reset();
      const mdOutput = await renderToStubDom(
        dom.doc,
        React.createElement(MarkdownMessageText, { text: complexReply })
      );

      assert.strictEqual(mdOutput.includes('Sprint Plan'), true);
      assert.strictEqual(mdOutput.includes('high-impact'), true);
      assert.strictEqual(mdOutput.includes('FastAPI endpoint validation'), true);
      assert.strictEqual(mdOutput.includes('Keep one top priority per block.'), true);

      // Horizontal ScrollView used for both code block and table (2 horizontal scrolls)
      const horizontalScrolls = rnInstrument.scrollViewCalls.filter(
        (c) => c.horizontal === true
      );
      assert.strictEqual(horizontalScrolls.length, 2);

      // Heading and link accessibility roles + safe URL handling
      const headerCalls = rnInstrument.textCalls.filter(
        (c) => c.accessibilityRole === 'header'
      );
      assert.strictEqual(headerCalls.length, 1);
      assert.notStrictEqual(headerCalls[0].style.textAlign, 'justify');

      // Reply body text (paragraphs, list descriptions, blockquotes) is consistently left-aligned (never justified)
      assert.strictEqual(
        rnInstrument.textCalls.some((c) => c.style.textAlign === 'justify'),
        false
      );
      const leftAlignedCalls = rnInstrument.textCalls.filter(
        (c) => c.style.textAlign === 'left'
      );
      assert.strictEqual(leftAlignedCalls.length >= 3, true);

      const linkCall = rnInstrument.textCalls.find(
        (c) => c.accessibilityRole === 'link'
      );
      assert.ok(linkCall && typeof linkCall.onPress === 'function');
      linkCall.onPress();
      assert.deepStrictEqual(rnInstrument.openedUrls, ['https://example.com/docs']);

      // Empty string renders safely without throwing
      const emptyOutput = await renderToStubDom(
        dom.doc,
        React.createElement(MarkdownMessageText, { text: '' })
      );
      assert.strictEqual(emptyOutput, '');

      // 2. Render CopilotMessageItem for live assistant reply
      rnInstrument.reset();
      const assistantOutput = await renderToStubDom(
        dom.doc,
        React.createElement(CopilotMessageItem, {
          message: {
            id: 'live-1',
            sender: 'assistant',
            text: complexReply,
            timestamp: '10:00 AM',
            isEphemeral: true,
          },
          onApplyBentoAction: () => {},
          onCancelBentoAction: () => {},
        })
      );
      assert.strictEqual(assistantOutput.includes('Sprint Plan'), true);
      assert.strictEqual(
        rnInstrument.viewCalls.some((v) => v.style.minWidth === 0),
        true,
        'assistantCol must enforce minWidth: 0 so wide children cannot stretch flex row'
      );
      assert.strictEqual(
        rnInstrument.viewCalls.some((v) => v.style.overflow === 'hidden'),
        true,
        'assistantCard must enforce overflow: hidden to contain horizontal scrollables'
      );

      // 3. Render CopilotMessageItem with highlightedSpan / trailingText seed compatibility
      rnInstrument.reset();
      const seedOutput = await renderToStubDom(
        dom.doc,
        React.createElement(CopilotMessageItem, {
          message: {
            id: 'seed-1',
            sender: 'assistant',
            text: "I've updated ",
            highlightedSpan: '“Call Marcus re: Court booking”',
            trailingText: ". You're completely set!",
            syncedBadgeText: 'Synced with Calendar & Reminders',
            timestamp: '10:01 AM',
          },
          onApplyBentoAction: () => {},
          onCancelBentoAction: () => {},
        })
      );
      assert.strictEqual(
        seedOutput.includes(
          "I've updated “Call Marcus re: Court booking”. You're completely set!"
        ),
        true
      );
      assert.strictEqual(
        seedOutput.includes('Synced with Calendar & Reminders'),
        true
      );
      assert.strictEqual(
        rnInstrument.textCalls.some((c) => c.style.textAlign === 'justify'),
        false
      );
      assert.strictEqual(
        rnInstrument.textCalls.some((c) => c.style.textAlign === 'left'),
        true
      );

      // 4. Render CopilotMessageItem for user message
      rnInstrument.reset();
      const userOutput = await renderToStubDom(
        dom.doc,
        React.createElement(CopilotMessageItem, {
          message: {
            id: 'u-1',
            sender: 'user',
            text: 'Help me plan my priorities for this week.',
            timestamp: '10:02 AM',
            isEphemeral: true,
          },
          onApplyBentoAction: () => {},
          onCancelBentoAction: () => {},
        })
      );
      assert.strictEqual(
        userOutput.includes('Help me plan my priorities for this week.'),
        true
      );
      assert.strictEqual(
        rnInstrument.textCalls.some((c) => c.style.textAlign === 'justify'),
        false
      );
    } finally {
      dom.restore();
    }
  });
});
