const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const ReactDOMClient = require('react-dom/client');
const ReactDOMServer = require('react-dom/server');

function flattenStyle(style) {
  if (!style) return {};
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.filter(Boolean).map(flattenStyle));
  }
  return typeof style === 'object' ? style : {};
}

function createHostComponent(tagName) {
  return function MockComponent(props) {
    const nextProps = { ...props };
    if (nextProps.style !== undefined) {
      nextProps['data-style'] = JSON.stringify(flattenStyle(nextProps.style));
      delete nextProps.style;
    }
    if (nextProps.accessibilityState !== undefined) {
      nextProps['data-a11y-state'] = JSON.stringify(nextProps.accessibilityState);
      delete nextProps.accessibilityState;
    }
    if (nextProps.accessibilityValue !== undefined) {
      nextProps['data-a11y-value'] = JSON.stringify(nextProps.accessibilityValue);
      delete nextProps.accessibilityValue;
    }
    if (nextProps.accessibilityRole !== undefined) {
      nextProps['data-a11y-role'] = nextProps.accessibilityRole;
      delete nextProps.accessibilityRole;
    }
    if (nextProps.accessibilityLabel !== undefined) {
      nextProps['aria-label'] = nextProps.accessibilityLabel;
      delete nextProps.accessibilityLabel;
    }
    if (nextProps.accessibilityHint !== undefined) {
      nextProps['data-a11y-hint'] = nextProps.accessibilityHint;
      delete nextProps.accessibilityHint;
    }
    if (nextProps.testID !== undefined) {
      nextProps['data-testid'] = nextProps.testID;
      delete nextProps.testID;
    }
    delete nextProps.onPress;
    delete nextProps.onFocus;
    delete nextProps.onBlur;
    delete nextProps.onRequestClose;
    delete nextProps.activeOpacity;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.contentContainerStyle;
    delete nextProps.bounces;
    delete nextProps.numberOfLines;
    delete nextProps.placeholderTextColor;
    delete nextProps.selectionColor;
    delete nextProps.accessibilityViewIsModal;
    return React.createElement(tagName, nextProps, props.children);
  };
}

function installDomStub() {
  const noopClass = function () {};
  function collectDomText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (!Array.isArray(node.childNodes)) return '';
    return node.childNodes.map(collectDomText).join(' ').replace(/\s+/g, ' ').trim();
  }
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
          const tn = {
            nodeType: 3,
            nodeValue: String(val),
            ownerDocument: this.ownerDocument,
          };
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
  doc.createTextNode = (t) => ({
    nodeType: 3,
    nodeValue: String(t),
    ownerDocument: doc,
  });
  doc.createComment = (t) => ({
    nodeType: 8,
    nodeValue: String(t),
    ownerDocument: doc,
  });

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

