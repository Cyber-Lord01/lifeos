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
    delete nextProps.onPress;
    delete nextProps.onLongPress;
    delete nextProps.onLayout;
    delete nextProps.onChangeText;
    delete nextProps.onRequestClose;
    delete nextProps.hitSlop;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.keyboardShouldPersistTaps;
    delete nextProps.numberOfLines;
    delete nextProps.pointerEvents;
    delete nextProps.placeholderTextColor;
    delete nextProps.transparent;
    delete nextProps.animationType;
    delete nextProps.behavior;
    if (tagName === 'modal' && nextProps.visible === false) {
      return null;
    }
    delete nextProps.visible;
    return React.createElement(tagName, nextProps, props.children);
  };
}

function loadCalendarHarness({
  colorScheme = 'light',
  windowWidth = 390,
  platformOs = 'web',
  lifeosState = {},
} = {}) {
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const defaultEvents = [
    {
      id: 'ev-1',
      title: 'Product Architecture Sync',
      calendarTitle: 'Product Architecture Sync',
      date: todayIso,
      startTime: '10:00 AM',
      endTime: '11:00 AM',
      displayStartTime: '10:00',
      displayEndTime: '11:00 AM',
      durationMinutes: 60,
      category: 'work',
      tagLabel: 'Work',
      location: 'Zoom · Studio',
      hasVideoCall: true,
      videoProvider: 'Zoom',
    },
    {
      id: 'ev-2',
      title: 'Deep Focus Block',
      calendarTitle: 'Deep Focus Block',
      date: todayIso,
      startTime: '02:00 PM',
      endTime: '03:30 PM',
      displayStartTime: '02:00',
      displayEndTime: '03:30 PM',
      durationMinutes: 90,
      category: 'finance',
      tagLabel: 'Finance',
      location: 'Quiet Room',
      focusModeOn: true,
    },
  ];

  const defaultLifeOS = {
    events: defaultEvents,
    addEvent: () => {},
    updateEvent: () => {},
    deleteEvent: () => {},
    ...lifeosState,
  };

  const mockReactNative = {
    Platform: {
      OS: platformOs,
      select: (obj) => obj[platformOs] ?? obj.default,
    },
    StyleSheet: {
      create: (styles) => styles,
      flatten: flattenStyle,
      absoluteFillObject: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    },
    View: createHostComponent('div'),
    Text: createHostComponent('span'),
    TextInput: createHostComponent('input'),
    Pressable: createHostComponent('button'),
    ScrollView: createHostComponent('section'),
    Modal: createHostComponent('modal'),
    KeyboardAvoidingView: createHostComponent('div'),
    useColorScheme: () => colorScheme,
    useWindowDimensions: () => ({ width: windowWidth, height: 844 }),
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => true,
      addEventListener: () => ({ remove: () => {} }),
    },
  };

  const mockExpoStatusBar = {
    StatusBar: ({ style }) =>
      React.createElement('meta', { 'data-testid': 'expo-status-bar', 'data-style': style }),
  };

  const mockSafeArea = {
    useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
  };

  const mockExpoRouter = {
    useRouter: () => ({ push: () => {} }),
  };

  const mockLucide = new Proxy(
    {},
    {
      get: (_, iconName) =>
        function MockIcon({ size, color }) {
          return React.createElement('svg', {
            'data-icon': String(iconName),
            'data-size': size,
            'data-color': color,
          });
        },
    }
  );

  const mockLifeOSContext = {
    useLifeOS: () => defaultLifeOS,
  };

  const originalLoad = Module._load;
  const originalTs = require.extensions['.ts'];
  const originalTsx = require.extensions['.tsx'];

  const compileTs = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
      fileName: filename,
    });
    module._compile(outputText, filename);
  };

  require.extensions['.ts'] = compileTs;
  require.extensions['.tsx'] = compileTs;

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'react-native') return mockReactNative;
    if (request === 'expo-status-bar') return mockExpoStatusBar;
    if (request === 'react-native-safe-area-context') return mockSafeArea;
    if (request === 'expo-router') return mockExpoRouter;
    if (request === 'lucide-react-native') return mockLucide;
    if (request.endsWith('context/LifeOSContext')) return mockLifeOSContext;
    return originalLoad.call(this, request, parent, isMain);
  };

  const repoRoot = path.resolve(__dirname, '..');
  const clearModules = [
    'src/constants/designTokens.ts',
    'src/context/ThemeContext.tsx',
    'src/components/ui/MotionPrimitives.tsx',
    'src/components/common/ScreenContainer.tsx',
    'src/components/common/FloatingCopilotPill.tsx',
    'src/components/calendar/CalendarTopBar.tsx',
    'src/components/calendar/CalendarHeaderControls.tsx',
    'src/components/calendar/CalendarMonthCard.tsx',
    'src/components/calendar/CalendarWeekScheduleView.tsx',
    'src/components/calendar/TimelineEventItem.tsx',
    'src/components/calendar/CalendarEventModal.tsx',
    'src/app/(tabs)/calendar.tsx',
  ];

  for (const rel of clearModules) {
    delete require.cache[path.join(repoRoot, rel)];
  }

  try {
    const { ThemeProvider } = require(path.join(repoRoot, 'src/context/ThemeContext.tsx'));
    const CalendarScreen = require(path.join(repoRoot, 'src/app/(tabs)/calendar.tsx')).default;
    const { CalendarEventModal } = require(path.join(repoRoot, 'src/components/calendar/CalendarEventModal.tsx'));
    return { ThemeProvider, CalendarScreen, CalendarEventModal, todayIso };
  } finally {
    Module._load = originalLoad;
    require.extensions['.ts'] = originalTs;
    require.extensions['.tsx'] = originalTsx;
  }
}

