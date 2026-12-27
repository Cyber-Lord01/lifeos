const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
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
      const styleValue =
        typeof nextProps.style === 'function'
          ? nextProps.style({ pressed: false })
          : nextProps.style;
      nextProps['data-style'] = JSON.stringify(flattenStyle(styleValue));
      delete nextProps.style;
    }
    if (nextProps.contentContainerStyle !== undefined) {
      nextProps['data-content-style'] = JSON.stringify(
        flattenStyle(nextProps.contentContainerStyle)
      );
      delete nextProps.contentContainerStyle;
    }
    if (nextProps.testID !== undefined) {
      nextProps['data-testid'] = nextProps.testID;
      delete nextProps.testID;
    }
    if (nextProps.accessibilityLabel !== undefined) {
      nextProps['aria-label'] = nextProps.accessibilityLabel;
      delete nextProps.accessibilityLabel;
    }
    if (nextProps.accessibilityRole !== undefined) {
      nextProps['data-a11y-role'] = nextProps.accessibilityRole;
      delete nextProps.accessibilityRole;
    }
    if (nextProps.accessibilityState !== undefined) {
      nextProps['data-a11y-state'] = JSON.stringify(nextProps.accessibilityState);
      delete nextProps.accessibilityState;
    }
    if (nextProps.accessibilityValue !== undefined) {
      nextProps['data-a11y-value'] = JSON.stringify(nextProps.accessibilityValue);
      delete nextProps.accessibilityValue;
    }
    delete nextProps.onPress;
    delete nextProps.onHoverIn;
    delete nextProps.onHoverOut;
    delete nextProps.onRequestClose;
    delete nextProps.hitSlop;
    delete nextProps.activeOpacity;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.keyboardShouldPersistTaps;
    delete nextProps.numberOfLines;
    delete nextProps.pointerEvents;
    delete nextProps.accessibilityViewIsModal;
    return React.createElement(tagName, nextProps, props.children);
  };
}

