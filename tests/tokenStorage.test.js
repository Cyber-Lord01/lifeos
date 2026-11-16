const test = require('node:test');
const assert = require('node:assert');

// 1. Initialize mocks before loading tokenStorage
const mockSecureStore = require('./mockSecureStore');
const mockAsyncStorage = require('./mockAsyncStorage');

const {
  saveAccessToken,
  getAccessToken,
  saveRefreshToken,
  getRefreshToken,
  saveTokens,
  clearTokens,
  ACCESS_TOKEN_KEY,
  REFRESH_TOKEN_KEY,
  NativeSecureStoreDriver,
  InMemoryTokenStorageDriver,
  setStorageDriver,
} = require('../build-tests/src/services/tokenStorage');

test('Secure Token Storage Suite', async (suite) => {
  suite.beforeEach(() => {
    mockSecureStore.clearStorage();
    mockAsyncStorage.clearStorage();
    // Default to native SecureStore driver for native tests
    setStorageDriver(new NativeSecureStoreDriver());
  });

  await suite.test('1. Saving and retrieving an access token via native SecureStore', async () => {
    const fakeAccessToken = 'test_access_jwt_header.payload.signature';
    const saved = await saveAccessToken(fakeAccessToken);
    assert.strictEqual(saved, true);

    const retrieved = await getAccessToken();
    assert.strictEqual(retrieved, fakeAccessToken);

    // Verify key in SecureStore
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), fakeAccessToken);
  });

  await suite.test('2. Saving and retrieving a refresh token via native SecureStore', async () => {
    const fakeRefreshToken = 'test_refresh_jwt_header.payload.signature';
    const saved = await saveRefreshToken(fakeRefreshToken);
    assert.strictEqual(saved, true);

    const retrieved = await getRefreshToken();
    assert.strictEqual(retrieved, fakeRefreshToken);

    // Verify separate key in SecureStore
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), fakeRefreshToken);
  });

  await suite.test('3. Saving both tokens together with separate keys', async () => {
    const fakeAccess = 'access_token_123';
    const fakeRefresh = 'refresh_token_456';

    const saved = await saveTokens(fakeAccess, fakeRefresh);
    assert.strictEqual(saved, true);

    assert.strictEqual(await getAccessToken(), fakeAccess);
    assert.strictEqual(await getRefreshToken(), fakeRefresh);

    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), fakeAccess);
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), fakeRefresh);
  });

  await suite.test('4. Failure while retrieving previous access token aborts without writing new tokens', async () => {
    const initialAccess = 'existing_access_token';
    const initialRefresh = 'existing_refresh_token';
    await saveTokens(initialAccess, initialRefresh);

    // Simulate failure while reading previous access token
    mockSecureStore.failNextGetItem(ACCESS_TOKEN_KEY);

    const saved = await saveTokens('aborted_new_access', 'aborted_new_refresh');
    assert.strictEqual(saved, false);

    // Verify neither new token was written, and initial tokens remain untouched
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), initialAccess);
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), initialRefresh);
  });

  await suite.test('5. Failure while retrieving previous refresh token aborts without writing new tokens', async () => {
    const initialAccess = 'existing_access_token_2';
    const initialRefresh = 'existing_refresh_token_2';
    await saveTokens(initialAccess, initialRefresh);

    // Simulate failure while reading previous refresh token
    mockSecureStore.failNextGetItem(REFRESH_TOKEN_KEY);

    const saved = await saveTokens('aborted_new_access_2', 'aborted_new_refresh_2');
    assert.strictEqual(saved, false);

    // Verify neither new token was written, and initial tokens remain untouched
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), initialAccess);
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), initialRefresh);
  });

  await suite.test('6. Refresh token write failure triggers rollback and restores previous token values', async () => {
    const prevAccess = 'initial_access_token';
    const prevRefresh = 'initial_refresh_token';
    await saveTokens(prevAccess, prevRefresh);

    // Simulate failure specifically when saving the refresh token
    mockSecureStore.failNextSetItem(REFRESH_TOKEN_KEY);

    const saved = await saveTokens('new_uncommitted_access', 'new_uncommitted_refresh');
    assert.strictEqual(saved, false);

    // Rollback must have restored initial access token and initial refresh token
    assert.strictEqual(await getAccessToken(), prevAccess);
    assert.strictEqual(await getRefreshToken(), prevRefresh);
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), prevAccess);
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), prevRefresh);
  });

  await suite.test('7. Refresh token write failure with no prior tokens cleans up access token', async () => {
    // Storage is initially empty
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), undefined);
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), undefined);

    // Simulate failure when saving refresh token
    mockSecureStore.failNextSetItem(REFRESH_TOKEN_KEY);

    const saved = await saveTokens('brand_new_access', 'brand_new_refresh');
    assert.strictEqual(saved, false);

    // Both tokens must be cleaned up / null
    assert.strictEqual(await getAccessToken(), null);
    assert.strictEqual(await getRefreshToken(), null);
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), undefined);
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), undefined);
  });

  await suite.test('8. Rollback failure during restore is reported and handled safely without throwing', async () => {
    const prevAccess = 'safe_access_token';
    const prevRefresh = 'safe_refresh_token';
    await saveTokens(prevAccess, prevRefresh);

    // Make saving refresh token fail, and make subsequent setItem calls during rollback fail as well
    mockSecureStore.setFailSetPredicate((key) => key === REFRESH_TOKEN_KEY || key === ACCESS_TOKEN_KEY);

    const saved = await saveTokens('uncommitted_access', 'uncommitted_refresh');
    assert.strictEqual(saved, false);
  });

  await suite.test('9. Clearing both tokens removes all token keys from storage when both succeed', async () => {
    await saveTokens('token_a', 'token_b');
    assert.strictEqual(await getAccessToken(), 'token_a');
    assert.strictEqual(await getRefreshToken(), 'token_b');

    const cleared = await clearTokens();
    assert.strictEqual(cleared, true);

    assert.strictEqual(await getAccessToken(), null);
    assert.strictEqual(await getRefreshToken(), null);
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), undefined);
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), undefined);
  });

  await suite.test('10. Access token deletion failure in clearTokens still deletes refresh token and returns false', async () => {
    await saveTokens('access_to_delete', 'refresh_to_delete');

    // Simulate failure deleting access token
    mockSecureStore.failNextDeleteItem(ACCESS_TOKEN_KEY);

    const cleared = await clearTokens();
    assert.strictEqual(cleared, false);

    // Access token deletion failed, so it still exists
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), 'access_to_delete');
    // Refresh token deletion MUST have been attempted and succeeded
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), undefined);
  });

  await suite.test('11. Refresh token deletion failure in clearTokens still deletes access token and returns false', async () => {
    await saveTokens('access_to_delete_2', 'refresh_to_delete_2');

    // Simulate failure deleting refresh token
    mockSecureStore.failNextDeleteItem(REFRESH_TOKEN_KEY);

    const cleared = await clearTokens();
    assert.strictEqual(cleared, false);

    // Access token deletion MUST have succeeded
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), undefined);
    // Refresh token deletion failed, so it still exists
    assert.strictEqual(mockSecureStore.getRaw(REFRESH_TOKEN_KEY), 'refresh_to_delete_2');
  });

  await suite.test('12. Partial token clearing handles total deletion failure safely', async () => {
    await saveTokens('access_total_fail', 'refresh_total_fail');

    // Simulate failure deleting all keys
    mockSecureStore.setFailDeletePredicate(() => true);

    const cleared = await clearTokens();
    assert.strictEqual(cleared, false);
  });

  await suite.test('13. Returning null when token does not exist', async () => {
    const access = await getAccessToken();
    const refresh = await getRefreshToken();
    assert.strictEqual(access, null);
    assert.strictEqual(refresh, null);
  });

  await suite.test('14. Handling failed storage operations gracefully without throwing or crashing', async () => {
    // Failing get operations return null gracefully
    mockSecureStore.failNextGetItem();
    const access = await getAccessToken();
    assert.strictEqual(access, null);

    // Failing set operations return false gracefully
    mockSecureStore.failNextSetItem();
    const saved = await saveAccessToken('failing_token');
    assert.strictEqual(saved, false);
  });

  await suite.test('15. Web fallback is memory-only and strictly avoids persistent storage', async () => {
    const memoryDriver = new InMemoryTokenStorageDriver();
    setStorageDriver(memoryDriver);

    const fakeToken = 'web_memory_token_sample';
    await saveAccessToken(fakeToken);

    // Tokens exist in memory driver
    assert.strictEqual(await getAccessToken(), fakeToken);

    // Assert that AsyncStorage was NOT touched
    const asyncStorageKeys = Array.from(mockAsyncStorage.getStorage().keys());
    assert.strictEqual(asyncStorageKeys.includes(ACCESS_TOKEN_KEY), false);
    assert.strictEqual(asyncStorageKeys.includes(REFRESH_TOKEN_KEY), false);

    // Assert that SecureStore was NOT touched during web mode
    assert.strictEqual(mockSecureStore.getRaw(ACCESS_TOKEN_KEY), undefined);

    // Resetting runtime clears in-memory storage completely
    const freshMemoryDriver = new InMemoryTokenStorageDriver();
    setStorageDriver(freshMemoryDriver);
    assert.strictEqual(await getAccessToken(), null);
  });

  await suite.test('16. Native implementation calls SecureStore and NEVER touches AsyncStorage', async () => {
    const initialStats = mockSecureStore.getCallStats();

    await saveTokens('native_access_val', 'native_refresh_val');
    await getAccessToken();
    await getRefreshToken();
    await clearTokens();

    const afterStats = mockSecureStore.getCallStats();
    // SecureStore methods were executed
    assert.ok(afterStats.setItemAsync > initialStats.setItemAsync);
    assert.ok(afterStats.getItemAsync > initialStats.getItemAsync);
    assert.ok(afterStats.deleteItemAsync > initialStats.deleteItemAsync);

    // CRITICAL: AsyncStorage must NEVER contain any auth tokens
    const asyncStorageMap = mockAsyncStorage.getStorage();
    assert.strictEqual(asyncStorageMap.has(ACCESS_TOKEN_KEY), false);
    assert.strictEqual(asyncStorageMap.has(REFRESH_TOKEN_KEY), false);
    assert.strictEqual(asyncStorageMap.size, 0);
  });
});
