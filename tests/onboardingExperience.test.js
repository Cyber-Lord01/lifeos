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
  return function MockHost(props) {
    const nextProps = { ...props };
    if (nextProps.style !== undefined) {
      nextProps['data-style'] = JSON.stringify(flattenStyle(nextProps.style));
      delete nextProps.style;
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
    delete nextProps.accessibilityValue;
    delete nextProps.accessibilityState;
    delete nextProps.onPress;
    delete nextProps.onLayout;
    delete nextProps.hitSlop;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.contentContainerStyle;
    delete nextProps.keyboardShouldPersistTaps;
    delete nextProps.pointerEvents;
    delete nextProps.numberOfLines;
    return React.createElement(tagName, nextProps, props.children);
  };
}

function loadOnboardingModules({
  platformOs = 'android',
  colorScheme = 'light',
  windowWidth = 390,
  prefersReducedMotion = false,
  stepParam = '1',
  isAuthenticated = false,
} = {}) {
  const srcDir = path.resolve(__dirname, '../src');
  const prevRequire = Module.prototype.require;
  const origTs = require.extensions['.ts'];
  const origTsx = require.extensions['.tsx'];

  const compileHook = (mod, filename) => {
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
    return mod._compile(transpiled.outputText, filename);
  };

  require.extensions['.ts'] = compileHook;
  require.extensions['.tsx'] = compileHook;

  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(srcDir)) {
      delete require.cache[key];
    }
  }

  const routerCalls = [];
  let completedOnboarding = 0;

  const mockRn = {
    Platform: {
      OS: platformOs,
      select: (map) => map[platformOs] ?? map.default,
    },
    StyleSheet: {
      hairlineWidth: 1,
      absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      create: (s) => s,
    },
    View: createHostComponent('rn-view'),
    Text: createHostComponent('rn-text'),
    Pressable: (props) => {
      const styleValue =
        typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
      return createHostComponent('rn-pressable')({ ...props, style: styleValue });
    },
    ScrollView: createHostComponent('rn-scroll'),
    Animated: {
      View: createHostComponent('rn-animated-view'),
      Text: createHostComponent('rn-animated-text'),
      Value: function MockAnimatedValue(v) {
        this._value = v;
        this.setValue = (next) => {
          this._value = next;
        };
        this.interpolate = () => 0;
      },
      timing: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      spring: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      parallel: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      sequence: () => ({ start: (cb) => cb && cb(), stop: () => {} }),
      loop: () => ({ start: () => {}, stop: () => {} }),
    },
    Easing: {
      cubic: (t) => t,
      out: (fn) => fn,
    },
    PanResponder: {
      create: () => ({ panHandlers: {} }),
    },
    useColorScheme: () => colorScheme,
    useWindowDimensions: () => ({ width: windowWidth, height: 844 }),
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => prefersReducedMotion,
      addEventListener: () => ({ remove: () => {} }),
    },
  };
  mockRn.Animated.Value.prototype.interpolate = () => 0;

  const mockIcons = new Proxy(
    {},
    {
      get: (_target, prop) => (props) =>
        React.createElement('rn-icon', { 'data-icon': String(prop), 'data-color': props.color }),
    }
  );

  const mockSvg = {
    __esModule: true,
    default: createHostComponent('rn-svg'),
    Svg: createHostComponent('rn-svg'),
    Circle: createHostComponent('rn-svg-circle'),
    Defs: createHostComponent('rn-svg-defs'),
    RadialGradient: createHostComponent('rn-svg-radial-gradient'),
    Stop: createHostComponent('rn-svg-stop'),
  };

  const mockLinearGradient = {
    __esModule: true,
    LinearGradient: (props) =>
      React.createElement('rn-linear-gradient', { 'data-colors': JSON.stringify(props.colors) }, props.children),
  };

  Module.prototype.require = function patchedRequire(request) {
    if (request === 'react-native') return mockRn;
    if (request === 'lucide-react-native') return mockIcons;
    if (request === 'react-native-svg') return mockSvg;
    if (request === 'expo-linear-gradient') return mockLinearGradient;
    if (request === 'expo-blur') {
      throw new Error('Native expo-blur unavailable in Node test environment');
    }
    if (request === 'expo-router') {
      return {
        useRouter: () => ({
          replace: (to) => routerCalls.push({ method: 'replace', to }),
          push: (to) => routerCalls.push({ method: 'push', to }),
        }),
        useLocalSearchParams: () => ({ step: stepParam }),
      };
    }
    if (request === 'react-native-safe-area-context') {
      return { useSafeAreaInsets: () => ({ top: 16, bottom: 16, left: 0, right: 0 }) };
    }
    if (request.endsWith('LifeOSContext')) {
      return {
        useLifeOS: () => ({
          completeOnboarding: async () => {
            completedOnboarding += 1;
          },
          isAuthenticated,
          allowGuestAuth: () => {},
        }),
      };
    }
    if (request === '@react-native-async-storage/async-storage') {
      return {
        __esModule: true,
        default: { getItem: async () => null, setItem: async () => {} },
      };
    }
    return prevRequire.apply(this, arguments);
  };

  try {
    const { ThemeProvider } = require(path.join(srcDir, 'context/ThemeContext.tsx'));
    const OnboardingMainScreen = require(path.join(srcDir, 'app/(onboarding)/welcome.tsx')).default;
    const { WelcomeScreen } = require(path.join(srcDir, 'components/onboarding/screens/WelcomeScreen.tsx'));
    const { TasksScreen } = require(path.join(srcDir, 'components/onboarding/screens/TasksScreen.tsx'));
    const { CalendarScreen } = require(path.join(srcDir, 'components/onboarding/screens/CalendarScreen.tsx'));
    const { FinancesScreen } = require(path.join(srcDir, 'components/onboarding/screens/FinancesScreen.tsx'));
    const { CopilotScreen } = require(path.join(srcDir, 'components/onboarding/screens/CopilotScreen.tsx'));

    return {
      ThemeProvider,
      OnboardingMainScreen,
      WelcomeScreen,
      TasksScreen,
      CalendarScreen,
      FinancesScreen,
      CopilotScreen,
      routerCalls,
      getCompletedCount: () => completedOnboarding,
    };
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = origTs;
    require.extensions['.tsx'] = origTsx;
  }
}

