const Module = require('module');

const storage = new Map();

const mockAsyncStorageInstance = {
  getItem: async (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: async (key, value) => {
    storage.set(key, String(value));
  },
  removeItem: async (key) => {
    storage.delete(key);
  },
  clear: async () => {
    storage.clear();
  },
  getAllKeys: async () => Array.from(storage.keys()),
};

const originalRequire = Module.prototype.require;
Module.prototype.require = function (modulePath) {
  if (modulePath === '@react-native-async-storage/async-storage') {
    return {
      __esModule: true,
      default: mockAsyncStorageInstance,
      ...mockAsyncStorageInstance,
    };
  }
  return originalRequire.apply(this, arguments);
};

module.exports = {
  getStorage: () => storage,
  setRaw: (key, val) => storage.set(key, val),
  getRaw: (key) => storage.get(key),
  clearStorage: () => storage.clear(),
};
