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
    delete nextProps.onLayout;
    delete nextProps.onChangeText;
    delete nextProps.onSubmitEditing;
    delete nextProps.onRequestClose;
    delete nextProps.hitSlop;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.showsHorizontalScrollIndicator;
    delete nextProps.keyboardShouldPersistTaps;
    delete nextProps.numberOfLines;
    delete nextProps.pointerEvents;
    delete nextProps.placeholderTextColor;
    delete nextProps.returnKeyType;
    delete nextProps.horizontal;
    delete nextProps.edges;
    return React.createElement(tagName, nextProps, props.children);
  };
}

function loadPhase7Harness({
  colorScheme = 'light',
  windowWidth = 390,
  platformOs = 'web',
} = {}) {
  const defaultLifeOS = {
    user: {
      name: 'Alex Morgan',
      email: 'alex@lifeos.app',
      tier: 'LifeOS Studio',
      avatarUrl: '',
      rhythmStreakDays: 14,
      onTimeIntentPct: 92,
      activeDomains: ['work', 'health', 'finance'],
      wakeTime: '6:30 AM',
      windDownTime: '10:30 PM',
      morningBriefingEnabled: true,
      morningBriefingTime: '7:30 AM',
      focusModeTriggers: true,
      smartBillWarnings: true,
      hapticsEnabled: true,
      biometricLockEnabled: false,
      companionTone: 'Calm',
      companionInsightFrequency: 'Balanced',
      connectedAccounts: [{ id: 'gcal', name: 'Google Calendar', connected: true }],
    },
    tasks: [],
    events: [],
    bills: [],
    transactions: [],
    unreadNotificationsCount: 1,
    markNotificationsRead: () => {},
    updateUserProfile: () => {},
    toggleConnectedAccount: () => {},
    clearCompanionHistory: () => {},
    resetProfileAndPreferences: () => {},
    exportLifeDataJson: () => '{}',
    isAuthenticated: true,
    signOut: async () => {},
    replayOnboarding: async () => {},
    aiPermissions: {
      tasks: true,
      calendar: true,
      finance: false,
    },
    aiPreferences: {
      timezone: 'UTC',
    },
    isAiSettingsLoading: false,
    isAiPermissionsSaving: false,
    isAiPreferencesSaving: false,
    aiSettingsError: null,
    loadAiPermissions: async () => {},
    loadAiPreferences: async () => {},
    updateAiPermissions: async () => {},
    updateAiPreferences: async () => {},
    clearAiSettingsError: () => {},
    pendingProfileModal: null,
    consumePendingProfileModal: () => null,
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
    Image: createHostComponent('img'),
    Modal: () => null,
    AppState: {
      addEventListener: () => ({ remove: () => {} }),
    },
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
    SafeAreaView: createHostComponent('div'),
    useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
  };

  const mockExpoRouter = {
    useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }),
    useLocalSearchParams: () => ({}),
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

  const mockProfileModals = {
    ProfileActionModals: () => null,
  };

  const mockAssistantService = {
    AI_PERMISSION_FIELDS: ['tasks', 'calendar', 'finance'],
    SUGGESTED_COMPANION_PROMPTS: [
      { id: 'p1', label: 'Plan my day', query: 'Plan my day', iconName: 'timeline' },
      { id: 'p2', label: 'Check bills', query: 'Check bills', iconName: 'card' },
      { id: 'p3', label: 'Focus block', query: 'Focus block', iconName: 'hourglass' },
    ],
    buildCopilotHeroPresentation: ({ firstName }) => ({
      greetingText: `Good morning, ${firstName}`,
      subtitleText: 'Your schedule and priorities are synced.',
      contextPillText: 'Today · UTC',
    }),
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
    if (request.endsWith('profile/ProfileActionModals')) return mockProfileModals;
    if (request.endsWith('services/assistantService')) return mockAssistantService;
    return originalLoad.call(this, request, parent, isMain);
  };

  const repoRoot = path.resolve(__dirname, '..');
  const clearModules = [
    'src/constants/designTokens.ts',
    'src/context/ThemeContext.tsx',
    'src/components/ui/MotionPrimitives.tsx',
    'src/components/common/ScreenContainer.tsx',
    'src/components/common/FloatingCopilotPill.tsx',
    'src/components/profile/ProfileTopBar.tsx',
    'src/components/profile/ProfileIdentityCard.tsx',
    'src/components/profile/ProfileSettingsSections.tsx',
    'src/app/(tabs)/profile.tsx',
    'src/components/copilot/CopilotTopBar.tsx',
    'src/components/copilot/CopilotHeroSection.tsx',
    'src/components/copilot/CopilotInputDock.tsx',
  ];

  for (const rel of clearModules) {
    delete require.cache[path.join(repoRoot, rel)];
  }

  try {
    const { ThemeProvider } = require(path.join(repoRoot, 'src/context/ThemeContext.tsx'));
    const ProfileScreen = require(path.join(repoRoot, 'src/app/(tabs)/profile.tsx')).default;
    const { CopilotTopBar } = require(path.join(repoRoot, 'src/components/copilot/CopilotTopBar.tsx'));
    const { CopilotHeroSection } = require(path.join(repoRoot, 'src/components/copilot/CopilotHeroSection.tsx'));
    const { CopilotInputDock } = require(path.join(repoRoot, 'src/components/copilot/CopilotInputDock.tsx'));
    return { ThemeProvider, ProfileScreen, CopilotTopBar, CopilotHeroSection, CopilotInputDock };
  } finally {
    Module._load = originalLoad;
    require.extensions['.ts'] = originalTs;
    require.extensions['.tsx'] = originalTsx;
  }
}

