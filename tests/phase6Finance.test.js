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
    delete nextProps.onLayout;
    delete nextProps.onChangeText;
    delete nextProps.onRequestClose;
    delete nextProps.hitSlop;
    delete nextProps.showsVerticalScrollIndicator;
    delete nextProps.keyboardShouldPersistTaps;
    delete nextProps.numberOfLines;
    delete nextProps.pointerEvents;
    delete nextProps.placeholderTextColor;
    delete nextProps.keyboardType;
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

function loadFinanceHarness({
  colorScheme = 'light',
  windowWidth = 390,
  platformOs = 'web',
  lifeosState = {},
} = {}) {
  const defaultLifeOS = {
    bills: [
      {
        id: 'b-1',
        merchant: 'ConEdison Electric',
        amount: 142.5,
        dueDate: 'Due Oct 28',
        category: 'utilities',
        isAutoPay: true,
        paymentMethodLabel: 'Direct Debit',
        isPaid: false,
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        title: 'Whole Foods Market',
        merchant: 'Whole Foods Market',
        amount: 124.8,
        transactionType: 'debit',
        category: 'Groceries',
        date: 'Today, 10:15 AM',
        monthKey: '2024-10',
        weekBucket: 4,
      },
      {
        id: 'tx-2',
        title: 'Payroll Deposit',
        merchant: 'Payroll Deposit',
        amount: 4200,
        transactionType: 'credit',
        category: 'Direct Deposit',
        date: 'Oct 15',
        monthKey: '2024-10',
        weekBucket: 2,
      },
    ],
    subscriptions: [
      {
        id: 'sub-1',
        name: 'Apple One Premier',
        monthlyCost: 37.95,
        priceLabel: '$37.95/mo',
        cycleInterval: 'monthly',
        iconType: 'cloud',
        isActive: true,
      },
    ],
    budgetLimit: 3500,
    addTransaction: () => {},
    updateTransaction: () => {},
    deleteTransaction: () => {},
    addBill: () => {},
    updateBill: () => {},
    deleteBill: () => {},
    payBill: () => {},
    addSubscription: () => {},
    updateSubscription: () => {},
    deleteSubscription: () => {},
    toggleSubscriptionStatus: () => {},
    setBudgetLimit: () => {},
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
    'src/components/finance/FinanceTopBar.tsx',
    'src/components/finance/FinanceCategoryTabs.tsx',
    'src/components/finance/SpendingOverviewCard.tsx',
    'src/components/finance/WeeklyDistributionCard.tsx',
    'src/components/finance/UpcomingBillsSection.tsx',
    'src/components/finance/RecentTransactionsSection.tsx',
    'src/components/finance/SubscriptionsRibbonSection.tsx',
    'src/components/finance/FinanceActionModals.tsx',
    'src/app/(tabs)/finance.tsx',
  ];

  for (const rel of clearModules) {
    delete require.cache[path.join(repoRoot, rel)];
  }

  try {
    const { ThemeProvider } = require(path.join(repoRoot, 'src/context/ThemeContext.tsx'));
    const FinanceScreen = require(path.join(repoRoot, 'src/app/(tabs)/finance.tsx')).default;
    const { TransactionEditorModal } = require(path.join(repoRoot, 'src/components/finance/FinanceActionModals.tsx'));
    return { ThemeProvider, FinanceScreen, TransactionEditorModal };
  } finally {
    Module._load = originalLoad;
    require.extensions['.ts'] = originalTs;
    require.extensions['.tsx'] = originalTsx;
  }
}

test('Phase 6 Finance: renders Apple Studio Silver Light default with 4 sliding tabs, Hero Odometer, Weekly Pace, Bills & Activity', () => {
  const { ThemeProvider, FinanceScreen } = loadFinanceHarness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(FinanceScreen)
    )
  );

  assert.ok(html.includes('#DFE3EA'), 'Expected Apple Studio Silver backdrop #DFE3EA');
  assert.ok(html.includes('#FBFBFD'), 'Expected sculpted card surface #FBFBFD');
  assert.ok(html.includes('data-testid="finance-top-bar"'), 'Expected FinanceTopBar pill');
  assert.ok(html.includes('data-testid="finance-category-segmented"'), 'Expected 4-tab sliding control');
  assert.ok(html.includes('data-testid="finance-hero-card"'), 'Expected Hero Spend & Budget card');
  assert.ok(html.includes('data-testid="finance-hero-odometer"'), 'Expected OdometerCounter spend metric');
  assert.ok(html.includes('data-testid="finance-weekly-pace-card"'), 'Expected Weekly Pace chart card');
  assert.ok(html.includes('data-testid="finance-bills-card"'), 'Expected Upcoming Bills card');
  assert.ok(html.includes('data-testid="finance-activity-card"'), 'Expected Recent Activity card');
  assert.ok(html.includes('ConEdison Electric'), 'Expected bill merchant');
  assert.ok(html.includes('Whole Foods Market'), 'Expected transaction title');
  assert.ok(!html.includes('data-testid="finance-desktop-split"'), 'Desktop split should not render on mobile');
});

test('Phase 6 Finance: renders Matte Graphite Dark parity and 2-column desktop split', () => {
  const { ThemeProvider, FinanceScreen } = loadFinanceHarness({
    colorScheme: 'dark',
    windowWidth: 1280,
  });

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'dark' },
      React.createElement(FinanceScreen)
    )
  );

  assert.ok(html.includes('#0E0F12'), 'Expected Matte Studio Graphite backdrop #0E0F12');
  assert.ok(html.includes('#15171B'), 'Expected dark sculpted card surface #15171B');
  assert.ok(html.includes('data-testid="finance-desktop-split"'), 'Expected 2-column desktop split');
});

test('Phase 6 Finance: TransactionEditorModal renders sculpted Apple modal sheet', () => {
  const { ThemeProvider, TransactionEditorModal } = loadFinanceHarness({
    colorScheme: 'light',
    windowWidth: 390,
  });

  const modalHtml = ReactDOMServer.renderToStaticMarkup(
    React.createElement(
      ThemeProvider,
      { initialPreference: 'light' },
      React.createElement(TransactionEditorModal, {
        visible: true,
        editingTx: null,
        selectedMonthKey: '2024-10',
        onClose: () => {},
        onSaveNew: () => {},
        onSaveEdit: () => {},
        onDelete: () => {},
      })
    )
  );

  assert.ok(modalHtml.includes('data-testid="finance-tx-modal-sheet"'), 'Expected Apple modal sheet');
  assert.ok(modalHtml.includes('Add transaction'), 'Expected Add transaction CTA');
});

test('Phase 6 Finance: zero Inter font references in Finance screen and components', () => {
  const repoRoot = path.resolve(__dirname, '..');
  const files = [
    'src/app/(tabs)/finance.tsx',
    'src/components/finance/FinanceTopBar.tsx',
    'src/components/finance/FinanceCategoryTabs.tsx',
    'src/components/finance/SpendingOverviewCard.tsx',
    'src/components/finance/WeeklyDistributionCard.tsx',
    'src/components/finance/UpcomingBillsSection.tsx',
    'src/components/finance/RecentTransactionsSection.tsx',
    'src/components/finance/SubscriptionsRibbonSection.tsx',
    'src/components/finance/FinanceActionModals.tsx',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.ok(
      !/\bInter_(400|500|600|700)|['"]Inter['"]|@expo-google-fonts\/inter/i.test(content),
      `Unexpected Inter font reference in ${rel}`
    );
  }
});
