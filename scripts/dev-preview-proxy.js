#!/usr/bin/env node
/**
 * Dependency-free same-origin dev preview reverse proxy.
 *
 * Routes /api, /api/*, /health, and /health/* to the local FastAPI backend
 * (default 127.0.0.1:8000) and proxies all other HTTP + WebSocket upgrade
 * traffic to the Expo Metro/Web dev server (default 127.0.0.1:8082).
 *
 * Listening port defaults to 8081 so single-port preview proxies can reach
 * both the Expo Web bundle and the FastAPI API on the same origin.
 */

const http = require('node:http');
const net = require('node:net');

const PROXY_PORT = Number(process.env.PROXY_PORT || 8081);
const EXPO_TARGET_PORT = Number(process.env.EXPO_TARGET_PORT || 8082);
const API_TARGET_PORT = Number(process.env.API_TARGET_PORT || 8000);
const TARGET_HOST = '127.0.0.1';

function isApiRoute(urlPath) {
  const pathname = String(urlPath || '/').split('?')[0];
  return (
    pathname === '/health' ||
    pathname.startsWith('/health/') ||
    pathname === '/api' ||
    pathname.startsWith('/api/')
  );
}

function sendBadGateway(res, message) {
  if (res.headersSent || res.writableEnded) {
    res.destroy();
    return;
  }
  const payload = JSON.stringify({ detail: message });
  res.writeHead(502, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function proxyHttpRequest(req, res, targetPort, isApi) {
  const originalHost = req.headers.host;
  const headers = { ...req.headers };

  if (isApi) {
    headers.host = `${TARGET_HOST}:${targetPort}`;
    if (originalHost) {
      headers['x-forwarded-host'] = originalHost;
    }
    if (!headers['x-forwarded-proto']) {
      headers['x-forwarded-proto'] = 'http';
    }
  }

  const proxyReq = http.request(
    {
      hostname: TARGET_HOST,
      port: targetPort,
      method: req.method,
      path: req.url,
      headers,
    },
    (proxyRes) => {
      proxyRes.on('error', () => {
        if (!res.headersSent && !res.writableEnded) {
          sendBadGateway(res, isApi ? 'Backend service unavailable' : 'Expo dev server unavailable');
        } else {
          res.destroy();
        }
      });

      if (!res.headersSent && !res.writableEnded) {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      } else {
        proxyRes.resume();
      }
    }
  );

  proxyReq.on('error', () => {
    sendBadGateway(res, isApi ? 'Backend service unavailable' : 'Expo dev server unavailable');
  });

  req.on('error', () => {
    proxyReq.destroy();
  });

  res.on('error', () => {
    proxyReq.destroy();
  });

  req.on('aborted', () => {
    proxyReq.destroy();
  });

  req.pipe(proxyReq);
}

const server = http.createServer((req, res) => {
  const toApi = isApiRoute(req.url);
  proxyHttpRequest(req, res, toApi ? API_TARGET_PORT : EXPO_TARGET_PORT, toApi);
});

server.on('upgrade', (req, clientSocket, head) => {
  const upstreamSocket = net.connect(EXPO_TARGET_PORT, TARGET_HOST);

  const cleanup = () => {
    if (!upstreamSocket.destroyed) {
      upstreamSocket.destroy();
    }
    if (!clientSocket.destroyed) {
      clientSocket.destroy();
    }
  };

  upstreamSocket.on('error', cleanup);
  clientSocket.on('error', cleanup);

  upstreamSocket.on('connect', () => {
    const headerLines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      headerLines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    }
    upstreamSocket.write(`${headerLines.join('\r\n')}\r\n\r\n`);
    if (head && head.length > 0) {
      upstreamSocket.write(head);
    }
    clientSocket.pipe(upstreamSocket);
    upstreamSocket.pipe(clientSocket);
  });
});

server.on('clientError', (_err, socket) => {
  if (socket.writable) {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
  } else {
    socket.destroy();
  }
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`[dev-preview-proxy] Received ${signal}, shutting down...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PROXY_PORT, '0.0.0.0', () => {
  console.log(
    `[dev-preview-proxy] Listening on 0.0.0.0:${PROXY_PORT} -> API :${API_TARGET_PORT} (/api/*, /health), Expo :${EXPO_TARGET_PORT} (all other routes)`
  );
});