function loadDesignSystemWithMocks({
  colorScheme = 'dark',
  windowWidth = 390,
  platformOs = 'ios',
  omitAbsoluteFill = false,
  asyncStorageAdapter = null,
} = {}) {
  const defaultAsyncStore = new Map();
  const resolvedAsyncStorage = asyncStorageAdapter ?? {
    getItem: async (k) => (defaultAsyncStore.has(k) ? defaultAsyncStore.get(k) : null),
    setItem: async (k, v) => {
      defaultAsyncStore.set(k, String(v));
    },
  };

  const styleSheetMock = omitAbsoluteFill
    ? { create: (styles) => styles }
    : {
        hairlineWidth: 1,
        absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
        absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
        create: (styles) => styles,
      };

  const mockRn = {
    Platform: {
      OS: platformOs,
      select: (map) => map[platformOs] ?? map.default,
    },
    StyleSheet: styleSheetMock,
    View: createHostComponent('rn-view'),
    Text: createHostComponent('rn-text'),
    TextInput: (props) =>
      React.createElement('input', {
        'data-testid': props.testID,
        'aria-label': props.accessibilityLabel,
        disabled: props.editable === false,
        placeholder: props.placeholder,
        value: props.value,
        'data-style': JSON.stringify(flattenStyle(props.style)),
      }),
    TouchableOpacity: createHostComponent('rn-touchable'),
    Pressable: (props) => {
      const styleValue =
        typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
      return createHostComponent('rn-pressable')({ ...props, style: styleValue });
    },
    ScrollView: createHostComponent('rn-scroll'),
    ActivityIndicator: (props) =>
      React.createElement('rn-spinner', { 'data-color': props.color, 'data-size': props.size }),
    Modal: (props) =>
      props.visible
        ? React.createElement(
            'rn-modal',
            { 'data-animation': props.animationType },
            props.children
          )
        : null,
    useColorScheme: () => colorScheme,
    useWindowDimensions: () => ({ width: windowWidth, height: 844 }),
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
      addEventListener: () => ({ remove: () => {} }),
    },
  };

  const mockIcons = new Proxy(
    {},
    {
      get: (_target, prop) => (props) =>
        React.createElement('rn-icon', {
          'data-icon': String(prop),
          'data-color': props.color,
          'data-size': props.size,
        }),
    }
  );

  const mockSvg = {
    __esModule: true,
    default: createHostComponent('rn-svg'),
    Svg: createHostComponent('rn-svg'),
    Circle: createHostComponent('rn-svg-circle'),
    Defs: createHostComponent('rn-svg-defs'),
    RadialGradient: createHostComponent('rn-svg-radial-gradient'),
    LinearGradient: createHostComponent('rn-svg-linear-gradient'),
    Stop: createHostComponent('rn-svg-stop'),
  };

  const mockLinearGradient = {
    __esModule: true,
    LinearGradient: (props) =>
      React.createElement(
        'rn-linear-gradient',
        {
          'data-colors': JSON.stringify(props.colors ?? []),
          'data-style': JSON.stringify(flattenStyle(props.style)),
        },
        props.children
      ),
  };

  const uiDir = path.resolve(__dirname, '../src/components/ui');
  const constantsDir = path.resolve(__dirname, '../src/constants');
  const contextDir = path.resolve(__dirname, '../src/context');

  const prevRequire = Module.prototype.require;
  const origTsExt = require.extensions['.ts'];
  const origTsxExt = require.extensions['.tsx'];

  const compileHook = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        allowJs: true,
      },
      fileName: filename,
    });
    return module._compile(transpiled.outputText, filename);
  };

  require.extensions['.ts'] = compileHook;
  require.extensions['.tsx'] = compileHook;

  for (const key of Object.keys(require.cache)) {
    if (
      key.startsWith(uiDir) ||
      key.startsWith(constantsDir) ||
      key.startsWith(contextDir)
    ) {
      delete require.cache[key];
    }
  }

  Module.prototype.require = function patchedRequire(request) {
    if (request === 'react-native') return mockRn;
    if (request === 'lucide-react-native') return mockIcons;
    if (request === 'react-native-svg') return mockSvg;
    if (request === 'expo-linear-gradient') return mockLinearGradient;
    if (request === '@react-native-async-storage/async-storage') {
      if (asyncStorageAdapter === 'throw') {
        throw new Error('AsyncStorage native binding unavailable');
      }
      return {
        __esModule: true,
        default: resolvedAsyncStorage,
        ...resolvedAsyncStorage,
      };
    }
    return prevRequire.apply(this, arguments);
  };

  try {
    const tokens = require(path.join(constantsDir, 'designTokens.ts'));
    const legacyTheme = require(path.join(constantsDir, 'theme.ts'));
    const themeContext = require(path.join(contextDir, 'ThemeContext.tsx'));
    const ui = require(path.join(uiDir, 'index.ts'));
    return { tokens, legacyTheme, themeContext, ui, defaultAsyncStore };
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = origTsExt;
    require.extensions['.tsx'] = origTsxExt;
  }
}