function loadPhase4Harness({
  colorScheme = 'dark',
  windowWidth = 390,
  platformOs = 'web',
  lifeosState = {},
} = {}) {
  const pushedRoutes = [];
  const defaultLifeOS = {
    user: {
      name: 'Alex Morgan',
      avatarUrl: '',
      companionInsightFrequency: 'Balanced',
    },
    unreadNotificationsCount: 2,
    markNotificationsRead: () => {},
    tasks: [
      {
        id: 't-1',
        title: 'Finalize Q4 Product Roadmap',
        domain: 'work',
        priority: 'high',
        completed: false,
        timeSlot: '11:30 AM',
      },
      {
        id: 't-2',
        title: 'Review Quarterly Budget',
        domain: 'finance',
        priority: 'medium',
        completed: true,
        completedAt: '9:15 AM',
      },
    ],
    priorityTasks: [
      {
        id: 't-1',
        title: 'Finalize Q4 Product Roadmap',
        domain: 'work',
        priority: 'high',
        completed: false,
        timeSlot: '11:30 AM',
      },
      {
        id: 't-2',
        title: 'Review Quarterly Budget',
        domain: 'finance',
        priority: 'medium',
        completed: true,
        completedAt: '9:15 AM',
      },
    ],
    toggleTask: () => {},
    completedTasksCount: 3,
    totalTasksCount: 5,
    momentumPercentage: 60,
    meetingsCount: 2,
    todaySpent: 42.5,
    dueTomorrowCount: 1,
    hasInsightDismissed: false,
    isInsightRescheduled: false,
    dismissInsight: () => {},
    rescheduleConflictingMeeting: () => {},
    events: [
      {
        id: 'e-1',
        title: 'Product Sync',
        date: '2026-12-25',
        monthShort: 'DEC',
        dayNumber: '25',
        startTime: '11:00 AM',
        endTime: '11:45 AM',
        location: 'Google Meet',
        hasVideoCall: true,
        category: 'work',
      },
      {
        id: 'e-2',
        title: 'Deep Work Block',
        date: '2026-12-25',
        startTime: '3:00 PM',
        endTime: '5:00 PM',
        description: 'Do Not Disturb activated automatically',
        category: 'focus',
      },
    ],
    currentSpending: 1450,
    budgetLimit: 2500,
    bills: [
      {
        id: 'b-1',
        merchant: 'Con Edison Electric',
        amount: 124.5,
        dueDate: 'Due Tomorrow',
        isDueTomorrow: true,
        isPaid: false,
      },
    ],
    payBill: () => {},
    ...lifeosState,
  };

  const mockRn = {
    Platform: {
      OS: platformOs,
      select: (map) => map[platformOs] ?? map.default,
    },
    StyleSheet: {
      hairlineWidth: 1,
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      create: (styles) => styles,
    },
    View: createHostComponent('rn-view'),
    Text: createHostComponent('rn-text'),
    Image: createHostComponent('rn-image'),
    ScrollView: createHostComponent('rn-scroll'),
    TouchableOpacity: createHostComponent('rn-touchable'),
    Pressable: createHostComponent('rn-pressable'),
    ActivityIndicator: createHostComponent('rn-spinner'),
    Modal: (props) =>
      props.visible
        ? React.createElement('rn-modal', { 'data-testid': props.testID }, props.children)
        : null,
    useColorScheme: () => colorScheme,
    useWindowDimensions: () => ({ width: windowWidth, height: 900 }),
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

  const srcDir = path.resolve(__dirname, '../src');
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
    if (key.startsWith(srcDir)) {
      delete require.cache[key];
    }
  }

  Module.prototype.require = function patchedRequire(request) {
    if (request === 'react-native') return mockRn;
    if (request === 'lucide-react-native') return mockIcons;
    if (request === 'react-native-svg') return mockSvg;
    if (request === 'expo-linear-gradient') return mockLinearGradient;
    if (request === 'expo-status-bar') {
      return {
        StatusBar: (props) => React.createElement('expo-status-bar', { 'data-style': props.style }),
      };
    }
    if (request === 'expo-router') {
      return {
        useRouter: () => ({ push: (r) => pushedRoutes.push(r) }),
      };
    }
    if (request === 'react-native-safe-area-context') {
      return {
        useSafeAreaInsets: () => ({ top: 0, bottom: 20, left: 0, right: 0 }),
      };
    }
    if (request === '@react-native-async-storage/async-storage') {
      return {
        __esModule: true,
        default: { getItem: async () => null, setItem: async () => {} },
      };
    }
    if (request.endsWith('/context/LifeOSContext') || request === '../../context/LifeOSContext') {
      return {
        useLifeOS: () => defaultLifeOS,
      };
    }
    return prevRequire.apply(this, arguments);
  };

  try {
    const tokens = require(path.join(srcDir, 'constants/designTokens.ts'));
    const themeContext = require(path.join(srcDir, 'context/ThemeContext.tsx'));
    const ui = require(path.join(srcDir, 'components/ui/index.ts'));
    const ScreenContainerMod = require(path.join(srcDir, 'components/common/ScreenContainer.tsx'));
    const HomeDashboardMod = require(path.join(srcDir, 'app/(tabs)/index.tsx'));
    return {
      tokens,
      themeContext,
      ui,
      ScreenContainer: ScreenContainerMod.ScreenContainer,
      HomeDashboardScreen: HomeDashboardMod.default,
      pushedRoutes,
    };
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = origTsExt;
    require.extensions['.tsx'] = origTsxExt;
  }
}

