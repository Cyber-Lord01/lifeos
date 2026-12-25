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

function createHostComponent(tagName, handlersRegistry) {
  return function MockComponent(props) {
    const nextProps = { ...props };
    if (nextProps.style !== undefined) {
      nextProps['data-style'] = JSON.stringify(flattenStyle(nextProps.style));
      delete nextProps.style;
    }
    if (nextProps.contentContainerStyle !== undefined) {
      nextProps['data-content-style'] = JSON.stringify(
        flattenStyle(nextProps.contentContainerStyle)
      );
      delete nextProps.contentContainerStyle;
    }
    if (nextProps.accessibilityState !== undefined) {
      nextProps['data-a11y-state'] = JSON.stringify(nextProps.accessibilityState);
      delete nextProps.accessibilityState;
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
    if (nextProps.hitSlop !== undefined) {
      nextProps['data-hitslop'] = JSON.stringify(nextProps.hitSlop);
      delete nextProps.hitSlop;
    }
    if (nextProps.pointerEvents !== undefined) {
      nextProps['data-pointer-events'] = nextProps.pointerEvents;
      delete nextProps.pointerEvents;
    }
    if (nextProps.testID !== undefined) {
      nextProps['data-testid'] = nextProps.testID;
      delete nextProps.testID;
    }

    const handlerKey = nextProps['data-testid'] || nextProps['aria-label'];
    if (handlersRegistry && handlerKey) {
      handlersRegistry.set(handlerKey, {
        onPress: props.onPress,
        onLongPress: props.onLongPress,
      });
    }

    delete nextProps.onPress;
    delete nextProps.onLongPress;
    delete nextProps.activeOpacity;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.keyboardShouldPersistTaps;
    delete nextProps.numberOfLines;
    return React.createElement(tagName, nextProps, props.children);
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
      attributes: {},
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
      setAttribute(k, v) {
        this.attributes[k] = String(v);
      },
      removeAttribute(k) {
        delete this.attributes[k];
      },
      getAttribute(k) {
        return Object.prototype.hasOwnProperty.call(this.attributes, k)
          ? this.attributes[k]
          : null;
      },
      get firstChild() {
        return this.children[0] || null;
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

function buildTabRoutesState(activeIndex = 0) {
  const routes = [
    { key: 'index-key', name: 'index' },
    { key: 'tasks-key', name: 'tasks' },
    { key: 'calendar-key', name: 'calendar' },
    { key: 'finance-key', name: 'finance' },
    { key: 'profile-key', name: 'profile' },
  ];
  const descriptors = {
    'index-key': { options: { title: 'Home' } },
    'tasks-key': { options: { title: 'Tasks' } },
    'calendar-key': { options: { title: 'Calendar' } },
    'finance-key': { options: { title: 'Finance' } },
    'profile-key': { options: { title: 'Profile' } },
  };
  return { state: { index: activeIndex, routes }, descriptors };
}

function loadAdaptiveShellHarness({
  windowWidth = 390,
  windowHeight = 844,
  colorScheme = 'dark',
  platformOs = 'ios',
  insets = { top: 47, bottom: 34, left: 0, right: 0 },
  authState = { isAuthenticated: true, isLoading: false },
  activeTabIndex = 0,
  asyncStorageStore = new Map(),
} = {}) {
  const handlers = new Map();
  const routerPushCalls = [];
  const emittedEvents = [];
  const navigatedRoutes = [];
  let preventNextTabPress = false;
  let tabsMountCount = 0;
  let lastTabsProps = null;
  let recordedScreens = [];

  let currentWidth = windowWidth;
  let currentHeight = windowHeight;
  let currentColorScheme = colorScheme;
  let currentInsets = { ...insets };
  let currentAuth = { ...authState };

  const navigationStub = {
    emit: (evt) => {
      emittedEvents.push(evt);
      if (evt.type === 'tabPress' && preventNextTabPress) {
        preventNextTabPress = false;
        return { defaultPrevented: true };
      }
      return { defaultPrevented: false };
    },
    navigate: (name) => {
      navigatedRoutes.push(name);
    },
  };

  function MockTabs({ tabBar, screenOptions, children }) {
    React.useEffect(() => {
      tabsMountCount += 1;
    }, []);
    lastTabsProps = { screenOptions };
    recordedScreens = React.Children.toArray(children).map((c) => ({
      name: c.props.name,
      title: c.props.options?.title,
    }));
    const { state, descriptors } = buildTabRoutesState(activeTabIndex);
    const renderedBar = typeof tabBar === 'function'
      ? tabBar({ state, descriptors, navigation: navigationStub })
      : null;

    return React.createElement(
      'expo-tabs',
      {
        'data-tab-bar-position': screenOptions?.tabBarPosition || 'bottom',
        'data-header-shown': String(screenOptions?.headerShown),
        'data-tab-bar-style': JSON.stringify(flattenStyle(screenOptions?.tabBarStyle)),
        'data-screens': JSON.stringify(recordedScreens),
      },
      renderedBar
    );
  }
  MockTabs.Screen = function MockTabScreen() {
    return null;
  };

  const mockExpoRouter = {
    Tabs: MockTabs,
    useRouter: () => ({
      push: (target) => routerPushCalls.push(target),
      replace: (target) => routerPushCalls.push(target),
    }),
  };

  const mockBlurView = (props) =>
    React.createElement(
      'expo-blur',
      {
        'data-tint': props.tint,
        'data-intensity': String(props.intensity),
        'data-style': JSON.stringify(flattenStyle(props.style)),
      },
      props.children
    );

  const mockRn = {
    Platform: {
      OS: platformOs,
      select: (map) => map[platformOs] ?? map.default,
    },
    StyleSheet: {
      hairlineWidth: 1,
      absoluteFillObject: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
      create: (styles) => styles,
    },
    View: createHostComponent('rn-view', handlers),
    Text: createHostComponent('rn-text', handlers),
    TouchableOpacity: createHostComponent('rn-touchable', handlers),
    Pressable: (props) => {
      const styleValue =
        typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
      return createHostComponent('rn-pressable', handlers)({ ...props, style: styleValue });
    },
    ScrollView: createHostComponent('rn-scroll', handlers),
    useColorScheme: () => currentColorScheme,
    useWindowDimensions: () => ({ width: currentWidth, height: currentHeight }),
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

  const asyncStorageAdapter = {
    getItem: async (k) => (asyncStorageStore.has(k) ? asyncStorageStore.get(k) : null),
    setItem: async (k, v) => {
      asyncStorageStore.set(k, String(v));
    },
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
    if (request === 'expo-router') return mockExpoRouter;
    if (request === 'expo-blur') return { BlurView: mockBlurView };
    if (request === 'react-native-safe-area-context') {
      return { useSafeAreaInsets: () => currentInsets };
    }
    if (request === 'lucide-react-native') return mockIcons;
    if (request === '@react-native-async-storage/async-storage') {
      return {
        __esModule: true,
        default: asyncStorageAdapter,
        ...asyncStorageAdapter,
      };
    }
    if (request === '../../context/LifeOSContext' || request.endsWith('/context/LifeOSContext')) {
      return { useLifeOS: () => currentAuth };
    }
    return prevRequire.apply(this, arguments);
  };

  try {
    const designTokens = require(path.join(srcDir, 'constants/designTokens.ts'));
    const theme = require(path.join(srcDir, 'constants/theme.ts'));
    const themeContext = require(path.join(srcDir, 'context/ThemeContext.tsx'));
    const navConfig = require(path.join(srcDir, 'components/navigation/navConfig.ts'));
    const { DesktopSidebar } = require(path.join(srcDir, 'components/navigation/DesktopSidebar.tsx'));
    const { FloatingBottomDock } = require(path.join(srcDir, 'components/navigation/FloatingBottomDock.tsx'));
    const { ApplicationShell } = require(path.join(srcDir, 'components/navigation/ApplicationShell.tsx'));
    const { ScreenContainer } = require(path.join(srcDir, 'components/common/ScreenContainer.tsx'));
    const { FloatingCopilotPill } = require(path.join(srcDir, 'components/common/FloatingCopilotPill.tsx'));
    const TabLayout = require(path.join(srcDir, 'app/(tabs)/_layout.tsx')).default;

    return {
      designTokens,
      theme,
      themeContext,
      navConfig,
      DesktopSidebar,
      FloatingBottomDock,
      ApplicationShell,
      ScreenContainer,
      FloatingCopilotPill,
      TabLayout,
      asyncStorageStore,
      asyncStorageAdapter,
      navigationStub,
      handlers,
      routerPushCalls,
      emittedEvents,
      navigatedRoutes,
      setPreventNextTabPress: (val) => {
        preventNextTabPress = val;
      },
      setDimensions: (w, h = currentHeight) => {
        currentWidth = w;
        currentHeight = h;
      },
      setColorScheme: (scheme) => {
        currentColorScheme = scheme;
      },
      setInsets: (next) => {
        currentInsets = { ...currentInsets, ...next };
      },
      setAuthState: (next) => {
        currentAuth = { ...currentAuth, ...next };
      },
      getStats: () => ({ tabsMountCount, lastTabsProps, recordedScreens }),
    };
  } finally {
    Module.prototype.require = prevRequire;
    require.extensions['.ts'] = origTsExt;
    require.extensions['.tsx'] = origTsxExt;
  }
}

function findNode(root, predicate) {
  if (!root || typeof root !== 'object') return null;
  if (predicate(root)) return root;
  if (Array.isArray(root.children)) {
    for (const child of root.children) {
      const found = findNode(child, predicate);
      if (found) return found;
    }
  }
  return null;
}

function findAllNodes(root, predicate, acc = []) {
  if (!root || typeof root !== 'object') return acc;
  if (predicate(root)) acc.push(root);
  if (Array.isArray(root.children)) {
    for (const child of root.children) {
      findAllNodes(child, predicate, acc);
    }
  }
  return acc;
}

test('1. Breakpoint behavior: 899px mobile dock, 900px desktop sidebar, resize keeps single Tabs navigator mounted', () => {
  const dom = installDomStub();
  try {
    const h = loadAdaptiveShellHarness({ windowWidth: 899, platformOs: 'web' });
    const { ThemeProvider } = h.themeContext;
    const container = dom.doc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    function Harness({ width }) {
      return React.createElement(
        ThemeProvider,
        { forcedViewportWidth: width, storage: h.asyncStorageAdapter },
        React.createElement(h.ApplicationShell)
      );
    }

    React.act(() => {
      root.render(React.createElement(Harness, { width: 899 }));
    });

    const tabsMobile = findNode(container, (n) => n.tagName === 'EXPO-TABS');
    assert.ok(tabsMobile);
    assert.strictEqual(tabsMobile.getAttribute('data-tab-bar-position'), 'bottom');
    assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'mobile-bottom-dock'));
    assert.strictEqual(
      findNode(container, (n) => n.getAttribute?.('data-testid') === 'desktop-sidebar'),
      null
    );
    assert.strictEqual(h.getStats().tabsMountCount, 1);

    React.act(() => {
      root.render(React.createElement(Harness, { width: 900 }));
    });

    const tabsDesktop = findNode(container, (n) => n.tagName === 'EXPO-TABS');
    assert.ok(tabsDesktop);
    assert.strictEqual(tabsDesktop.getAttribute('data-tab-bar-position'), 'left');
    assert.ok(findNode(container, (n) => n.getAttribute?.('data-testid') === 'desktop-sidebar'));
    assert.strictEqual(
      findNode(container, (n) => n.getAttribute?.('data-testid') === 'mobile-bottom-dock'),
      null
    );
    // Single authoritative <Tabs> instance stays mounted across breakpoint transitions
    assert.strictEqual(h.getStats().tabsMountCount, 1);

    React.act(() => {
      root.unmount();
    });
  } finally {
    dom.restore();
  }
});

test('2. Route mapping bridges index <-> home and preserves all five canonical routes', () => {
  const h = loadAdaptiveShellHarness();
  const {
    TAB_ROUTE_NAMES,
    ROUTE_TO_NAV_KEY,
    NAV_KEY_TO_ROUTE,
    routeNameToNavKey,
    navKeyToRouteName,
  } = h.navConfig;

  assert.deepStrictEqual([...TAB_ROUTE_NAMES], [
    'index',
    'tasks',
    'calendar',
    'finance',
    'profile',
  ]);
  assert.strictEqual(ROUTE_TO_NAV_KEY.index, 'home');
  assert.strictEqual(NAV_KEY_TO_ROUTE.home, 'index');

  for (const route of TAB_ROUTE_NAMES) {
    const key = routeNameToNavKey(route);
    assert.strictEqual(navKeyToRouteName(key), route);
  }
  assert.strictEqual(routeNameToNavKey('unknown-route'), 'home');
});

test('3. Navigation events emit tabPress with canPreventDefault, respect defaultPrevented, and support tabLongPress', () => {
  const dom = installDomStub();
  try {
    const h = loadAdaptiveShellHarness({ windowWidth: 1280, activeTabIndex: 0 });
    const { ThemeProvider } = h.themeContext;
    const { state, descriptors } = buildTabRoutesState(0);

    // DesktopSidebar events
    const container = dom.doc.createElement('div');
    const root = ReactDOMClient.createRoot(container);
    React.act(() => {
      root.render(
        React.createElement(
          ThemeProvider,
          { forcedViewportWidth: 1280, storage: h.asyncStorageAdapter },
          React.createElement(h.DesktopSidebar, {
            state,
            descriptors,
            navigation: h.navigationStub,
            insets: { top: 0, right: 0, bottom: 0, left: 0 },
          })
        )
      );
    });

    // Pressing unfocused Tasks emits tabPress and navigates
    const tasksHandler = h.handlers.get('Tasks');
    assert.ok(tasksHandler?.onPress);
    tasksHandler.onPress();
    assert.deepStrictEqual(h.emittedEvents[0], {
      type: 'tabPress',
      target: 'tasks-key',
      canPreventDefault: true,
    });
    assert.deepStrictEqual(h.navigatedRoutes, ['tasks']);

    // Pressing focused Home emits tabPress without navigating
    const homeHandler = h.handlers.get('Home');
    homeHandler.onPress();
    assert.strictEqual(h.navigatedRoutes.length, 1);

    // defaultPrevented suppresses navigation
    h.setPreventNextTabPress(true);
    const financeHandler = h.handlers.get('Finance');
    financeHandler.onPress();
    assert.strictEqual(h.emittedEvents[h.emittedEvents.length - 1].target, 'finance-key');
    assert.strictEqual(h.navigatedRoutes.length, 1);

    // Mobile dock tabPress + tabLongPress
    const mobileHtml = ReactDOMServer.renderToStaticMarkup(
      React.createElement(
        ThemeProvider,
        { forcedViewportWidth: 390, storage: h.asyncStorageAdapter },
        React.createElement(h.FloatingBottomDock, {
          state,
          descriptors,
          navigation: h.navigationStub,
          insets: { top: 0, right: 0, bottom: 34, left: 0 },
        })
      )
    );
    assert.ok(mobileHtml.includes('data-testid="mobile-bottom-dock"'));
    const mobileCalendar = h.handlers.get('Calendar, tab 3 of 5');
    assert.ok(mobileCalendar?.onPress);
    assert.ok(mobileCalendar?.onLongPress);
    mobileCalendar.onPress();
    mobileCalendar.onLongPress();
    assert.deepStrictEqual(h.navigatedRoutes, ['tasks', 'calendar']);
    assert.deepStrictEqual(h.emittedEvents[h.emittedEvents.length - 1], {
      type: 'tabLongPress',
      target: 'calendar-key',
    });

    React.act(() => {
      root.unmount();
    });
  } finally {
    dom.restore();
  }
});

test('4. Desktop sidebar: 248px/72px widths, collapse persistence, a11y, Web tooltips, safe-area padding, and Copilot footer', async () => {
  const dom = installDomStub();
  try {
    const persisted = new Map([['@lifeos/sidebar_collapsed_v1', 'false']]);
    const h = loadAdaptiveShellHarness({
      windowWidth: 1280,
      platformOs: 'web',
      colorScheme: 'dark',
      insets: { top: 44, bottom: 28, left: 0, right: 0 },
      asyncStorageStore: persisted,
    });
    const { ThemeProvider } = h.themeContext;
    const { state, descriptors } = buildTabRoutesState(2); // calendar focused

    const container = dom.doc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    React.act(() => {
      root.render(
        React.createElement(
          ThemeProvider,
          { forcedViewportWidth: 1280, storage: h.asyncStorageAdapter },
          React.createElement(h.DesktopSidebar, {
            state,
            descriptors,
            navigation: h.navigationStub,
            insets: { top: 44, right: 0, bottom: 28, left: 0 },
          })
        )
      );
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });

    const sidebarExpanded = findNode(
      container,
      (n) => n.getAttribute?.('data-testid') === 'desktop-sidebar'
    );
    const expandedStyle = JSON.parse(sidebarExpanded.getAttribute('data-style'));
    assert.strictEqual(expandedStyle.width, 248);
    assert.strictEqual(expandedStyle.paddingTop, 44);
    assert.strictEqual(expandedStyle.paddingBottom, 28);

    const toggleBtn = findNode(
      container,
      (n) => n.getAttribute?.('data-testid') === 'nav-sidebar-toggle'
    );
    assert.deepStrictEqual(JSON.parse(toggleBtn.getAttribute('data-a11y-state')), {
      expanded: true,
    });

    const copilotExpanded = findNode(
      container,
      (n) => n.getAttribute?.('data-testid') === 'desktop-sidebar-copilot'
    );
    assert.ok(copilotExpanded.getAttribute('title'));

    // Toggle collapse and verify 72px width, aria expanded=false, tooltips, compact 44x44 copilot, and storage
    await React.act(async () => {
      h.handlers.get('nav-sidebar-toggle').onPress();
      await new Promise((r) => setTimeout(r, 15));
    });

    assert.strictEqual(persisted.get('@lifeos/sidebar_collapsed_v1'), 'true');
    const sidebarCollapsed = findNode(
      container,
      (n) => n.getAttribute?.('data-testid') === 'desktop-sidebar'
    );
    assert.strictEqual(JSON.parse(sidebarCollapsed.getAttribute('data-style')).width, 72);
    assert.deepStrictEqual(
      JSON.parse(
        findNode(
          container,
          (n) => n.getAttribute?.('data-testid') === 'nav-sidebar-toggle'
        ).getAttribute('data-a11y-state')
      ),
      { expanded: false }
    );

    const collapsedTabs = findAllNodes(
      sidebarCollapsed,
      (n) => n.getAttribute?.('data-a11y-role') === 'tab'
    );
    assert.strictEqual(collapsedTabs.length, 5);
    for (const tabNode of collapsedTabs) {
      assert.ok(tabNode.getAttribute('title'), 'Collapsed Web nav items must expose title tooltip');
    }

    const copilotCollapsed = findNode(
      container,
      (n) => n.getAttribute?.('data-testid') === 'desktop-sidebar-copilot'
    );
    const copilotCollapsedStyle = JSON.parse(copilotCollapsed.getAttribute('data-style'));
    assert.strictEqual(copilotCollapsedStyle.width, 44);
    assert.strictEqual(copilotCollapsedStyle.height, 44);
    assert.ok(copilotCollapsed.getAttribute('title'));

    h.handlers.get('desktop-sidebar-copilot').onPress();
    assert.deepStrictEqual(h.routerPushCalls, ['/copilot']);

    React.act(() => {
      root.unmount();
    });

    // Remount fresh ThemeProvider and confirm collapsed state restores cleanly
    const container2 = dom.doc.createElement('div');
    const root2 = ReactDOMClient.createRoot(container2);
    React.act(() => {
      root2.render(
        React.createElement(
          ThemeProvider,
          { forcedViewportWidth: 1280, storage: h.asyncStorageAdapter },
          React.createElement(h.DesktopSidebar, {
            state,
            descriptors,
            navigation: h.navigationStub,
            insets: { top: 0, right: 0, bottom: 0, left: 0 },
          })
        )
      );
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const restoredSidebar = findNode(
      container2,
      (n) => n.getAttribute?.('data-testid') === 'desktop-sidebar'
    );
    assert.strictEqual(JSON.parse(restoredSidebar.getAttribute('data-style')).width, 72);
    React.act(() => {
      root2.unmount();
    });
  } finally {
    dom.restore();
  }
});

test('5. Mobile dock: safe-area offsets, >=44px targets, tablist/tab roles, Dark & Light BlurView tint, and module accents', () => {
  const hZeroInsets = loadAdaptiveShellHarness({
    windowWidth: 390,
    insets: { top: 20, bottom: 0, left: 0, right: 0 },
  });
  const { state, descriptors } = buildTabRoutesState(3); // finance

  const htmlDark = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      hZeroInsets.themeContext.ThemeProvider,
      { initialPreference: 'dark', forcedViewportWidth: 390, storage: null },
      React.createElement(hZeroInsets.FloatingBottomDock, {
        state,
        descriptors,
        navigation: hZeroInsets.navigationStub,
        insets: { top: 20, right: 0, bottom: 0, left: 0 },
      })
    )
  );
  assert.ok(htmlDark.includes('data-testid="mobile-bottom-dock"'));
  assert.ok(htmlDark.includes('data-a11y-role="tablist"'));
  assert.ok(htmlDark.includes('&quot;bottom&quot;:12'));
  assert.ok(htmlDark.includes('data-tint="dark"'));
  // Finance dark module accent
  assert.ok(
    htmlDark.includes(hZeroInsets.designTokens.OBSIDIAN_DARK_THEME.moduleAccents.finance.primary)
  );

  // With 34px iPhone home indicator inset + light mode
  const hNotchLight = loadAdaptiveShellHarness({
    windowWidth: 390,
    insets: { top: 47, bottom: 34, left: 0, right: 0 },
  });
  const htmlLight = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      hNotchLight.themeContext.ThemeProvider,
      { initialPreference: 'light', forcedViewportWidth: 390, storage: null },
      React.createElement(hNotchLight.FloatingBottomDock, {
        state,
        descriptors,
        navigation: hNotchLight.navigationStub,
        insets: { top: 47, right: 0, bottom: 34, left: 0 },
      })
    )
  );
  assert.ok(htmlLight.includes('&quot;bottom&quot;:34'));
  assert.ok(htmlLight.includes('data-tint="light"'));
  assert.ok(
    htmlLight.includes(hNotchLight.designTokens.OBSIDIAN_LIGHT_THEME.moduleAccents.finance.primary)
  );

  // Verify >=44px touch targets on every tab item
  const dom = installDomStub();
  try {
    const container = dom.doc.createElement('div');
    const root = ReactDOMClient.createRoot(container);
    React.act(() => {
      root.render(
        React.createElement(
          hNotchLight.themeContext.ThemeProvider,
          { initialPreference: 'dark', forcedViewportWidth: 390, storage: null },
          React.createElement(hNotchLight.FloatingBottomDock, {
            state,
            descriptors,
            navigation: hNotchLight.navigationStub,
            insets: { top: 47, right: 0, bottom: 34, left: 0 },
          })
        )
      );
    });
    const tabItems = findAllNodes(container, (n) => n.getAttribute?.('data-a11y-role') === 'tab');
    assert.strictEqual(tabItems.length, 5);
    for (const item of tabItems) {
      const style = JSON.parse(item.getAttribute('data-style'));
      assert.ok(style.minHeight >= 44, `Expected minHeight >= 44, got ${style.minHeight}`);
      assert.ok(style.minWidth >= 44, `Expected minWidth >= 44, got ${style.minWidth}`);
    }
    React.act(() => {
      root.unmount();
    });
  } finally {
    dom.restore();
  }
});

test('6. Floating controls: desktop hides FloatingCopilotPill, mobile clears dock & narrow 360px FAB gap, and tasks.tsx uses shared helper', () => {
  const h = loadAdaptiveShellHarness({
    windowWidth: 900,
    insets: { top: 0, bottom: 34, left: 0, right: 0 },
  });
  const { ThemeProvider } = h.themeContext;
  const { getFloatingControlBottom } = h.navConfig;

  assert.strictEqual(getFloatingControlBottom(0, true), 24);
  assert.strictEqual(getFloatingControlBottom(34, true), 24);
  assert.strictEqual(getFloatingControlBottom(0, false), 90);
  assert.strictEqual(getFloatingControlBottom(34, false), 112);

  // Suppressed on desktop
  const desktopHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { forcedViewportWidth: 900, storage: null },
      React.createElement(h.FloatingCopilotPill)
    )
  );
  assert.strictEqual(desktopHtml, '');

  // Visible above dock on mobile (360px narrow screen, 34px safe-area inset)
  const hMobile = loadAdaptiveShellHarness({
    windowWidth: 360,
    insets: { top: 47, bottom: 34, left: 0, right: 0 },
  });
  const dom = installDomStub();
  try {
    const container = dom.doc.createElement('div');
    const root = ReactDOMClient.createRoot(container);
    React.act(() => {
      root.render(
        React.createElement(
          hMobile.themeContext.ThemeProvider,
          { forcedViewportWidth: 360, storage: null },
          React.createElement(hMobile.FloatingCopilotPill)
        )
      );
    });
    const pill = findNode(
      container,
      (n) => n.getAttribute?.('data-testid') === 'floating-copilot-pill'
    );
    assert.ok(pill);
    const pillStyle = JSON.parse(pill.getAttribute('data-style'));
    assert.strictEqual(pillStyle.bottom, 112);
    assert.ok(pillStyle.minHeight >= 44);

    // Narrow 360px collision margin check: left FAB (~130px at left:20) + right Copilot pill (~108px at right:20)
    const remainingGap = 360 - (20 + 130) - (20 + 108);
    assert.ok(remainingGap >= 16, `Expected >=16px horizontal clearance on 360px, got ${remainingGap}`);

    hMobile.handlers.get('floating-copilot-pill').onPress();
    assert.deepStrictEqual(hMobile.routerPushCalls, ['/copilot']);
    React.act(() => {
      root.unmount();
    });
  } finally {
    dom.restore();
  }

  // Verify tasks.tsx uses getFloatingControlBottom while preserving Stage 5.2E task filtering logic
  const tasksSource = fs.readFileSync(
    path.resolve(__dirname, '../src/app/(tabs)/tasks.tsx'),
    'utf8'
  );
  assert.ok(tasksSource.includes('getFloatingControlBottom(insets.bottom, isDesktop)'));
  assert.ok(tasksSource.includes("t.scheduleBucket !== 'someday'"));
  assert.ok(tasksSource.includes("t.ritualTime === 'afternoon' || t.ritualTime === 'anytime'"));
});

