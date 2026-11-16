const test = require('node:test');
const assert = require('node:assert');
const mockStorage = require('./mockAsyncStorage');

const {
  loadPersistedState,
  savePersistedState,
  clearAllPersistedState,
  CURRENT_SCHEMA_VERSION,
  APP_STATE_STORAGE_KEY,
  LEGACY_PROFILE_STORAGE_KEY,
} = require('../build-tests/src/services/persistenceService');

const { getInitialAppState } = require('../build-tests/src/data/seedData');

test('Persistence Service Suite', async (t) => {
  t.beforeEach(() => {
    mockStorage.clearStorage();
  });

  await t.test('loads clean initial seed state when storage is empty', async () => {
    const result = await loadPersistedState();
    assert.strictEqual(result.isFreshLaunch, true);
    assert.strictEqual(result.isMigratedFromLegacy, false);
    assert.strictEqual(result.isCorruptedRecovered, false);
    assert.strictEqual(result.state.version, CURRENT_SCHEMA_VERSION);
    assert.strictEqual(typeof result.state.user.name, 'string');
    assert.ok(result.state.tasks.length > 0);
    assert.ok(result.state.events.length > 0);
    assert.ok(result.state.bills.length > 0);
    assert.deepStrictEqual(result.state.chatMessages, []);
  });

  await t.test('saves and loads application snapshot atomically', async () => {
    const seed = getInitialAppState();
    const customUser = { ...seed.user, name: 'Elena Rostova', tier: 'LifeOS Studio Member' };
    const snapshot = {
      version: CURRENT_SCHEMA_VERSION,
      lastSavedAt: new Date().toISOString(),
      ...seed,
      user: customUser,
    };

    const savedSuccess = await savePersistedState(snapshot);
    assert.strictEqual(savedSuccess, true);

    // Verify stored raw JSON
    const rawStored = mockStorage.getRaw(APP_STATE_STORAGE_KEY);
    assert.ok(rawStored, 'Raw snapshot should be stored');
    const parsed = JSON.parse(rawStored);
    assert.strictEqual(parsed.user.name, 'Elena Rostova');

    // Load back through service
    const loaded = await loadPersistedState();
    assert.strictEqual(loaded.isFreshLaunch, false);
    assert.strictEqual(loaded.isMigratedFromLegacy, false);
    assert.strictEqual(loaded.isCorruptedRecovered, false);
    assert.strictEqual(loaded.state.user.name, 'Elena Rostova');
    assert.strictEqual(loaded.state.user.tier, 'LifeOS Studio Member');
  });

  await t.test('handles malformed / corrupt JSON gracefully with fallback', async () => {
    mockStorage.setRaw(APP_STATE_STORAGE_KEY, 'INVALID_JSON_{{bad_syntax');

    const result = await loadPersistedState();
    assert.strictEqual(result.isCorruptedRecovered, true);
    assert.strictEqual(result.isFreshLaunch, false);
    assert.ok(result.state.user.name);
    assert.ok(result.state.tasks.length > 0);
  });

  await t.test('migrates legacy unversioned keys into unified v1 snapshot', async () => {
    const legacyUser = {
      name: 'Legacy User',
      email: 'legacy@example.com',
      avatarUrl: '',
      tier: 'LifeOS Essential',
    };
    mockStorage.setRaw(LEGACY_PROFILE_STORAGE_KEY, JSON.stringify(legacyUser));

    const result = await loadPersistedState();
    assert.strictEqual(result.isMigratedFromLegacy, true);
    assert.strictEqual(result.state.user.name, 'Legacy User');
    assert.strictEqual(result.state.version, CURRENT_SCHEMA_VERSION);

    // Verify migrated data is now saved under the unified key
    const rawUnified = mockStorage.getRaw(APP_STATE_STORAGE_KEY);
    assert.ok(rawUnified, 'Unified key should contain migrated state');
    const parsed = JSON.parse(rawUnified);
    assert.strictEqual(parsed.user.name, 'Legacy User');
  });

  await t.test('clears all state during profile and preferences reset', async () => {
    const seed = getInitialAppState();
    await savePersistedState(seed);
    assert.ok(mockStorage.getRaw(APP_STATE_STORAGE_KEY));

    await clearAllPersistedState();
    assert.strictEqual(mockStorage.getRaw(APP_STATE_STORAGE_KEY), undefined);
  });
});