test('Phase 4A: Apple Studio Minimal tokens, matte Card/Button, and spring MotionPrimitives render cleanly', () => {
  const h = loadPhase4Harness({ colorScheme: 'light', windowWidth: 1280, platformOs: 'web' });
  const darkTheme = h.tokens.OBSIDIAN_DARK_THEME;
  const lightTheme = h.tokens.OBSIDIAN_LIGHT_THEME;

  // Apple Studio Silver (Light) & Matte Studio Graphite (Dark) parity
  assert.strictEqual(lightTheme.colors.backgroundPrimary, '#DFE3EA');
  assert.strictEqual(lightTheme.colors.surfacePrimary, '#FBFBFD');
  assert.strictEqual(lightTheme.colors.accentCyan, '#111214');
  assert.strictEqual(lightTheme.colors.accentBlue, '#2563EB');
  assert.strictEqual(darkTheme.colors.backgroundPrimary, '#0E0F12');
  assert.strictEqual(darkTheme.colors.surfacePrimary, '#15171B');
  assert.strictEqual(darkTheme.visuals.heroGradient.length, 3);
  assert.strictEqual(lightTheme.visuals.heroGradient.length, 3);

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      h.themeContext.ThemeProvider,
      { initialPreference: 'light', forcedViewportWidth: 1280, storage: null },
      React.createElement(
        h.ui.SpringEntrance,
        { testID: 'spring-wrap' },
        React.createElement(
          h.ui.Card,
          {
            testID: 'matte-card',
            layer: 'standard',
            onPress: () => {},
          },
          React.createElement(h.ui.Button, { label: 'Launch', variant: 'primary', onPress: () => {} }),
          React.createElement(h.ui.OdometerCounter, { testID: 'odo', value: '3' }),
          React.createElement(h.ui.SegmentedProgressBar, {
            testID: 'seg-bar',
            completed: 2,
            total: 5,
          }),
          React.createElement(h.ui.SlidingSegmentedControl, {
            testID: 'seg-ctrl',
            options: [
              { key: 'a', label: 'Up next' },
              { key: 'b', label: 'Spending' },
            ],
            value: 'a',
            onChange: () => {},
          })
        )
      )
    )
  );

  assert.ok(html.includes('data-testid="matte-card"'));
  assert.ok(html.includes('data-testid="odo"'));
  assert.ok(html.includes('data-testid="seg-bar"'));
  assert.ok(html.includes('data-testid="seg-ctrl"'));
  assert.ok(html.includes('cursor&quot;:&quot;pointer'), 'Expected desktop Web pointer cursor on interactive Card/Button');
});

test('Phase 4B: Home Dashboard renders Apple Studio Light & Matte Graphite Dark parity, single notification bell, hero odometer, and responsive layout', () => {
  // 1. Desktop Dark (1280px)
  const hDesktop = loadPhase4Harness({ colorScheme: 'dark', windowWidth: 1280, platformOs: 'web' });
  const desktopHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      hDesktop.themeContext.ThemeProvider,
      { initialPreference: 'dark', forcedViewportWidth: 1280, storage: null },
      React.createElement(hDesktop.HomeDashboardScreen)
    )
  );

  // Matte Studio Graphite canvas (#0E0F12) and light StatusBar
  assert.ok(desktopHtml.includes('#0E0F12'), 'Expected Matte Studio Graphite dark canvas background');
  assert.ok(
    desktopHtml.includes('<expo-status-bar data-style="light">'),
    'Expected light StatusBar style on dark canvas'
  );

  // Desktop 2-column Bento grid (and not mobile stack)
  assert.ok(desktopHtml.includes('data-testid="dashboard-desktop-bento-grid"'));
  assert.ok(desktopHtml.includes('data-testid="dashboard-bento-col-primary"'));
  assert.ok(desktopHtml.includes('data-testid="dashboard-bento-col-secondary"'));
  assert.strictEqual(desktopHtml.includes('data-testid="dashboard-mobile-stack"'), false);

  // Hero Today card + rolling odometer + 5-segment progress bar
  assert.ok(desktopHtml.includes('data-testid="todays-focus-hero-card"'));
  assert.ok(desktopHtml.includes('data-testid="daily-focus-odometer"'));
  assert.ok(desktopHtml.includes('data-testid="daily-focus-segmented-bar"'));

  // Exactly ONE notification Bell icon across the entire Home Dashboard
  const bellMatches = desktopHtml.match(/data-icon="Bell"/g) || [];
  assert.strictEqual(bellMatches.length, 1, `Expected 1 Bell icon on Home Dashboard, found ${bellMatches.length}`);

  // All key sections rendered
  assert.ok(desktopHtml.includes('data-testid="dashboard-ai-insight-card"'));
  assert.ok(desktopHtml.includes('data-testid="dashboard-priority-tasks-section"'));
  assert.ok(desktopHtml.includes('data-testid="dashboard-module-switcher-card"'));
  assert.ok(desktopHtml.includes('data-testid="dashboard-up-next-section"'));
  assert.ok(desktopHtml.includes('data-testid="dashboard-financial-overview-card"'));
  assert.ok(desktopHtml.includes('Con Edison Electric'));

  // 2. Mobile Light (390px — Apple Studio Silver default)
  const hMobile = loadPhase4Harness({ colorScheme: 'light', windowWidth: 390, platformOs: 'ios' });
  const mobileHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      hMobile.themeContext.ThemeProvider,
      { initialPreference: 'light', forcedViewportWidth: 390, storage: null },
      React.createElement(hMobile.HomeDashboardScreen)
    )
  );

  assert.ok(mobileHtml.includes('#DFE3EA'), 'Expected Apple Studio Silver light canvas background');
  assert.ok(
    mobileHtml.includes('<expo-status-bar data-style="dark">'),
    'Expected dark StatusBar style on light canvas'
  );
  assert.ok(mobileHtml.includes('data-testid="dashboard-mobile-stack"'));
  assert.strictEqual(mobileHtml.includes('data-testid="dashboard-desktop-bento-grid"'), false);
  assert.ok(mobileHtml.includes('data-testid="floating-copilot-pill"'));
  assert.strictEqual(desktopHtml.includes('data-testid="floating-copilot-pill"'), false);
});

