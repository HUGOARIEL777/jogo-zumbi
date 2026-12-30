'use strict';

const crypto = require('node:crypto');

const MATCH_ID_RE = /^[A-Za-z0-9_-]{16,80}$/;
const MAX_STATE_BYTES = 512 * 1024;

function createFirestoreMatchStore({ firestore, now = () => new Date() } = {}) {
  if (!firestore || typeof firestore.collection !== 'function' ||
      typeof firestore.runTransaction !== 'function') {
    throw new TypeError('firestore Admin SDK é obrigatório');
  }

  const rooms = firestore.collection('partidas-autoritativas');

  function refFor(matchId) {
    if (typeof matchId !== 'string' || !MATCH_ID_RE.test(matchId)) {
      throw new TypeError('match-id-inválido');
    }
    return rooms.doc(matchId);
  }

  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      throw new TypeError('estado-inválido');
    }
    const serialized = JSON.stringify(state);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_STATE_BYTES) {
      throw new RangeError('estado-muito-grande');
    }
    return JSON.parse(serialized);
  }

  async function create(matchId, state) {
    const ref = refFor(matchId);
    const safeState = validateState(state);
    return firestore.runTransaction(async tx => {
      const existing = await tx.get(ref);
      if (existing.exists) throw new Error('match-already-exists');
      const record = {
        schemaVersion: 1,
        version: 1,
        status: 'waiting',
        state: safeState,
        createdAt: now(),
        updatedAt: now()
      };
      tx.create(ref, record);
      return { matchId, version: record.version, status: record.status };
    });
  }

  async function read(matchId) {
    const snap = await refFor(matchId).get();
    if (!snap.exists) throw new Error('match-not-found');
    const data = snap.data();
    if (data.schemaVersion !== 1 || !Number.isSafeInteger(data.version) ||
        data.version < 1 || !data.state || typeof data.state !== 'object') {
      throw new Error('match-record-corrupt');
    }
    return JSON.parse(JSON.stringify(data));
  }

  async function mutate(matchId, expectedVersion, mutator) {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
        typeof mutator !== 'function') throw new TypeError('mutation-invalid');
    const ref = refFor(matchId);
    return firestore.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('match-not-found');
      const current = snap.data();
      if (current.schemaVersion !== 1 || !Number.isSafeInteger(current.version) ||
          !current.state || typeof current.state !== 'object') {
        throw new Error('match-record-corrupt');
      }
      if (current.version !== expectedVersion) throw new Error('match-version-conflict');
      const draft = JSON.parse(JSON.stringify(current.state));
      const result = await mutator(draft, {
        version: current.version,
        status: current.status
      });
      const nextState = validateState(draft);
      const nextStatus = result?.status ?? current.status;
      if (!['waiting', 'running', 'completed', 'aborted'].includes(nextStatus)) {
        throw new Error('match-status-invalid');
      }
      const nextVersion = current.version + 1;
      tx.update(ref, {
        state: nextState,
        status: nextStatus,
        version: nextVersion,
        updatedAt: now()
      });
      return { matchId, version: nextVersion, status: nextStatus, result: result?.value ?? null };
    });
  }

  async function remove(matchId, expectedVersion) {
    const ref = refFor(matchId);
    return firestore.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return { removed: false };
      if (snap.data().version !== expectedVersion) throw new Error('match-version-conflict');
      tx.delete(ref);
      return { removed: true };
    });
  }

  return { create, read, mutate, remove };
}

module.exports = { MAX_STATE_BYTES, createFirestoreMatchStore };
