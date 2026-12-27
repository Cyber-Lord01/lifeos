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
    delete nextProps.onLongPress;
    delete nextProps.onLayout;
    delete nextProps.onChangeText;
    delete nextProps.onRequestClose;
    delete nextProps.hitSlop;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.keyboardShouldPersistTaps;
    delete nextProps.numberOfLines;
    delete nextProps.pointerEvents;
    delete nextProps.returnKeyType;
    delete nextProps.placeholderTextColor;
    delete nextProps.autoFocus;
    delete nextProps.transparent;
    delete nextProps.animationType;
    if (tagName === 'modal' && nextProps.visible === false) {
      return null;
    }
    delete nextProps.visible;
    return React.createElement(tagName, nextProps, props.children);
  };
}

function loadTasksHarness({
  colorScheme = 'light',
  windowWidth = 390,
  platformOs = 'web',
  lifeosState = {},
} = {}) {
  const defaultTasks = [
    {
      id: 't-morning-1',
      title: 'Morning Walk & Hydration',
      domain: 'health',
      projectTag: 'Wellness',
      priority: 'low',
      ritualTime: 'morning',
      scheduleBucket: 'today',
      timeSlot: '7:30 AM',
      completed: true,
      showOnTodayView: true,
      completedAt: '7:45 AM',
    },
    {
      id: 't-afternoon-1',
      title: 'Finalize Q4 Product Roadmap',
      domain: 'work',
      projectTag: 'Strategy',
      priority: 'high',
      ritualTime: 'afternoon',
      scheduleBucket: 'today',
      timeSlot: '2:00 PM',
      completed: false,
      checklist: [
        { id: 's-1', title: 'Review milestones', completed: true },
        { id: 's-2', title: 'Share with leads', completed: false },
      ],
      checklistCompleted: 1,
      checklistTotal: 2,
    },
    {
      id: 't-evening-1',
      title: 'Evening Shutdown Review',
      domain: 'personal',
      projectTag: 'Life Admin',
      priority: 'low',
      ritualTime: 'evening',
      scheduleBucket: 'today',
      timeSlot: '7:30 PM',
      completed: false,
      isRoutine: true,
    },
    {
      id: 't-upcoming-1',
      title: 'Prepare Board Deck',
      domain: 'work',
      projectTag: 'Strategy',
      priority: 'medium',
      ritualTime: 'afternoon',
      scheduleBucket: 'upcoming',
      timeSlot: 'Tomorrow',
      completed: false,
    },
  ];

  const defaultLifeOS = {
    tasks: defaultTasks,
    completedTasksCount: 1,
    totalTasksCount: 3,
    momentumPercentage: 33,
    remainingTodayCount: 2,
    upcomingTasksCount: 1,
    completedHistoryCount: 1,
    toggleTask: () => {},
    addTask: () => {},
    updateTask: () => {},
    deleteTask: () => {},
    toggleSubtask: () => {},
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
    'src/components/tasks/TasksTopBar.tsx',
    'src/components/tasks/TasksSearchBar.tsx',
    'src/components/tasks/DailyMomentumCard.tsx',
    'src/components/tasks/TasksFilterTabs.tsx',
    'src/components/tasks/TaskItemCard.tsx',
    'src/components/tasks/TaskEditorModal.tsx',
    'src/app/(tabs)/tasks.tsx',
  ];

  for (const rel of clearModules) {
    delete require.cache[path.join(repoRoot, rel)];
  }

  try {
    const { ThemeProvider } = require(path.join(repoRoot, 'src/context/ThemeContext.tsx'));
    const TasksScreen = require(path.join(repoRoot, 'src/app/(tabs)/tasks.tsx')).default;
    const { TasksSearchBar } = require(path.join(repoRoot, 'src/components/tasks/TasksSearchBar.tsx'));
    const { TaskEditorModal } = require(path.join(repoRoot, 'src/components/tasks/TaskEditorModal.tsx'));

    return { ThemeProvider, TasksScreen, TasksSearchBar, TaskEditorModal };
  } finally {
    Module._load = originalLoad;
    require.extensions['.ts'] = originalTs;
    require.extensions['.tsx'] = originalTsx;
  }
}