test('Stage 6.0-B / Phase 1B tokens use DM Sans exclusively, module accents, geometry, and legacy parity', () => {
  const { tokens, legacyTheme } = loadDesignSystemWithMocks();

  // Matte Studio Graphite Dark Palette hex values
  assert.equal(tokens.DARK_THEME_COLORS.backgroundPrimary, '#0E0F12');
  assert.equal(tokens.DARK_THEME_COLORS.backgroundSecondary, '#16181D');
  assert.equal(tokens.DARK_THEME_COLORS.surfacePrimary, '#15171B');
  assert.equal(tokens.DARK_THEME_COLORS.surfaceSecondary, '#1E2127');
  assert.equal(tokens.DARK_THEME_COLORS.surfaceTertiary, '#262A32');
  assert.equal(tokens.DARK_THEME_COLORS.borderSubtle, 'rgba(255, 255, 255, 0.07)');
  assert.equal(tokens.DARK_THEME_COLORS.borderActive, 'rgba(255, 255, 255, 0.18)');
  assert.equal(tokens.DARK_THEME_COLORS.textPrimary, '#F5F6F8');
  assert.equal(tokens.DARK_THEME_COLORS.textSecondary, '#9CA3AF');
  assert.equal(tokens.DARK_THEME_COLORS.textMuted, '#6B7280');
  assert.equal(tokens.DARK_THEME_COLORS.accentCyan, '#F5F6F8');
  assert.equal(tokens.DARK_THEME_COLORS.accentTeal, '#14B8A6');
  assert.equal(tokens.DARK_THEME_COLORS.accentViolet, '#818CF8');
  assert.equal(tokens.DARK_THEME_COLORS.accentBlue, '#3B82F6');
  assert.equal(tokens.DARK_THEME_COLORS.success, '#22C55E');
  assert.equal(tokens.DARK_THEME_COLORS.warning, '#FBBF24');
  assert.equal(tokens.DARK_THEME_COLORS.danger, '#F87171');

  // Apple Studio Silver Light theme parity
  assert.equal(tokens.LIGHT_THEME_COLORS.backgroundPrimary, '#DFE3EA');
  assert.equal(tokens.LIGHT_THEME_COLORS.surfacePrimary, '#FBFBFD');
  assert.equal(tokens.LIGHT_THEME_COLORS.accentCyan, '#111214');
  assert.equal(tokens.LIGHT_THEME_COLORS.accentBlue, '#2563EB');
  assert.deepEqual(
    Object.keys(tokens.LIGHT_THEME_COLORS).sort(),
    Object.keys(tokens.DARK_THEME_COLORS).sort()
  );
  assert.notEqual(
    tokens.LIGHT_THEME_COLORS.backgroundPrimary,
    tokens.DARK_THEME_COLORS.backgroundPrimary
  );

  // Exclusive DM Sans typography scale & tabular numerals
  assert.equal(tokens.INTER_FONTS, undefined);
  assert.equal(tokens.DM_SANS_FONTS.regular, 'DMSans_400Regular');
  assert.equal(tokens.DM_SANS_FONTS.medium, 'DMSans_500Medium');
  assert.equal(tokens.DM_SANS_FONTS.semiBold, 'DMSans_600SemiBold');
  assert.equal(tokens.DM_SANS_FONTS.bold, 'DMSans_700Bold');

  const { typography } = tokens.OBSIDIAN_DARK_THEME;
  assert.equal(typography.display.fontFamily, 'DMSans_700Bold');
  assert.equal(typography.display.fontSize, 32);
  assert.equal(typography.h1.fontFamily, 'DMSans_700Bold');
  assert.equal(typography.h2.fontFamily, 'DMSans_600SemiBold');
  assert.equal(typography.h3.fontFamily, 'DMSans_600SemiBold');
  assert.equal(typography.bodyLarge.fontFamily, 'DMSans_400Regular');
  assert.equal(typography.body.fontFamily, 'DMSans_400Regular');
  assert.equal(typography.bodySmall.fontFamily, 'DMSans_400Regular');
  assert.equal(typography.label.fontFamily, 'DMSans_500Medium');
  assert.equal(typography.caption.fontFamily, 'DMSans_500Medium');
  assert.deepEqual(typography.tabular.fontVariant, ['tabular-nums']);

  // Module accents in Dark & Light themes
  assert.deepEqual(
    Object.keys(tokens.OBSIDIAN_DARK_THEME.moduleAccents),
    ['home', 'tasks', 'calendar', 'finance', 'copilot', 'profile']
  );
  assert.equal(tokens.OBSIDIAN_DARK_THEME.moduleAccents.home.primary, '#F5F6F8');
  assert.equal(tokens.OBSIDIAN_DARK_THEME.moduleAccents.tasks.primary, '#22C55E');
  assert.equal(tokens.OBSIDIAN_DARK_THEME.moduleAccents.tasks.secondary, '#14B8A6');
  assert.equal(tokens.OBSIDIAN_DARK_THEME.moduleAccents.calendar.primary, '#3B82F6');
  assert.equal(tokens.OBSIDIAN_DARK_THEME.moduleAccents.finance.primary, '#14B8A6');
  assert.equal(tokens.OBSIDIAN_DARK_THEME.moduleAccents.copilot.primary, '#818CF8');
  assert.equal(
    tokens.OBSIDIAN_LIGHT_THEME.moduleAccents.copilot.primary,
    tokens.LIGHT_THEME_COLORS.accentViolet
  );

  // Spacing, Radii (12-16px card/control, 20px dialog), & Layout rules (248px / 72px / 900px)
  assert.equal(tokens.SPACE['space-1'], 4);
  assert.equal(tokens.SPACE['space-12'], 48);
  assert.equal(tokens.RADII.control, 12);
  assert.equal(tokens.RADII.card, 16);
  assert.equal(tokens.RADII.dialog, 20);
  assert.equal(tokens.LAYOUT_RULES.desktopBreakpoint, 900);
  assert.equal(tokens.LAYOUT_RULES.desktop.sidebarWidth, 248);
  assert.equal(tokens.LAYOUT_RULES.desktop.sidebarCollapsedWidth, 72);
  assert.equal(tokens.OBSIDIAN_DARK_THEME.elevation.standard.borderRadius, 16);
  assert.equal(tokens.OBSIDIAN_DARK_THEME.elevation.floating.borderRadius, 20);

  // Legacy theme.ts backwards compatibility + designTokens re-export
  assert.ok(legacyTheme.Colors.primary);
  assert.ok(legacyTheme.Fonts.regular);
  assert.ok(legacyTheme.Typography.displayLg);
  assert.ok(legacyTheme.Spacing.md);
  assert.ok(legacyTheme.BorderRadius.card);
  assert.ok(legacyTheme.CommonStyles.glassCard);
  assert.equal(legacyTheme.OBSIDIAN_DARK_THEME.colors.backgroundPrimary, '#0E0F12');
});

