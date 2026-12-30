'use strict';

const DEFAULT_MAX_CONNECTIONS = 200;
const DEFAULT_HEARTBEAT_MS = 30000;

function createMatchWebSocketServer({
  httpServer,
  gateway,
  WebSocketServer,
  allowedOrigins,
  maxConnections = DEFAULT_MAX_CONNECTIONS,
  heartbeatMs = DEFAULT_HEARTBEAT_MS,
  transportOptions = {}
} = {}) {
  if (!httpServer || typeof httpServer.on !== 'function') throw new TypeError('httpServer obrigatório');
  if (!gateway || typeof gateway.handle !== 'function') throw new TypeError('gateway obrigatório');
  if (typeof WebSocketServer !== 'function') throw new TypeError('WebSocketServer obrigatório');
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0 ||
      allowedOrigins.some(origin => typeof origin !== 'string' || !/^https:\/\//.test(origin))) {
    throw new TypeError('allowedOrigins deve conter origens HTTPS explícitas');
  }
  if (!Number.isInteger(maxConnections) || maxConnections < 1 ||
      !Number.isInteger(heartbeatMs) || heartbeatMs < 10000) {
    throw new TypeError('limites de conexão/heartbeat inválidos');
  }

  const origins = new Set(allowedOrigins);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 8192,
    perMessageDeflate: false,
    clientTracking: true
  });

  const transport = require('./match-websocket').attachMatchTransport(wss, gateway, transportOptions);

  function onUpgrade(request, socket, head) {
    let origin;
    try { origin = request.headers.origin; } catch { origin = null; }
    if (!origin || !origins.has(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    if (wss.clients.size >= maxConnections) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, request));
  }

  httpServer.on('upgrade', onUpgrade);

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatMs);
  heartbeat.unref?.();

  wss.on('connection', ws => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
  });

  return {
    wss,
    transport,
    close() {
      clearInterval(heartbeat);
      httpServer.removeListener('upgrade', onUpgrade);
      transport.closeConnections();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    }
  };
}

module.exports = {
  DEFAULT_MAX_CONNECTIONS,
  DEFAULT_HEARTBEAT_MS,
  createMatchWebSocketServer
};