test('Phase 4B: ScreenContainer preserves legacy default for unmigrated tabs while supporting opt-in themed canvas', () => {
  const h = loadPhase4Harness({ colorScheme: 'dark', windowWidth: 1280 });
  const legacyHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      h.themeContext.ThemeProvider,
      { initialPreference: 'dark', forcedViewportWidth: 1280, storage: null },
      React.createElement(h.ScreenContainer, null, React.createElement('span', null, 'Legacy'))
    )
  );
  const themedHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      h.themeContext.ThemeProvider,
      { initialPreference: 'dark', forcedViewportWidth: 1280, storage: null },
      React.createElement(
        h.ScreenContainer,
        { themed: true },
        React.createElement('span', null, 'Themed')
      )
    )
  );

  assert.strictEqual(legacyHtml.includes('#0E0F12'), false, 'Unmigrated tabs should keep legacy background');
  assert.ok(themedHtml.includes('#0E0F12'), 'Themed ScreenContainer should adopt Matte Graphite background');
});

test('Phase 4B: AiInsightCard respects companionInsightFrequency=Paused and zero Inter references exist in migrated files', () => {
  const hPaused = loadPhase4Harness({
    colorScheme: 'dark',
    windowWidth: 1280,
    lifeosState: {
      user: { name: 'Alex Morgan', avatarUrl: '', companionInsightFrequency: 'Paused' },
    },
  });
  const pausedHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      hPaused.themeContext.ThemeProvider,
      { initialPreference: 'dark', forcedViewportWidth: 1280, storage: null },
      React.createElement(hPaused.HomeDashboardScreen)
    )
  );
  assert.strictEqual(
    pausedHtml.includes('data-testid="dashboard-ai-insight-card"'),
    false,
    'Paused insights must remain suppressed'
  );

  // Verify zero Inter font references in all Phase 4 modified/created files
  const filesToCheck = [
    'src/constants/designTokens.ts',
    'src/components/ui/AmbientHalo.tsx',
    'src/components/ui/Card.tsx',
    'src/components/ui/Button.tsx',
    'src/components/ui/ProgressIndicator.tsx',
    'src/components/common/CalmProgressRing.tsx',
    'src/components/common/CheckboxButton.tsx',
    'src/components/common/ScreenContainer.tsx',
    'src/app/(tabs)/index.tsx',
    'src/components/dashboard/DashboardTopBar.tsx',
    'src/components/dashboard/GreetingHeader.tsx',
    'src/components/dashboard/TodaysFocusCard.tsx',
    'src/components/dashboard/AiInsightCard.tsx',
    'src/components/dashboard/PriorityTasksSection.tsx',
    'src/components/dashboard/UpNextSection.tsx',
    'src/components/dashboard/FinancialOverviewCard.tsx',
  ];

  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
    assert.strictEqual(
      /\bInter_(400|500|600|700)|['"]Inter['"]|@expo-google-fonts\/inter/i.test(content),
      false,
      `Unexpected Inter font reference in ${rel}`
    );
  }
});