test('Phase 7 Profile: renders Apple Studio Silver Light default with live Theme Switcher and grouped settings', () => {
  const { ThemeProvider, ProfileScreen } = loadPhase7Harness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(ProfileScreen)
    )
  );

  assert.ok(html.includes('#DFE3EA'), 'Expected Apple Studio Silver backdrop #DFE3EA');
  assert.ok(html.includes('#FBFBFD'), 'Expected sculpted card surface #FBFBFD');
  assert.ok(html.includes('data-testid="profile-top-bar"'), 'Expected ProfileTopBar pill');
  assert.ok(html.includes('data-testid="profile-identity-card"'), 'Expected ProfileIdentityCard');
  assert.ok(html.includes('data-testid="profile-theme-segmented"'), 'Expected live Theme Switcher');
  assert.ok(html.includes('data-testid="profile-row-ai-permissions"'), 'Expected AI Permissions row');
  assert.ok(html.includes('Alex Morgan'), 'Expected user name');
  assert.ok(html.includes('Sign Out'), 'Expected Sign Out row');
});

test('Phase 7 Profile: renders Matte Graphite Dark parity', () => {
  const { ThemeProvider, ProfileScreen } = loadPhase7Harness({
    colorScheme: 'dark',
    windowWidth: 1280,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'dark' },
      React.createElement(ProfileScreen)
    )
  );

  assert.ok(html.includes('#0E0F12'), 'Expected Matte Studio Graphite backdrop #0E0F12');
  assert.ok(html.includes('#15171B'), 'Expected dark sculpted card surface #15171B');
});

test('Phase 7 Copilot: renders Apple Studio TopBar, HeroCard (preserving testIDs), and InputDock (preserving lifeos-input-group)', () => {
  const { ThemeProvider, CopilotTopBar, CopilotHeroSection, CopilotInputDock } = loadPhase7Harness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(
        'div',
        null,
        React.createElement(CopilotTopBar, { onBackPress: () => {} }),
        React.createElement(CopilotHeroSection, {
          firstName: 'Alex',
          timezone: 'UTC',
          now: new Date('2026-10-24T10:00:00Z'),
          onSelectPrompt: () => {},
        }),
        React.createElement(CopilotInputDock, { onSendMessage: () => {} })
      )
    )
  );

  assert.ok(html.includes('data-testid="copilot-top-bar"'), 'Expected CopilotTopBar pill');
  assert.ok(html.includes('data-testid="copilot-hero-card"'), 'Expected copilot-hero-card testID');
  assert.ok(html.includes('data-testid="copilot-context-pill"'), 'Expected copilot-context-pill testID');
  assert.ok(html.includes('data-testid="lifeos-input-group"'), 'Expected lifeos-input-group wrapper');
  assert.ok(html.includes('LifeOS Copilot'), 'Expected LifeOS Copilot title');
});

test('Phase 7: ProfileScreen wires ThemeContext setPreference live', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const profileSource = fs.readFileSync(path.join(repoRoot, 'src/app/(tabs)/profile.tsx'), 'utf8');
  assert.ok(
    profileSource.includes('setPreference(theme)'),
    'Expected ProfileScreen to wire handleSelectTheme to ThemeContext.setPreference()'
  );
});