test('ThemeProvider supports persistence, system resolution, sidebar collapse, race safety, and unmount protection', async () => {
  const domEnv = installDomStub();
  try {
    const store = new Map();
    const { themeContext } = loadDesignSystemWithMocks({
      colorScheme: 'light',
      windowWidth: 1280,
      asyncStorageAdapter: {
        getItem: async (k) => (store.has(k) ? store.get(k) : null),
        setItem: async (k, v) => {
          store.set(k, v);
        },
      },
    });
    const {
      ThemeProvider,
      useTheme,
      resolveThemeMode,
      parseStoredThemePreference,
      parseStoredSidebarCollapsed,
      THEME_PREFERENCE_STORAGE_KEY,
      SIDEBAR_COLLAPSED_STORAGE_KEY,
    } = themeContext;

    // 1. Pure parsers & system resolution
    assert.equal(resolveThemeMode('dark', 'light'), 'dark');
    assert.equal(resolveThemeMode('light', 'dark'), 'light');
    assert.equal(resolveThemeMode('system', 'light'), 'light');
    assert.equal(resolveThemeMode('system', 'dark'), 'dark');
    assert.equal(resolveThemeMode('system', null), 'dark');
    assert.equal(parseStoredThemePreference('light'), 'light');
    assert.equal(parseStoredThemePreference('invalid-mode'), null);
    assert.equal(parseStoredSidebarCollapsed('true'), true);
    assert.equal(parseStoredSidebarCollapsed('false'), false);
    assert.equal(parseStoredSidebarCollapsed('1'), null);

    const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

    // 2. Hydration from stored preferences (light + collapsed sidebar) & runtime mutations
    store.set(THEME_PREFERENCE_STORAGE_KEY, 'light');
    store.set(SIDEBAR_COLLAPSED_STORAGE_KEY, 'true');

    let latestCtx = null;
    function Probe() {
      latestCtx = useTheme();
      return null;
    }

    const container1 = domEnv.doc.createElement('div');
    const root1 = ReactDOMClient.createRoot(container1);
    await React.act(async () => {
      root1.render(React.createElement(ThemeProvider, null, React.createElement(Probe)));
      await flushAsync();
    });

    assert.equal(latestCtx.isThemeHydrated, true);
    assert.equal(latestCtx.preference, 'light');
    assert.equal(latestCtx.mode, 'light');
    assert.equal(latestCtx.isSidebarCollapsed, true);
    assert.equal(latestCtx.activeSidebarWidth, 72);
    assert.equal(latestCtx.getModuleAccent('tasks').primary, '#16A34A');

    await React.act(async () => {
      latestCtx.toggleSidebar();
      latestCtx.setPreference('system');
      await flushAsync();
    });

    assert.equal(latestCtx.isSidebarCollapsed, false);
    assert.equal(latestCtx.activeSidebarWidth, 248);
    assert.equal(latestCtx.preference, 'system');
    assert.equal(latestCtx.mode, 'light'); // colorScheme is 'light'
    assert.equal(store.get(SIDEBAR_COLLAPSED_STORAGE_KEY), 'false');
    assert.equal(store.get(THEME_PREFERENCE_STORAGE_KEY), 'system');

    await React.act(async () => {
      root1.unmount();
    });

    // 3. Race protection: user mutates theme/sidebar while delayed hydration is pending
    let resolveDelayedTheme;
    let resolveDelayedSidebar;
    const delayedStorage = {
      getItem(key) {
        if (key === THEME_PREFERENCE_STORAGE_KEY) {
          return new Promise((res) => {
            resolveDelayedTheme = res;
          });
        }
        return new Promise((res) => {
          resolveDelayedSidebar = res;
        });
      },
      setItem: async () => {},
    };

    const container2 = domEnv.doc.createElement('div');
    const root2 = ReactDOMClient.createRoot(container2);
    await React.act(async () => {
      root2.render(
        React.createElement(
          ThemeProvider,
          { storage: delayedStorage, forcedViewportWidth: 390 },
          React.createElement(Probe)
        )
      );
      await flushAsync();
    });

    assert.equal(latestCtx.preference, 'light');
    assert.equal(latestCtx.activeSidebarWidth, 0); // mobile viewport

    await React.act(async () => {
      latestCtx.setPreference('system');
      latestCtx.setSidebarCollapsed(true);
      await flushAsync();
    });

    await React.act(async () => {
      resolveDelayedTheme('light');
      resolveDelayedSidebar('false');
      await flushAsync();
    });

    assert.equal(latestCtx.preference, 'system');
    assert.equal(latestCtx.isSidebarCollapsed, true);
    assert.equal(latestCtx.isThemeHydrated, true);

    await React.act(async () => {
      root2.unmount();
    });

    // 4. Unmount safety + malformed/failing storage: no crash, no state update after unmount
    let resolveUnmountedRead;
    const unmountStorage = {
      getItem: () =>
        new Promise((res) => {
          resolveUnmountedRead = res;
        }),
      setItem: async () => {
        throw new Error('Disk full');
      },
    };
    let unmountProbeApplies = 0;
    function CountingProbe() {
      latestCtx = useTheme();
      unmountProbeApplies++;
      return null;
    }
    const container3 = domEnv.doc.createElement('div');
    const root3 = ReactDOMClient.createRoot(container3);
    await React.act(async () => {
      root3.render(
        React.createElement(
          ThemeProvider,
          { storage: unmountStorage },
          React.createElement(CountingProbe)
        )
      );
      await flushAsync();
    });
    const rendersBeforeUnmount = unmountProbeApplies;
    await React.act(async () => {
      root3.unmount();
    });
    resolveUnmountedRead('light');
    await flushAsync();
    assert.equal(unmountProbeApplies, rendersBeforeUnmount);

    // Malformed & failing storage fallback
    const malformedStorage = {
      getItem: async () => '{corrupt',
      setItem: async () => {
        throw new Error('Read-only storage');
      },
    };
    const container4 = domEnv.doc.createElement('div');
    const root4 = ReactDOMClient.createRoot(container4);
    await React.act(async () => {
      root4.render(
        React.createElement(
          ThemeProvider,
          { storage: malformedStorage },
          React.createElement(Probe)
        )
      );
      await flushAsync();
    });
    assert.equal(latestCtx.preference, 'light');
    assert.equal(latestCtx.isSidebarCollapsed, false);
    assert.doesNotThrow(() => latestCtx.setPreference('light'));
    await React.act(async () => {
      await flushAsync();
      root4.unmount();
    });

    // Unavailable AsyncStorage module gracefully degrades
    const { themeContext: unavailableCtx } = loadDesignSystemWithMocks({
      asyncStorageAdapter: 'throw',
    });
    const container5 = domEnv.doc.createElement('div');
    const root5 = ReactDOMClient.createRoot(container5);
    let unavailableProbe = null;
    function ProbeUnavailable() {
      unavailableProbe = unavailableCtx.useTheme();
      return null;
    }
    await React.act(async () => {
      root5.render(
        React.createElement(
          unavailableCtx.ThemeProvider,
          null,
          React.createElement(ProbeUnavailable)
        )
      );
      await flushAsync();
    });
    assert.equal(unavailableProbe.preference, 'light');
    assert.equal(unavailableProbe.isThemeHydrated, true);
    await React.act(async () => {
      root5.unmount();
    });
  } finally {
    domEnv.restore();
  }
});