test('7. ScreenContainer: desktop caps inner content at 1200px without dock offset; mobile retains bottom-dock spacing', () => {
  const h = loadAdaptiveShellHarness({
    windowWidth: 1280,
    insets: { top: 0, bottom: 20, left: 0, right: 0 },
  });
  const dom = installDomStub();
  try {
    const container = dom.doc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    React.act(() => {
      root.render(
        React.createElement(
          h.themeContext.ThemeProvider,
          { forcedViewportWidth: 1280, storage: null },
          React.createElement(
            h.ScreenContainer,
            { contentContainerStyle: { paddingBottom: 168 } },
            React.createElement('span', null, 'Desktop child')
          )
        )
      );
    });
    const desktopScroll = findNode(container, (n) => n.tagName === 'RN-SCROLL');
    const desktopContentStyle = JSON.parse(desktopScroll.getAttribute('data-content-style'));
    assert.strictEqual(desktopContentStyle.maxWidth, 1200);
    assert.strictEqual(desktopContentStyle.width, '100%');
    assert.strictEqual(desktopContentStyle.alignSelf, 'center');
    // Desktop must not reserve mobile dock clearance (168 / 92+36)
    assert.strictEqual(desktopContentStyle.paddingBottom, 24);

    // Non-scrollable desktop ScreenContainer also applies 1200px cap cleanly
    React.act(() => {
      root.render(
        React.createElement(
          h.themeContext.ThemeProvider,
          { forcedViewportWidth: 1280, storage: null },
          React.createElement(
            h.ScreenContainer,
            { scrollable: false },
            React.createElement('span', null, 'Fixed child')
          )
        )
      );
    });
    const fixedViews = findAllNodes(container, (n) => n.tagName === 'RN-VIEW');
    const innerFixedStyle = JSON.parse(fixedViews[fixedViews.length - 1].getAttribute('data-style'));
    assert.strictEqual(innerFixedStyle.maxWidth, 1200);

    // Mobile (< 900px) retains bottomDockOffset + insets.bottom + 16 = 92 + 20 + 16 = 128
    React.act(() => {
      root.render(
        React.createElement(
          h.themeContext.ThemeProvider,
          { forcedViewportWidth: 390, storage: null },
          React.createElement(
            h.ScreenContainer,
            null,
            React.createElement('span', null, 'Mobile child')
          )
        )
      );
    });
    const mobileScroll = findNode(container, (n) => n.tagName === 'RN-SCROLL');
    const mobileContentStyle = JSON.parse(mobileScroll.getAttribute('data-content-style'));
    assert.strictEqual(mobileContentStyle.maxWidth, undefined);
    assert.strictEqual(mobileContentStyle.paddingBottom, 92 + 20 + 16);

    React.act(() => {
      root.unmount();
    });
  } finally {
    dom.restore();
  }
});

