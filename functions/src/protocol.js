'use strict';

// Validador de envelope do protocolo v1. Não simula o jogo nem concede pontuação.
// Limites físicos (velocidade, cadência, alcance) serão aplicados pelo motor autoritativo.
const FORBIDDEN_FIELDS = new Set([
  'uid', 'kills', 'coins', 'xp', 'damage', 'health', 'hp', 'ammo',
  'position', 'x', 'y', 'reward', 'prize', 'score', 'zombieId'
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateClientMessage(message) {
  if (!isPlainObject(message)) return { ok: false, code: 'invalid-envelope' };
  for (const key of Object.keys(message)) {
    if (FORBIDDEN_FIELDS.has(key)) return { ok: false, code: 'client-authoritative-field' };
  }
  if (message.protocol !== 1) return { ok: false, code: 'unsupported-protocol' };
  if (typeof message.matchId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(message.matchId)) {
    return { ok: false, code: 'invalid-match-id' };
  }
  if (!Number.isSafeInteger(message.seq) || message.seq < 1) {
    return { ok: false, code: 'invalid-sequence' };
  }
  if (typeof message.type !== 'string') return { ok: false, code: 'invalid-type' };

  const allowedByType = {
    join: new Set(['protocol', 'matchId', 'seq', 'type']),
    input: new Set(['protocol', 'matchId', 'seq', 'type', 'moveX', 'moveY', 'aim', 'fire']),
    ping: new Set(['protocol', 'matchId', 'seq', 'type', 'nonce']),
    leave: new Set(['protocol', 'matchId', 'seq', 'type'])
  };
  const allowed = allowedByType[message.type];
  if (!allowed) return { ok: false, code: 'unknown-message-type' };
  if (Object.keys(message).some((key) => !allowed.has(key))) {
    return { ok: false, code: 'unexpected-field' };
  }

  if (message.type === 'input') {
    for (const key of ['moveX', 'moveY', 'aim']) {
      if (typeof message[key] !== 'number' || !Number.isFinite(message[key])) {
        return { ok: false, code: 'invalid-input-value' };
      }
    }
    if (Math.abs(message.moveX) > 1 || Math.abs(message.moveY) > 1 ||
        message.aim < -Math.PI || message.aim > Math.PI ||
        typeof message.fire !== 'boolean') {
      return { ok: false, code: 'input-out-of-range' };
    }
  }
  if (message.type === 'ping' &&
      (typeof message.nonce !== 'string' || message.nonce.length > 64)) {
    return { ok: false, code: 'invalid-ping-nonce' };
  }
  return { ok: true, value: message };
}

class SequenceGuard {
  constructor() { this.lastByConnection = new Map(); }
  accept(connectionId, seq) {
    if (typeof connectionId !== 'string' || !connectionId ||
        !Number.isSafeInteger(seq) || seq < 1) return false;
    const last = this.lastByConnection.get(connectionId) || 0;
    if (seq <= last) return false;
    this.lastByConnection.set(connectionId, seq);
    return true;
  }
  forget(connectionId) { this.lastByConnection.delete(connectionId); }
}

module.exports = { validateClientMessage, SequenceGuard, FORBIDDEN_FIELDS };
