const Module = require('module');

const secureStorage = new Map();
const callStats = {
  setItemAsync: 0,
  getItemAsync: 0,
  deleteItemAsync: 0,
};

let shouldFailNextSet = false;
let shouldFailNextGet = false;
let shouldFailNextDelete = false;
let failSpecificKey = null;

let failGetPredicate = null;
let failSetPredicate = null;
let failDeletePredicate = null;

const mockSecureStoreInstance = {
  getItemAsync: async (key, _options) => {
    callStats.getItemAsync++;
    if (failGetPredicate && failGetPredicate(key)) {
      throw new Error('Simulated SecureStore.getItemAsync hardware failure');
    }
    if (shouldFailNextGet && (!failSpecificKey || failSpecificKey === key)) {
      shouldFailNextGet = false;
      failSpecificKey = null;
      throw new Error('Simulated SecureStore.getItemAsync hardware failure');
    }
    return secureStorage.has(key) ? secureStorage.get(key) : null;
  },
  setItemAsync: async (key, value, _options) => {
    callStats.setItemAsync++;
    if (failSetPredicate && failSetPredicate(key, value)) {
      throw new Error('Simulated SecureStore.setItemAsync hardware failure');
    }
    if (shouldFailNextSet && (!failSpecificKey || failSpecificKey === key)) {
      shouldFailNextSet = false;
      failSpecificKey = null;
      throw new Error('Simulated SecureStore.setItemAsync hardware failure');
    }
    secureStorage.set(key, String(value));
  },
  deleteItemAsync: async (key, _options) => {
    callStats.deleteItemAsync++;
    if (failDeletePredicate && failDeletePredicate(key)) {
      throw new Error('Simulated SecureStore.deleteItemAsync hardware failure');
    }
    if (shouldFailNextDelete && (!failSpecificKey || failSpecificKey === key)) {
      shouldFailNextDelete = false;
      failSpecificKey = null;
      throw new Error('Simulated SecureStore.deleteItemAsync hardware failure');
    }
    secureStorage.delete(key);
  },
  isAvailableAsync: async () => true,
  WHEN_UNLOCKED: 'WHEN_UNLOCKED',
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
  ALWAYS: 'ALWAYS',
};

const navigationState = {
  segments: ['(auth)', 'login'],
  lastPushed: null,
  lastReplaced: null,
  lastRedirect: null,
  history: [],
  reset: () => {
    navigationState.segments = ['(auth)', 'login'];
    navigationState.lastPushed = null;
    navigationState.lastReplaced = null;
    navigationState.lastRedirect = null;
    navigationState.history = [];
  },
};

// Intercept require('expo-secure-store') and require('react-native') in Node environment
const originalRequire = Module.prototype.require;
Module.prototype.require = function (modulePath) {
  if (modulePath === 'expo-secure-store') {
    return {
      __esModule: true,
      default: mockSecureStoreInstance,
      ...mockSecureStoreInstance,
    };
  }
  if (modulePath === 'react-native') {
    return {
      Platform: { OS: 'ios' },
      StyleSheet: {
        create: (s) => s,
      },
      View: ({ children }) => children || null,
      Text: ({ children }) => children || null,
      TextInput: (props) => null,
      Pressable: ({ children, onPress, disabled }) => {
        if (typeof children === 'function') {
          return children({ pressed: false });
        }
        return children || null;
      },
      ActivityIndicator: () => null,
      KeyboardAvoidingView: ({ children }) => children || null,
      ScrollView: ({ children }) => children || null,
    };
  }
  if (modulePath === 'react-native-safe-area-context') {
    return {
      SafeAreaView: ({ children }) => children || null,
      SafeAreaProvider: ({ children }) => children || null,
    };
  }
  if (modulePath === 'expo-router') {
    return {
      useRouter: () => ({
        push: (route) => {
          navigationState.lastPushed = route;
          navigationState.history.push({ type: 'push', route });
        },
        replace: (route) => {
          navigationState.lastReplaced = route;
          navigationState.history.push({ type: 'replace', route });
        },
        back: () => {
          navigationState.history.push({ type: 'back' });
        },
        canGoBack: () => true,
      }),
      useSegments: () => navigationState.segments,
      Redirect: ({ href }) => {
        navigationState.lastRedirect = href;
        navigationState.history.push({ type: 'redirect', route: href });
        return null;
      },
      Stack: Object.assign(({ children }) => children || null, { Screen: () => null }),
      Tabs: Object.assign(({ children }) => children || null, { Screen: () => null }),
    };
  }
  if (modulePath === 'lucide-react-native') {
    return new Proxy(
      {},
      {
        get: () => ({ children, ...props }) => null,
      }
    );
  }
  if (modulePath === 'react-native-svg') {
    const MockSvgComp = ({ children }) => children || null;
    return new Proxy(
      { default: MockSvgComp, __esModule: true },
      {
        get: () => MockSvgComp,
      }
    );
  }
  if (modulePath === 'expo-constants') {
    return {
      __esModule: true,
      default: {
        isDevice: false,
        expoConfig: { hostUri: 'localhost:8000' },
      },
    };
  }
  return originalRequire.apply(this, arguments);
};

module.exports = {
  getStorage: () => secureStorage,
  getRaw: (key) => secureStorage.get(key),
  setRaw: (key, val) => secureStorage.set(key, val),
  clearStorage: () => {
    secureStorage.clear();
    callStats.setItemAsync = 0;
    callStats.getItemAsync = 0;
    callStats.deleteItemAsync = 0;
    shouldFailNextSet = false;
    shouldFailNextGet = false;
    shouldFailNextDelete = false;
    failSpecificKey = null;
    failGetPredicate = null;
    failSetPredicate = null;
    failDeletePredicate = null;
  },
  getCallStats: () => ({ ...callStats }),
  failNextSetItem: (key = null) => {
    shouldFailNextSet = true;
    failSpecificKey = key;
  },
  failNextGetItem: (key = null) => {
    shouldFailNextGet = true;
    failSpecificKey = key;
  },
  failNextDeleteItem: (key = null) => {
    shouldFailNextDelete = true;
    failSpecificKey = key;
  },
  setFailSetPredicate: (fn) => {
    failSetPredicate = fn;
  },
  setFailGetPredicate: (fn) => {
    failGetPredicate = fn;
  },
  setFailDeletePredicate: (fn) => {
    failDeletePredicate = fn;
  },
  mockInstance: mockSecureStoreInstance,
  navigationState,
};