test('Phase 4C Tasks: renders Apple Studio Silver Light default with ritual cards and mobile FAB', () => {
  const { ThemeProvider, TasksScreen } = loadTasksHarness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(TasksScreen)
    )
  );

  // Light Apple Studio Silver canvas + sculpted white cards
  assert.ok(html.includes('#DFE3EA'), 'Expected Apple Studio Silver backdrop #DFE3EA');
  assert.ok(html.includes('#FBFBFD'), 'Expected sculpted card surface #FBFBFD');
  assert.ok(html.includes('data-testid="tasks-top-bar"'), 'Expected TasksTopBar pill');
  assert.ok(html.includes('data-testid="tasks-search-toggle"'), 'Expected expandable search toggle');
  assert.ok(html.includes('data-testid="tasks-momentum-strip"'), 'Expected slim 5-segment momentum strip');
  assert.ok(html.includes('data-testid="tasks-filter-segmented"'), 'Expected sliding segmented filter tabs');
  assert.ok(html.includes('data-testid="tasks-section-morning"'), 'Expected Morning ritual card');
  assert.ok(html.includes('data-testid="tasks-section-afternoon"'), 'Expected Afternoon ritual card');
  assert.ok(html.includes('data-testid="tasks-section-evening"'), 'Expected Evening ritual card');
  assert.ok(html.includes('data-testid="tasks-add-fab"'), 'Expected compact mobile circular + FAB');
  assert.ok(!html.includes('data-testid="tasks-desktop-add-btn"'), 'Desktop add pill should not render on mobile');
  assert.ok(html.includes('Finalize Q4 Product Roadmap'), 'Expected afternoon task title');
  assert.ok(html.includes('1/2 steps'), 'Expected quiet subtask count in meta line');
});

test('Phase 4C Tasks: renders Matte Graphite Dark parity and desktop New task pill', () => {
  const { ThemeProvider, TasksScreen } = loadTasksHarness({
    colorScheme: 'dark',
    windowWidth: 1280,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'dark' },
      React.createElement(TasksScreen)
    )
  );

  assert.ok(html.includes('#0E0F12'), 'Expected Matte Studio Graphite backdrop #0E0F12');
  assert.ok(html.includes('#15171B'), 'Expected dark sculpted card surface #15171B');
  assert.ok(html.includes('data-testid="tasks-desktop-add-btn"'), 'Expected desktop New task pill button');
  assert.ok(!html.includes('data-testid="tasks-add-fab"'), 'Mobile FAB should be hidden on desktop');
});

test('Phase 4C Tasks: TasksSearchBar preserves lifeos-input-group and TaskEditorModal renders Apple sheet', () => {
  const { ThemeProvider, TasksSearchBar, TaskEditorModal } = loadTasksHarness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const searchHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(TasksSearchBar, {
        searchQuery: '',
        onSearchChange: () => {},
        showAdvancedFilters: true,
        onToggleAdvancedFilters: () => {},
        selectedDomain: 'all',
        onSelectDomain: () => {},
        selectedPriority: 'all',
        onSelectPriority: () => {},
      })
    )
  );

  assert.ok(searchHtml.includes('data-testid="lifeos-input-group"'), 'Expected lifeos-input-group testID');
  assert.ok(searchHtml.includes('Any priority'), 'Expected priority filter chips when expanded');

  const modalHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(TaskEditorModal, {
        visible: true,
        editingTask: null,
        onClose: () => {},
        onSaveNew: () => {},
        onUpdateExisting: () => {},
        onDeleteTask: () => {},
        onToggleSubtask: () => {},
      })
    )
  );

  assert.ok(modalHtml.includes('data-testid="task-editor-sheet"'), 'Expected sculpted Apple editor sheet');
  assert.ok(modalHtml.includes('data-testid="task-editor-priority"'), 'Expected sliding priority selector');
  assert.ok(modalHtml.includes('data-testid="task-editor-ritual"'), 'Expected sliding ritual selector');
  assert.ok(modalHtml.includes('Add task'), 'Expected Add task pill CTA');
});

test('Phase 4C Tasks: zero Inter font references in Tasks screen and components', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const files = [
    'src/app/(tabs)/tasks.tsx',
    'src/components/tasks/TasksTopBar.tsx',
    'src/components/tasks/TasksSearchBar.tsx',
    'src/components/tasks/DailyMomentumCard.tsx',
    'src/components/tasks/TasksFilterTabs.tsx',
    'src/components/tasks/TaskItemCard.tsx',
    'src/components/tasks/TaskEditorModal.tsx',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.ok(
      !/\bInter_(400|500|600|700)|['"]Inter['"]|@expo-google-fonts\/inter/i.test(content),
      `Unexpected Inter font reference in ${rel}`
    );
  }
});