test('Phase 5 Calendar: renders Apple Studio Silver Light default in Day view with 7-day strip and Schedule card', () => {
  const { ThemeProvider, CalendarScreen } = loadCalendarHarness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(CalendarScreen)
    )
  );

  assert.ok(html.includes('#DFE3EA'), 'Expected Apple Studio Silver backdrop #DFE3EA');
  assert.ok(html.includes('#FBFBFD'), 'Expected sculpted card surface #FBFBFD');
  assert.ok(html.includes('data-testid="calendar-top-bar"'), 'Expected CalendarTopBar pill');
  assert.ok(html.includes('data-testid="calendar-view-segmented"'), 'Expected Day/Week/Month sliding switcher');
  assert.ok(html.includes('data-testid="calendar-month-card"'), 'Expected sculpted date picker card');
  assert.ok(html.includes('data-testid="calendar-day-schedule-card"'), 'Expected sculpted Day Schedule card');
  assert.ok(html.includes('Product Architecture Sync'), 'Expected scheduled event title');
  assert.ok(!html.includes('Free Time &amp; Lunch Block'), 'Hardcoded Lunch filler should be removed');
  assert.ok(!html.includes('data-testid="calendar-desktop-split"'), 'Desktop split should not render on mobile');
});

test('Phase 5 Calendar: renders Matte Graphite Dark parity and 2-column desktop split', () => {
  const { ThemeProvider, CalendarScreen } = loadCalendarHarness({
    colorScheme: 'dark',
    windowWidth: 1280,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'dark' },
      React.createElement(CalendarScreen)
    )
  );

  assert.ok(html.includes('#0E0F12'), 'Expected Matte Studio Graphite backdrop #0E0F12');
  assert.ok(html.includes('#15171B'), 'Expected dark sculpted card surface #15171B');
  assert.ok(html.includes('data-testid="calendar-desktop-split"'), 'Expected 2-column split on desktop');
});

test('Phase 5 Calendar: CalendarEventModal preserves lifeos-input-group and renders Apple sheet', () => {
  const { ThemeProvider, CalendarEventModal, todayIso } = loadCalendarHarness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const modalHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(CalendarEventModal, {
        visible: true,
        editingEvent: null,
        selectedDate: todayIso,
        existingEventsOnDate: [],
        onClose: () => {},
        onSaveNew: () => {},
        onSaveEdit: () => {},
        onDelete: () => {},
      })
    )
  );

  assert.ok(modalHtml.includes('data-testid="calendar-event-modal-sheet"'), 'Expected Apple modal sheet');
  assert.ok(modalHtml.includes('data-testid="calendar-event-category"'), 'Expected sliding category selector');
  assert.ok(modalHtml.includes('data-testid="lifeos-input-group"'), 'Expected lifeos-input-group wrapper');
  assert.ok(modalHtml.includes('Schedule event'), 'Expected Schedule event CTA');
});

test('Phase 5 Calendar: zero Inter font references in Calendar screen and components', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const files = [
    'src/app/(tabs)/calendar.tsx',
    'src/components/calendar/CalendarTopBar.tsx',
    'src/components/calendar/CalendarHeaderControls.tsx',
    'src/components/calendar/CalendarMonthCard.tsx',
    'src/components/calendar/CalendarWeekScheduleView.tsx',
    'src/components/calendar/TimelineEventItem.tsx',
    'src/components/calendar/CalendarEventModal.tsx',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.ok(
      !/\bInter_(400|500|600|700)|['"]Inter['"]|@expo-google-fonts\/inter/i.test(content),
      `Unexpected Inter font reference in ${rel}`
    );
  }
});