test('UI primitives render consistently across Dark/Light, Mobile/Desktop, collapsed sidebar, 20px dialogs, lifeos-input-group, ScreenHeader, and omitted StyleSheet.absoluteFill', () => {
  const { themeContext, ui, tokens } = loadDesignSystemWithMocks({
    platformOs: 'web',
    omitAbsoluteFill: true,
  });
  const { ThemeProvider } = themeContext;
  const {
    Button,
    Card,
    Input,
    Badge,
    Modal,
    BottomSheet,
    Navigation,
    LinearProgress,
    CircularProgress,
    ChartContainer,
    EmptyState,
    LoadingState,
    ErrorState,
    ResponsiveContainer,
    ResponsiveGrid,
    ScreenHeader,
  } = ui;

  function Showcase({ navCollapsed = false }) {
    return React.createElement(
      ResponsiveContainer,
      { testID: 'resp-container', maxWidth: 'content' },
      React.createElement(ScreenHeader, {
        title: 'Tasks',
        overline: 'LIFEOS',
        subtitle: 'Daily Rituals & Priorities',
        moduleAccent: 'tasks',
        notificationCount: 3,
        onNotificationPress: () => {},
        avatarLabel: 'AM',
        onAvatarPress: () => {},
        trailingAction: React.createElement(Badge, { label: 'Sync OK', tone: 'success' }),
        testID: 'screen-header',
        notificationTestID: 'header-bell',
        avatarTestID: 'header-avatar',
      }),
      React.createElement(Button, { label: 'Confirm Action', variant: 'primary', testID: 'btn-primary' }),
      React.createElement(Button, { label: 'Cancel', variant: 'secondary', testID: 'btn-secondary' }),
      React.createElement(Button, { label: 'Delete Item', variant: 'destructive', loading: true, testID: 'btn-danger' }),
      React.createElement(
        Card,
        { title: 'Adaptive Intelligence', purpose: 'recommendation', testID: 'card-ai' },
        React.createElement(Badge, { label: 'Copilot Insight', tone: 'violet', testID: 'badge-ai' })
      ),
      React.createElement(Input, {
        label: 'Monthly Budget',
        required: true,
        numericTabular: true,
        error: 'Budget must be positive',
        testID: 'input-budget',
      }),
      React.createElement(LinearProgress, {
        progress: 0.72,
        label: 'Goal completion',
        showPercentage: true,
        testID: 'linear-progress',
      }),
      React.createElement(CircularProgress, {
        progress: 0.5,
        caption: 'Focus time',
        testID: 'circular-progress',
      }),
      React.createElement(
        ChartContainer,
        {
          title: 'Cash Flow',
          headlineValue: '$4,250.00',
          headlineDeltaLabel: '+12%',
          legend: [{ label: 'Income', shape: 'dot', value: '$6,000' }],
          testID: 'chart-container',
        },
        React.createElement('div', null, 'Chart Canvas')
      ),
      React.createElement(
        ResponsiveGrid,
        { testID: 'resp-grid', desktopColumns: 2 },
        React.createElement(EmptyState, {
          title: 'No upcoming bills',
          description: 'Recurring expenses will appear here.',
          actionLabel: 'Add bill',
          onAction: () => {},
          testID: 'empty-state',
        }),
        React.createElement(ErrorState, {
          description: 'Could not sync ledger right now.',
          onRetry: () => {},
          testID: 'error-state',
        })
      ),
      React.createElement(LoadingState, { variant: 'skeleton', rows: 2, testID: 'loading-state' }),
      React.createElement(Navigation, {
        activeKey: 'tasks',
        onSelect: () => {},
        collapsed: navCollapsed,
        onToggleCollapse: () => {},
        testID: 'primary-nav',
      }),
      React.createElement(
        Modal,
        {
          visible: true,
          title: 'Delete transaction?',
          tone: 'destructive',
          onClose: () => {},
          testID: 'adaptive-modal',
        },
        React.createElement('div', null, 'Permanent deletion confirmation')
      ),
      React.createElement(
        BottomSheet,
        {
          visible: true,
          title: 'Quick Task',
          onClose: () => {},
          testID: 'bottom-sheet',
        },
        React.createElement('div', null, 'Sheet body')
      )
    );
  }

  // Mobile Obsidian Dark
  const mobileDarkHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { preference: 'dark', forcedViewportWidth: 390, storage: null },
      React.createElement(Showcase)
    )
  );

  assert.ok(mobileDarkHtml.includes('data-testid="screen-header"'));
  assert.ok(mobileDarkHtml.includes('Daily Rituals &amp; Priorities'));
  assert.ok(mobileDarkHtml.includes('Notifications, 3 unread'));
  assert.ok(mobileDarkHtml.includes('data-testid="lifeos-input-group"'));
  assert.ok(mobileDarkHtml.includes('borderRadius&quot;:20')); // 20px modal/dialog radius
  assert.ok(mobileDarkHtml.includes('borderTopLeftRadius&quot;:20')); // 20px sheet top radius
  assert.ok(mobileDarkHtml.includes(tokens.DARK_THEME_COLORS.accentCyan));
  assert.ok(mobileDarkHtml.includes(tokens.DARK_THEME_COLORS.success)); // Tasks Emerald accent
  assert.ok(mobileDarkHtml.includes(tokens.DARK_THEME_COLORS.surfaceIntelligence));
  assert.ok(mobileDarkHtml.includes('justifyContent&quot;:&quot;flex-end&quot;'));

  // Desktop Light (Expanded 248px sidebar)
  const desktopExpandedHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { preference: 'light', forcedViewportWidth: 1280, storage: null },
      React.createElement(Showcase, { navCollapsed: false })
    )
  );

  assert.ok(desktopExpandedHtml.includes(tokens.LIGHT_THEME_COLORS.surfacePrimary));
  assert.ok(desktopExpandedHtml.includes('Adaptive OS'));
  assert.ok(desktopExpandedHtml.includes('width&quot;:248'));
  assert.ok(desktopExpandedHtml.includes('data-testid="nav-sidebar-toggle"'));
  assert.ok(desktopExpandedHtml.includes('Collapse sidebar navigation'));
  assert.ok(desktopExpandedHtml.includes('justifyContent&quot;:&quot;center&quot;'));

  // Desktop Dark (Collapsed 72px sidebar with tooltips & expand label)
  const desktopCollapsedHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { preference: 'dark', forcedViewportWidth: 1280, storage: null },
      React.createElement(Showcase, { navCollapsed: true })
    )
  );

  assert.ok(desktopCollapsedHtml.includes('width&quot;:72'));
  assert.ok(desktopCollapsedHtml.includes('Expand sidebar navigation'));
  assert.ok(desktopCollapsedHtml.includes('title="Home"'));
  assert.ok(desktopCollapsedHtml.includes('title="Tasks"'));
});