test('All 5 glassmorphic onboarding slides render cleanly on Android fallback in Light & Dark themes', () => {
  for (const mode of ['light', 'dark']) {
    const mods = loadOnboardingModules({ platformOs: 'android', colorScheme: mode });
    const html = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        mods.ThemeProvider,
        { preference: mode, forcedViewportWidth: 390, storage: null },
        React.createElement(
          React.Fragment,
          null,
          React.createElement(mods.WelcomeScreen, { onSignInPress: () => {} }),
          React.createElement(mods.TasksScreen, {}),
          React.createElement(mods.CalendarScreen, {}),
          React.createElement(mods.FinancesScreen, {}),
          React.createElement(mods.CopilotScreen, {})
        )
      )
    );

    assert.ok(html.includes('data-testid="onboarding-slide-welcome"'));
    assert.ok(html.includes('data-testid="onboarding-slide-tasks"'));
    assert.ok(html.includes('data-testid="onboarding-slide-calendar"'));
    assert.ok(html.includes('data-testid="onboarding-slide-finances"'));
    assert.ok(html.includes('data-testid="onboarding-slide-copilot"'));
    assert.ok(html.includes('Sample data'), 'Finance preview must explicitly label sample data');
    assert.ok(
      html.includes('Schedule a 90-minute focus session for me this afternoon.'),
      'Copilot onboarding demo must display the focus session prompt'
    );
    assert.ok(html.includes('Isolated demo'), 'Copilot demo must clearly mark itself as isolated');
  }
});

test('OnboardingMainScreen preserves desktop maxWidth: 640, progress indicator, and step 5 Get Started CTA', () => {
  const mods = loadOnboardingModules({
    platformOs: 'web',
    colorScheme: 'light',
    windowWidth: 1280,
    stepParam: '5',
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      mods.ThemeProvider,
      { preference: 'light', forcedViewportWidth: 1280, storage: null },
      React.createElement(mods.OnboardingMainScreen)
    )
  );

  assert.ok(html.includes('data-testid="onboarding-root"'));
  assert.ok(html.includes('data-testid="onboarding-progress-indicator"'));
  assert.ok(html.includes('data-testid="onboarding-primary-cta"'));
  assert.ok(html.includes('data-testid="onboarding-back-btn"'));
  assert.ok(html.includes('Get Started'));
  assert.ok(html.includes('maxWidth&quot;:640'));
});

test('CopilotScreen onboarding demo makes zero backend/service imports and stays strictly isolated', () => {
  const copilotPath = path.resolve(
    __dirname,
    '../src/components/onboarding/screens/CopilotScreen.tsx'
  );
  const src = fs.readFileSync(copilotPath, 'utf8');
  assert.equal(src.includes('assistantService'), false);
  assert.equal(src.includes('useLifeOS'), false);
  assert.equal(src.includes('fetch('), false);
});