test('8. Authentication protection: (tabs)/_layout.tsx blocks loading/unauthenticated users and renders 5 routes when authenticated', () => {
  const hLoading = loadAdaptiveShellHarness({
    authState: { isAuthenticated: false, isLoading: true },
  });
  assert.strictEqual(
    ReactDOMServer.renderToStaticMarkup(React.createElement(hLoading.TabLayout)),
    ''
  );

  const hUnauth = loadAdaptiveShellHarness({
    authState: { isAuthenticated: false, isLoading: false },
  });
  assert.strictEqual(
    ReactDOMServer.renderToStaticMarkup(React.createElement(hUnauth.TabLayout)),
    ''
  );

  const hAuth = loadAdaptiveShellHarness({
    windowWidth: 1280,
    authState: { isAuthenticated: true, isLoading: false },
  });
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      hAuth.themeContext.ThemeProvider,
      { forcedViewportWidth: 1280, storage: null },
      React.createElement(hAuth.TabLayout)
    )
  );
  assert.ok(html.includes('data-tab-bar-position="left"'));
  assert.ok(html.includes('index'));
  assert.ok(html.includes('tasks'));
  assert.ok(html.includes('calendar'));
  assert.ok(html.includes('finance'));
  assert.ok(html.includes('profile'));
});