test('Phase 3 onboardingTheme bridge, 5-step Onboarding slides, and Login/Register screens adapt cleanly to Dark/Light and Mobile/Desktop', () => {
  const { tokens, themeContext } = loadDesignSystemWithMocks({
    platformOs: 'web',
  });
  const srcDir = path.resolve(__dirname, '../src');
  const prevRequire = Module.prototype.require;
  const origTsExt = require.extensions['.ts'];
  const origTsxExt = require.extensions['.tsx'];

  const createAnimVal = (initial) => ({
    _value: initial,
    setValue(v) {
      this._value = v;
    },
    interpolate: () => 0,
  });

  const mockSvg = {
    __esModule: true,
    default: createHostComponent('rn-svg'),
    Circle: createHostComponent('rn-svg-circle'),
    Path: createHostComponent('rn-svg-path'),
    Rect: createHostComponent('rn-svg-rect'),
    Line: createHostComponent('rn-svg-line'),
  };

  const mockRn = {
    Platform: {
      OS: 'web',
      select: (map) => map.web ?? map.default,
    },
    StyleSheet: {
      hairlineWidth: 1,
      absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      create: (styles) => styles,
    },
    View: createHostComponent('rn-view'),
    Text: createHostComponent('rn-text'),
    TextInput: (props) =>
      React.createElement('input', {
        'data-testid': props.testID,
        'aria-label': props.accessibilityLabel,
        placeholder: props.placeholder,
        value: props.value,
        readOnly: true,
        'data-style': JSON.stringify(flattenStyle(props.style)),
      }),
    TouchableOpacity: createHostComponent('rn-touchable'),
    Pressable: (props) => {
      const styleValue =
        typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
      return createHostComponent('rn-pressable')({ ...props, style: styleValue });
    },
    ScrollView: (props) =>
      React.createElement(
        'rn-scroll',
        {
          'data-style': JSON.stringify(flattenStyle(props.style)),
          'data-content-style': JSON.stringify(flattenStyle(props.contentContainerStyle)),
        },
        props.children
      ),
    KeyboardAvoidingView: createHostComponent('rn-kav'),
    ActivityIndicator: (props) =>
      React.createElement('rn-spinner', { 'data-color': props.color, 'data-size': props.size }),
    Alert: { alert: () => {} },
    Easing: {
      inOut: (fn) => fn,
      sin: () => 0,
      ease: () => 0,
    },
    Animated: {
      Value: function AnimatedValue(v) {
        return createAnimVal(v);
      },
      View: createHostComponent('rn-animated-view'),
      timing: () => ({ start: (cb) => cb?.(), stop: () => {} }),
      parallel: () => ({ start: (cb) => cb?.(), stop: () => {} }),
      sequence: () => ({ start: (cb) => cb?.(), stop: () => {} }),
      loop: () => ({ start: () => {}, stop: () => {} }),
    },
    useColorScheme: () => 'dark',
    useWindowDimensions: () => ({ width: 1280, height: 800 }),
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
      addEventListener: () => ({ remove: () => {} }),
    },
  };

  const mockIcons = new Proxy(
    {},
    {
      get: (_target, prop) => (props) =>
        React.createElement('rn-icon', {
          'data-icon': String(prop),
          'data-color': props.color,
          'data-size': props.size,
        }),
    }
  );

  const compileHook = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.React,
        esModuleInterop: true,
        allowJs: true,
      },
      fileName: filename,
    });
    return module._compile(transpiled.outputText, filename);
  };

  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(srcDir)) {
      delete require.cache[key];
    }
  }

  require.extensions['.ts'] = compileHook;
  require.extensions['.tsx'] = compileHook;

  Module.prototype.require = function patchedPhase3Require(request) {
    if (request === 'react-native') return mockRn;
    if (request === 'lucide-react-native') return mockIcons;
    if (request === 'react-native-svg') return mockSvg;
    if (request === 'expo-router') {
      return {
        useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }),
        useLocalSearchParams: () => ({}),
      };
    }
    if (request === 'react-native-safe-area-context') {
      return {
        useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
      };
    }
    if (request === '@react-native-async-storage/async-storage') {
      return {
        __esModule: true,
        default: { getItem: async () => null, setItem: async () => {} },
      };
    }
    if (request.endsWith('/services/apiClient') || request === '../../services/apiClient') {
      return {
        ApiError: class MockApiError extends Error {
          constructor(msg, status) {
            super(msg);
            this.status = status;
          }
        },
      };
    }
    if (request.endsWith('/context/LifeOSContext') || request === '../../context/LifeOSContext') {
      return {
        useLifeOS: () => ({
          completeOnboarding: async () => {},
          isAuthenticated: false,
          allowGuestAuth: () => {},
          login: async () => {},
          register: async () => {},
          isLoading: false,
        }),
      };
    }
    return prevRequire.apply(this, arguments);
  };

  try {
    const onboardingTheme = require(path.join(srcDir, 'constants/onboardingTheme.ts'));
    const freshThemeCtx = require(path.join(srcDir, 'context/ThemeContext.tsx'));
    const { ThemeProvider } = freshThemeCtx;

    // 1. Verify onboardingTheme reconciles with designTokens and DM Sans
    assert.strictEqual(onboardingTheme.OnboardingSpacing.gutter, tokens.SPACE.space5);
    assert.strictEqual(onboardingTheme.OnboardingRadius.xl, tokens.RADII.xl);
    assert.strictEqual(onboardingTheme.OnboardingFonts.regular, 'DMSans_400Regular');
    assert.strictEqual(JSON.stringify(onboardingTheme).includes('Inter'), false);
    assert.strictEqual(
      onboardingTheme.ONBOARDING_DARK_COLORS.background,
      tokens.DARK_THEME_COLORS.backgroundPrimary
    );
    assert.strictEqual(
      onboardingTheme.ONBOARDING_LIGHT_COLORS.background,
      tokens.LIGHT_THEME_COLORS.backgroundPrimary
    );
    assert.strictEqual(
      onboardingTheme.createOnboardingPalette('dark').cyanAccent,
      tokens.DARK_THEME_COLORS.accentCyan
    );
    assert.strictEqual(
      onboardingTheme.createOnboardingPalette('light').cyanAccent,
      tokens.LIGHT_THEME_COLORS.accentCyan
    );
    assert.ok(onboardingTheme.OnboardingColors.primaryText);
    assert.ok(onboardingTheme.OnboardingColors.cardBackground);

    const OnboardingMainScreen = require(path.join(srcDir, 'app/(onboarding)/welcome.tsx')).default;
    const { WelcomeScreen } = require(path.join(srcDir, 'components/onboarding/screens/WelcomeScreen.tsx'));
    const { TasksScreen } = require(path.join(srcDir, 'components/onboarding/screens/TasksScreen.tsx'));
    const { CalendarScreen } = require(path.join(srcDir, 'components/onboarding/screens/CalendarScreen.tsx'));
    const { FinancesScreen } = require(path.join(srcDir, 'components/onboarding/screens/FinancesScreen.tsx'));
    const { CopilotScreen } = require(path.join(srcDir, 'components/onboarding/screens/CopilotScreen.tsx'));
    const LoginScreen = require(path.join(srcDir, 'app/(auth)/login.tsx')).default;
    const RegisterScreen = require(path.join(srcDir, 'app/(auth)/register.tsx')).default;

    // 2. Render all 5 onboarding slides + OnboardingMainScreen in Desktop Dark & Mobile Light
    const slidesDarkDesktop = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { preference: 'dark', forcedViewportWidth: 1280, storage: null },
        React.createElement(OnboardingMainScreen),
        React.createElement(WelcomeScreen, { onSignInPress: () => {} }),
        React.createElement(TasksScreen, { onBack: () => {} }),
        React.createElement(CalendarScreen, { onBack: () => {} }),
        React.createElement(FinancesScreen, { onBack: () => {} }),
        React.createElement(CopilotScreen, { onBack: () => {} })
      )
    );
    assert.ok(slidesDarkDesktop.includes(tokens.DARK_THEME_COLORS.backgroundPrimary));
    assert.ok(slidesDarkDesktop.includes(tokens.DARK_THEME_COLORS.accentCyan));
    assert.ok(slidesDarkDesktop.includes(tokens.DARK_THEME_COLORS.surfaceIntelligence));
    assert.ok(slidesDarkDesktop.includes('&quot;maxWidth&quot;:640'));

    const slidesLightMobile = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { preference: 'light', forcedViewportWidth: 390, storage: null },
        React.createElement(OnboardingMainScreen),
        React.createElement(CopilotScreen, { onBack: () => {} })
      )
    );
    assert.ok(slidesLightMobile.includes(tokens.LIGHT_THEME_COLORS.backgroundPrimary));
    assert.ok(slidesLightMobile.includes(tokens.LIGHT_THEME_COLORS.accentCyan));

    // 3. Render Login & Register in Desktop Dark and Mobile Light
    const authDarkDesktop = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { preference: 'dark', forcedViewportWidth: 1280, storage: null },
        React.createElement(LoginScreen),
        React.createElement(RegisterScreen)
      )
    );
    assert.ok(authDarkDesktop.includes('data-testid="login-form-card"'));
    assert.ok(authDarkDesktop.includes('data-testid="register-form-card"'));
    assert.ok(authDarkDesktop.includes(tokens.DARK_THEME_COLORS.surfacePrimary));
    assert.ok(authDarkDesktop.includes(tokens.DARK_THEME_COLORS.accentCyan));
    assert.ok(authDarkDesktop.includes('&quot;maxWidth&quot;:520'));
    assert.strictEqual((authDarkDesktop.match(/data-testid="lifeos-input-group"/g) || []).length, 6);

    const authLightMobile = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { preference: 'light', forcedViewportWidth: 390, storage: null },
        React.createElement(LoginScreen),
        React.createElement(RegisterScreen)
      )
    );
    assert.ok(authLightMobile.includes(tokens.LIGHT_THEME_COLORS.backgroundPrimary));
    assert.ok(authLightMobile.includes(tokens.LIGHT_THEME_COLORS.accentCyan));
    assert.ok(authLightMobile.includes('&quot;maxWidth&quot;:440'));

    // Also preserve legacy ThemeContext helper sanity check
    assert.strictEqual(typeof themeContext.resolveThemeMode, 'function');
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = origTsExt;
    require.extensions['.tsx'] = origTsxExt;
  }
});
