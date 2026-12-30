'use strict';

const { createAuthenticatedMatchGateway } = require('./match-gateway');
const { createMatchWebSocketServer } = require('./match-websocket-server');
const { createFirestoreMatchStore } = require('./firestore-match-store');
const { createFirestoreMatchLease } = require('./firestore-match-lease');
const { createLeasedMatchTickScheduler } = require('./match-lease-scheduler');

const OWNER_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * Compose the already-tested authoritative engine with Firestore persistence,
 * fenced tick writes and authenticated WebSocket transport.
 *
 * The caller supplies an engine configured with trusted server-side world
 * adapters. This module never accepts game state from browser clients.
 */
function createMatchRuntime({
  firestore, auth, engine, httpServer, WebSocketServer, allowedOrigins,
  ownerId, leaseMs = 15000, intervalMs = 50, heartbeatMs = 30000,
  maxConnections = 200, onError = () => {}
} = {}) {
  if (!firestore || !auth || !engine || !httpServer || !WebSocketServer) {
    throw new TypeError('firestore, auth, engine, httpServer e WebSocketServer são obrigatórios');
  }
  if (!OWNER_ID_RE.test(ownerId || '')) throw new TypeError('owner-id-invalid');
  if (typeof onError !== 'function') throw new TypeError('onError inválido');

  const store = createFirestoreMatchStore({ firestore });
  const lease = createFirestoreMatchLease({ firestore, leaseMs });
  const versions = new Map();
  const roomQueues = new Map();
  let started = false;
  let closed = false;

  function replaceState(target, source) {
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, source);
  }

  function withRoomLock(matchId, operation) {
    const previous = roomQueues.get(matchId) || Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    roomQueues.set(matchId, current);
    return current.finally(() => {
      if (roomQueues.get(matchId) === current) roomQueues.delete(matchId);
    });
  }

  async function persistUnfenced(matchId) {
    const expectedVersion = versions.get(matchId);
    if (!Number.isSafeInteger(expectedVersion)) throw new Error('match-version-unavailable');
    const result = await store.mutate(matchId, expectedVersion, state => {
      replaceState(state, engine.exportState(matchId));
      return { status: engine.get(matchId).status };
    });
    versions.set(matchId, result.version);
    return result;
  }

  async function createAndPersist(uid) {
    const match = engine.create(uid);
    const initial = engine.exportState(match.matchId);
    const saved = await store.create(match.matchId, initial);
    versions.set(match.matchId, saved.version);
    return match;
  }

  async function mutateAndPersist(method, args, matchId) {
    return withRoomLock(matchId, async () => {
      const before = await store.read(matchId);
      if (before.version !== versions.get(matchId)) throw new Error('match-version-conflict');
      try {
        const result = await engine[method](...args);
        await persistUnfenced(matchId);
        return result;
      } catch (error) {
        engine.restoreState(before.state, { replace: true });
        versions.set(matchId, before.version);
        throw error;
      }
    });
  }

  const gatewayEngine = {
    async create(uid) { return createAndPersist(uid); },
    async join(matchId, uid) { return mutateAndPersist('join', [matchId, uid], matchId); },
    async start(matchId, uid) { return mutateAndPersist('start', [matchId, uid], matchId); },
    async submitInput(matchId, uid, packet) {
      return mutateAndPersist('submitInput', [matchId, uid, packet], matchId);
    },
    async disconnect(matchId, uid) {
      return mutateAndPersist('disconnect', [matchId, uid], matchId);
    },
    async reconnect(matchId, uid) {
      return mutateAndPersist('reconnect', [matchId, uid], matchId);
    },
    snapshot(matchId) { return engine.snapshot(matchId); }
  };

  const gateway = createAuthenticatedMatchGateway({ auth, engine: gatewayEngine });
  const transport = createMatchWebSocketServer({
    httpServer, gateway, WebSocketServer, allowedOrigins, maxConnections, heartbeatMs
  });

  const scheduler = createLeasedMatchTickScheduler({
    engine,
    lease,
    ownerId,
    intervalMs,
    onTickError: (error, matchId) => onError(error, { phase: 'tick', matchId }),
    runTick: async (matchId, claim, step) => withRoomLock(matchId, async () => {
      const before = await store.read(matchId);
      if (before.version !== versions.get(matchId)) throw new Error('match-version-conflict');
      try {
        const tickResult = await step();
        const saved = await store.mutateFenced(
          matchId, before.version, ownerId, claim.fencingToken,
          state => {
            replaceState(state, engine.exportState(matchId));
            return { status: engine.get(matchId).status };
          }
        );
        versions.set(matchId, saved.version);
        return tickResult;
      } catch (error) {
        engine.restoreState(before.state);
        versions.set(matchId, before.version);
        throw error;
      }
    })
  });

  async function restoreAllMatches() {
    if (started) throw new Error('restore-must-run-before-start');
    const records = await store.listRecoverable();
    const restored = [];
    for (const record of records) {
      if (versions.has(record.matchId)) continue;
      engine.restoreState(record.state);
      versions.set(record.matchId, record.version);
      restored.push(engine.get(record.matchId));
    }
    return restored;
  }

  async function restoreMatch(matchId) {
    if (started) throw new Error('restore-must-run-before-start');
    if (versions.has(matchId)) throw new Error('match-already-loaded');
    const saved = await store.read(matchId);
    engine.restoreState(saved.state);
    versions.set(matchId, saved.version);
    return engine.get(matchId);
  }

  function start() {
    if (started || closed) return false;
    started = true;
    scheduler.start();
    return true;
  }

  async function stop() {
    if (!started) return false;
    await scheduler.stop();
    transport.close();
    started = false;
    closed = true;
    return true;
  }

  return { gateway, transport, scheduler, store, lease, restoreMatch, restoreAllMatches, start, stop };
}

module.exports = { createMatchRuntime };
