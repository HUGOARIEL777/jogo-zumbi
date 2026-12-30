'use strict';

const MAX_FRAME_BYTES = 8192;
const MAX_MESSAGES_PER_WINDOW = 60;
const RATE_WINDOW_MS = 10000;

function bindMatchSocket(socket, gateway, {
  now = Date.now,
  maxFrameBytes = MAX_FRAME_BYTES,
  maxMessages = MAX_MESSAGES_PER_WINDOW,
  rateWindowMs = RATE_WINDOW_MS,
  onClose = () => {}
} = {}) {
  if (!socket || typeof socket.on !== 'function' || typeof socket.send !== 'function' ||
      !gateway || typeof gateway.handle !== 'function') {
    throw new TypeError('socket e gateway.handle são obrigatórios');
  }

  let closed = false;
  let inFlight = Promise.resolve();
  let windowStartedAt = now();
  let messageCount = 0;
  let lastToken = null;
  let connectionUid = null;
  const matchIds = new Set();

  function send(payload) {
    if (closed || socket.readyState !== undefined && socket.readyState !== 1) return;
    socket.send(JSON.stringify(payload));
  }

  async function processFrame(raw) {
    if (closed) return;
    const frame = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw));
    if (frame.byteLength > maxFrameBytes) {
      send({ ok: false, code: 'frame-too-large' });
      socket.close(1009, 'frame-too-large');
      return;
    }
    const current = now();
    if (current - windowStartedAt >= rateWindowMs) {
      windowStartedAt = current;
      messageCount = 0;
    }
    messageCount += 1;
    if (messageCount > maxMessages) {
      send({ ok: false, code: 'rate-limited' });
      socket.close(1008, 'rate-limited');
      return;
    }

    let envelope;
    try { envelope = JSON.parse(frame.toString('utf8')); }
    catch {
      send({ ok: false, code: 'invalid-json' });
      return;
    }
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope) ||
        Object.keys(envelope).sort().join(',') !== 'idToken,message' ||
        typeof envelope.idToken !== 'string') {
      send({ ok: false, code: 'invalid-envelope' });
      return;
    }

    lastToken = envelope.idToken;
    const response = await gateway.handle(envelope);
    if (response?.ok && typeof response.uid === 'string') {
      if (connectionUid && connectionUid !== response.uid) {
        send({ ok: false, code: 'connection-identity-changed' });
        socket.close(1008, 'connection-identity-changed');
        return;
      }
      connectionUid = response.uid;
    }
    if (response?.ok && response.result?.matchId) matchIds.add(response.result.matchId);
    if (response?.ok && response.result?.reconnected) {
      // Reconnection is already associated with a room previously seen on this socket.
    }
    send(response);
  }

  socket.on('message', raw => {
    inFlight = inFlight.then(() => processFrame(raw)).catch(() => {
      send({ ok: false, code: 'request-failed' });
    });
  });

  socket.on('close', () => {
    if (closed) return;
    closed = true;
    inFlight.finally(async () => {
      if (lastToken) {
        for (const matchId of matchIds) {
          await gateway.handle({ idToken: lastToken, message: { command: 'disconnect', matchId } });
        }
      }
      onClose();
    }).catch(() => {});
  });

  socket.on('error', () => {
    // The close event owns cleanup; avoid leaking transport errors to clients.
  });

  return {
    get trackedMatchIds() { return [...matchIds]; },
    close() {
      if (!closed) socket.close(1000, 'server-close');
    }
  };
}

function attachMatchTransport(wss, gateway, options) {
  if (!wss || typeof wss.on !== 'function') throw new TypeError('wss inválido');
  const bindings = new Set();
  wss.on('connection', socket => {
    const binding = bindMatchSocket(socket, gateway, {
      ...options,
      onClose: () => bindings.delete(binding)
    });
    bindings.add(binding);
  });
  return {
    closeConnections() {
      for (const binding of bindings) binding.close();
    },
    get connectionCount() { return bindings.size; }
  };
}

module.exports = {
  MAX_FRAME_BYTES,
  MAX_MESSAGES_PER_WINDOW,
  RATE_WINDOW_MS,
  bindMatchSocket,
  attachMatchTransport
};
