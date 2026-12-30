'use strict';

const MAX_MESSAGE_BYTES = 4096;
const COMMANDS = new Set(['create', 'join', 'start', 'input', 'snapshot', 'disconnect', 'reconnect']);

function createAuthenticatedMatchGateway({ auth, engine } = {}) {
  if (!auth || typeof auth.verifyIdToken !== 'function' || !engine) {
    throw new TypeError('auth.verifyIdToken e engine são obrigatórios');
  }

  async function handle({ idToken, message } = {}) {
    if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 8192) {
      return { ok: false, code: 'unauthenticated' };
    }
    let decoded;
    try {
      decoded = await auth.verifyIdToken(idToken, true);
    } catch {
      return { ok: false, code: 'unauthenticated' };
    }
    const uid = decoded?.uid;
    if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(uid)) {
      return { ok: false, code: 'unauthenticated' };
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      return { ok: false, code: 'invalid-message' };
    }
    let bytes;
    try { bytes = Buffer.byteLength(JSON.stringify(message), 'utf8'); }
    catch { return { ok: false, code: 'invalid-message' }; }
    if (bytes > MAX_MESSAGE_BYTES || !COMMANDS.has(message.command)) {
      return { ok: false, code: 'invalid-message' };
    }

    const schemas = {
      create: ['command'],
      join: ['command', 'matchId'],
      start: ['command', 'matchId'],
      input: ['command', 'matchId', 'packet'],
      snapshot: ['command', 'matchId'],
      disconnect: ['command', 'matchId'],
      reconnect: ['command', 'matchId']
    };
    if (Object.keys(message).sort().join(',') !== schemas[message.command].sort().join(',')) {
      return { ok: false, code: 'invalid-message' };
    }
    try {
      let result;
      switch (message.command) {
        case 'create': result = await engine.create(uid); break;
        case 'join': result = await engine.join(message.matchId, uid); break;
        case 'start': result = await engine.start(message.matchId, uid); break;
        case 'input': result = await engine.submitInput(message.matchId, uid, message.packet); break;
        case 'snapshot': result = await engine.snapshot(message.matchId); break;
        case 'disconnect': result = await engine.disconnect(message.matchId, uid); break;
        case 'reconnect': result = await engine.reconnect(message.matchId, uid); break;
      }
      return { ok: true, uid, result };
    } catch (error) {
      return { ok: false, code: typeof error?.message === 'string' ? error.message : 'request-failed' };
    }
  }

  return { handle };
}

module.exports = { MAX_MESSAGE_BYTES, createAuthenticatedMatchGateway };
