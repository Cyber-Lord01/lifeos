const test = require('node:test');
const assert = require('node:assert');

// Ensure native module interceptors are loaded
require('./mockSecureStore');

const {
  ApiClient,
  apiClient,
  ApiError,
} = require('../build-tests/src/services/apiClient');

test('Centralized API Client Suite', async (suite) => {
  const originalFetch = global.fetch;
  let lastRequest = null;
  let mockResponseGenerator = null;

  suite.beforeEach(() => {
    lastRequest = null;
    mockResponseGenerator = null;

    global.fetch = async (url, options) => {
      lastRequest = { url, options };
      if (mockResponseGenerator) {
        return mockResponseGenerator(url, options);
      }
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
  });

  suite.after(() => {
    global.fetch = originalFetch;
  });

  await suite.test('1. Successful GET request sends correct headers and parses JSON', async () => {
    mockResponseGenerator = async () => {
      return new Response(JSON.stringify({ message: 'hello world', count: 42 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await apiClient.get('/api/v1/test');
    assert.deepStrictEqual(result, { message: 'hello world', count: 42 });
    assert.strictEqual(lastRequest.options.method, 'GET');
    assert.strictEqual(lastRequest.options.headers['Accept'], 'application/json');
    assert.ok(lastRequest.url.endsWith('/api/v1/test'));
  });

  await suite.test('2. Successful POST request serializes body and sets Content-Type', async () => {
    const postPayload = { title: 'New Task', priority: 'high' };
    mockResponseGenerator = async (url, options) => {
      const parsedBody = JSON.parse(options.body);
      return new Response(JSON.stringify({ id: 101, ...parsedBody }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const result = await apiClient.post('/api/v1/tasks', postPayload);
    assert.strictEqual(result.id, 101);
    assert.strictEqual(result.title, 'New Task');
    assert.strictEqual(lastRequest.options.method, 'POST');
    assert.strictEqual(lastRequest.options.headers['Content-Type'], 'application/json');
    assert.strictEqual(lastRequest.options.body, JSON.stringify(postPayload));
  });

  await suite.test('3. PUT, PATCH, and DELETE requests invoke correct HTTP methods', async () => {
    // PUT
    await apiClient.put('/api/v1/items/1', { name: 'Updated' });
    assert.strictEqual(lastRequest.options.method, 'PUT');

    // PATCH
    await apiClient.patch('/api/v1/items/1', { status: 'done' });
    assert.strictEqual(lastRequest.options.method, 'PATCH');

    // DELETE (204 No Content handling)
    mockResponseGenerator = async () => {
      return new Response(null, { status: 204 });
    };
    const deleteResult = await apiClient.delete('/api/v1/items/1');
    assert.strictEqual(lastRequest.options.method, 'DELETE');
    assert.deepStrictEqual(deleteResult, {});
  });

  await suite.test('4. Bearer token is properly attached to Authorization header', async () => {
    const token = 'sample_access_jwt_string';
    await apiClient.get('/api/v1/auth/me', { token });

    assert.strictEqual(lastRequest.options.headers['Authorization'], `Bearer ${token}`);
    assert.ok(!lastRequest.url.includes('token='));
  });

  await suite.test('5. Security: Prohibits passing tokens or secrets in URL query parameters', async () => {
    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/search', {
          params: { token: 'exposed_in_url' },
        });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.ok(err.message.includes('Security violation'));
        return true;
      }
    );

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/search', {
          params: { password: 'secretpassword' },
        });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.ok(err.message.includes('Security violation'));
        return true;
      }
    );
  });

  await suite.test('6. HTTP 400 Bad Request parses FastAPI string detail', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({ detail: 'A user with this email already exists' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/register', { email: 'dup@example.com' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 400);
        assert.strictEqual(err.message, 'A user with this email already exists');
        assert.strictEqual(err.isNetworkError, false);
        assert.strictEqual(err.isTimeout, false);
        return true;
      }
    );
  });

  await suite.test('7. HTTP 401 Unauthorized parses FastAPI credentials error', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({ detail: 'Incorrect email or password' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/login', { email: 'a@b.com', password: 'bad' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 401);
        assert.strictEqual(err.message, 'Incorrect email or password');
        return true;
      }
    );
  });

  await suite.test('8. HTTP 422 Unprocessable Entity parses validation error arrays', async () => {
    mockResponseGenerator = async () => {
      return new Response(
        JSON.stringify({
          detail: [
            {
              loc: ['body', 'password'],
              msg: 'String should have at least 8 characters',
              type: 'string_too_short',
            },
          ],
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } }
      );
    };

    await assert.rejects(
      async () => {
        await apiClient.post('/api/v1/auth/register', { password: 'short' });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 422);
        assert.ok(err.message.includes('String should have at least 8 characters'));
        return true;
      }
    );
  });

  await suite.test('9. HTTP 500 Internal Server Error handling', async () => {
    mockResponseGenerator = async () => {
      return new Response('Database crash', {
        status: 500,
        statusText: 'Internal Server Error',
        headers: { 'Content-Type': 'text/plain' },
      });
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/crash');
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 500);
        assert.strictEqual(err.data, 'Database crash');
        assert.strictEqual(err.isNetworkError, false);
        return true;
      }
    );
  });

  await suite.test('10. Network failure produces ApiError with isNetworkError: true', async () => {
    mockResponseGenerator = async () => {
      throw new TypeError('Failed to fetch (DNS lookup failure)');
    };

    await assert.rejects(
      async () => {
        await apiClient.get('/api/v1/offline');
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.isNetworkError, true);
        assert.strictEqual(err.status, 0);
        assert.ok(err.message.includes('Failed to fetch'));
        return true;
      }
    );
  });

  await suite.test('11. Request timeout produces ApiError with isTimeout: true', async () => {
    mockResponseGenerator = async (url, options) => {
      return new Promise((resolve, reject) => {
        if (options.signal) {
          options.signal.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        }
      });
    };

    await assert.rejects(
      async () => {
        // Request with ultra-short timeout
        await apiClient.get('/api/v1/slow', { timeoutMs: 20 });
      },
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.isTimeout, true);
        assert.strictEqual(err.isNetworkError, true);
        assert.ok(err.message.includes('timed out after 20ms'));
        return true;
      }
    );
  });
});
