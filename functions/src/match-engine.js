'use strict';

const crypto = require('node:crypto');

const MAX_PLAYERS = 4;
const MAX_INPUT_BYTES = 2048;
const DEFAULT_DISCONNECT_GRACE_MS = 30000;
const INPUT_TYPES = new Set(['move', 'aim', 'fire', 'reload', 'interact']);

function validUid(uid) {
  return typeof uid === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(uid);
}

function finiteUnit(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= -1 && value <= 1;
}

function validInputValue(type, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort().join(',');
  if (type === 'move' || type === 'aim') {
    return keys === 'x,y' && finiteUnit(value.x) && finiteUnit(value.y);
  }
  if (type === 'fire') {
    return keys === 'aimX,aimY' && finiteUnit(value.aimX) && finiteUnit(value.aimY);
  }
  if (type === 'reload') return keys === '';
  if (type === 'interact') {
    return keys === 'targetId' && typeof value.targetId === 'string' &&
      /^[A-Za-z0-9_-]{1,64}$/.test(value.targetId);
  }
  return false;
}

/**
 * Server-owned match coordinator. The injected world adapter must run only in
 * trusted server processes; browser/PeerJS messages are controls, never state.
 */
function createMatchEngine({
  now = Date.now,
  makeId = () => crypto.randomBytes(18).toString('base64url'),
  createWorld,
  applyInput,
  resolveShot,
  advanceWorld = async () => {},
  restoreWorld,
  onVerifiedKill = async () => {},
  disconnectGraceMs = DEFAULT_DISCONNECT_GRACE_MS
} = {}) {
  if (typeof createWorld !== 'function' ||
      typeof applyInput !== 'function' ||
      typeof resolveShot !== 'function') {
    throw new TypeError('createWorld, applyInput e resolveShot são obrigatórios');
  }

  if (!Number.isSafeInteger(disconnectGraceMs) || disconnectGraceMs < 0 || disconnectGraceMs > 300000) {
    throw new TypeError('disconnect-grace-invalido');
  }

  const matches = new Map();

  function publicMatch(match) {
    return {
      matchId: match.id, status: match.status,
      playerUids: [...match.players.keys()],
      connectedUids: [...match.players].filter(([, p]) => p.connected).map(([uid]) => uid),
      startedAt: match.startedAt, endedAt: match.endedAt, tick: match.tick
    };
  }

  function getMatch(matchId) {
    const match = matches.get(matchId);
    if (!match) throw Object.assign(new Error('match-not-found'), { code: 'match-not-found' });
    return match;
  }

  function create(hostUid) {
    if (!validUid(hostUid)) throw new TypeError('uid-inválido');
    const id = makeId();
    if (matches.has(id)) throw new Error('match-id-collision');
    const match = {
      id, status: 'waiting', createdAt: now(), startedAt: null, endedAt: null,
      tick: 0, players: new Map([[hostUid, {
        lastSequence: -1, input: null, connected: true, disconnectedAt: null, forfeited: false
      }]]),
      world: null, kills: new Map(), stepInFlight: null
    };
    matches.set(id, match);
    return publicMatch(match);
  }

  function join(matchId, uid) {
    if (!validUid(uid)) throw new TypeError('uid-inválido');
    const match = getMatch(matchId);
    if (match.status !== 'waiting') throw new Error('match-not-accepting-players');
    if (!match.players.has(uid) && match.players.size >= MAX_PLAYERS) throw new Error('match-full');
    if (!match.players.has(uid)) match.players.set(uid, {
      lastSequence: -1, input: null, connected: true, disconnectedAt: null, forfeited: false
    });
    return publicMatch(match);
  }

  function start(matchId, requesterUid) {
    const match = getMatch(matchId);
    if (requesterUid !== [...match.players.keys()][0]) throw new Error('host-only');
    if (match.status !== 'waiting') throw new Error('invalid-match-state');
    const startedAt = now();
    match.world = createWorld({ matchId, playerUids: [...match.players.keys()], startedAt });
    match.status = 'running';
    match.startedAt = startedAt;
    return publicMatch(match);
  }

  function disconnect(matchId, uid) {
    const match = getMatch(matchId);
    const player = match.players.get(uid);
    if (!player) throw new Error('player-not-in-match');
    if (!player.connected) return { disconnected: true, disconnectedAt: player.disconnectedAt };
    player.connected = false;
    player.disconnectedAt = now();
    player.input = null;
    return { disconnected: true, disconnectedAt: player.disconnectedAt };
  }

  function reconnect(matchId, uid) {
    const match = getMatch(matchId);
    const player = match.players.get(uid);
    if (!player) throw new Error('player-not-in-match');
    if (match.status !== 'running' || player.forfeited) throw new Error('reconnect-expired');
    if (player.connected) return { reconnected: true, tick: match.tick };
    if (now() - player.disconnectedAt > disconnectGraceMs) throw new Error('reconnect-expired');
    player.connected = true;
    player.disconnectedAt = null;
    // Keep the last accepted sequence across reconnects to reject replayed packets.
    player.input = null;
    return { reconnected: true, tick: match.tick };
  }

  function expireDisconnected(match) {
    for (const [uid, player] of match.players) {
      if (player.connected || player.forfeited || player.disconnectedAt === null ||
          now() - player.disconnectedAt <= disconnectGraceMs) continue;
      player.forfeited = true;
      const entity = match.world?.state?.players?.get(uid);
      if (entity) { entity.hp = 0; entity.alive = false; }
    }
  }

  function submitInput(matchId, uid, packet) {
    const match = getMatch(matchId);
    if (match.status !== 'running') throw new Error('match-not-running');
    const player = match.players.get(uid);
    if (!player) throw new Error('player-not-in-match');
    if (!player.connected || player.forfeited) throw new Error('player-disconnected');
    if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
        Buffer.byteLength(JSON.stringify(packet), 'utf8') > MAX_INPUT_BYTES ||
        Object.keys(packet).sort().join(',') !== 'sequence,type,value' ||
        !Number.isSafeInteger(packet.sequence) || packet.sequence <= player.lastSequence ||
        !INPUT_TYPES.has(packet.type) || !validInputValue(packet.type, packet.value)) {
      throw new Error('invalid-input');
    }
    player.lastSequence = packet.sequence;
    player.input = { type: packet.type, value: { ...packet.value } };
    return { accepted: true, sequence: packet.sequence };
  }

  async function runStep(matchId, match) {
    expireDisconnected(match);
    const inputs = [];
    for (const [uid, player] of match.players) {
      if (!player.connected || player.forfeited || !player.input) continue;
      const input = player.input;
      player.input = null;
      const result = await applyInput(match.world, uid, input, { tick: match.tick });
      if (input.type === 'fire') {
        const kill = await resolveShot(match.world, uid, input.value, result, { tick: match.tick });
        if (kill && typeof kill === 'object' && typeof kill.zombieId === 'string' &&
            /^[A-Za-z0-9_-]{1,80}$/.test(kill.zombieId) && !match.kills.has(kill.zombieId)) {
          match.kills.set(kill.zombieId, uid);
          await onVerifiedKill({ matchId, uid, zombieId: kill.zombieId, tick: match.tick });
        }
      }
      inputs.push({ uid, type: input.type });
    }
    await advanceWorld(match.world, { tick: match.tick });
    match.tick += 1;
    return { tick: match.tick, processed: inputs.length };
  }

  function step(matchId) {
    const match = getMatch(matchId);
    if (match.status !== 'running') return Promise.reject(new Error('match-not-running'));
    // A single in-flight tick per room prevents concurrent callers from advancing
    // the same world state concurrently. The next tick must be explicitly requested.
    if (match.stepInFlight) return match.stepInFlight;
    const operation = runStep(matchId, match);
    match.stepInFlight = operation;
    return operation.finally(() => {
      if (match.stepInFlight === operation) match.stepInFlight = null;
    });
  }

  function snapshot(matchId) {
    const match = getMatch(matchId);
    return {
      ...publicMatch(match),
      players: [...match.players].map(([uid, player]) => ({
        uid, connected: player.connected, forfeited: player.forfeited
      })),
      world: match.world && typeof match.world.snapshot === 'function'
        ? match.world.snapshot() : null
    };
  }

  function finish(matchId, requesterUid) {
    const match = getMatch(matchId);
    if (!match.players.has(requesterUid)) throw new Error('player-not-in-match');
    if (match.status !== 'running') throw new Error('invalid-match-state');
    if (match.stepInFlight) throw new Error('tick-in-progress');
    match.status = 'completed';
    match.endedAt = now();
    return { ...publicMatch(match), verifiedKills: match.kills.size };
  }

  function listRunning() {
    return [...matches.values()].filter(match => match.status === 'running').map(publicMatch);
  }

  // Persisted snapshots deliberately exclude transient inputs and in-flight promises.
  function exportState(matchId) {
    const match = getMatch(matchId);
    if (match.stepInFlight) throw new Error('tick-in-progress');
    return {
      schemaVersion: 1,
      id: match.id,
      status: match.status,
      createdAt: match.createdAt,
      startedAt: match.startedAt,
      endedAt: match.endedAt,
      tick: match.tick,
      players: [...match.players].map(([uid, player]) => ({
        uid, lastSequence: player.lastSequence, connected: player.connected,
        disconnectedAt: player.disconnectedAt, forfeited: player.forfeited
      })),
      kills: [...match.kills].map(([zombieId, uid]) => ({ zombieId, uid })),
      world: match.world && typeof match.world.snapshot === 'function'
        ? match.world.snapshot() : null
    };
  }

  function restoreState(record, { replace = false } = {}) {
    if (typeof restoreWorld !== 'function') throw new Error('world-restore-unavailable');
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
        record.schemaVersion !== 1 || typeof record.id !== 'string' ||
        !/^[A-Za-z0-9_-]{16,80}$/.test(record.id) || (matches.has(record.id) && !replace) ||
        !['waiting', 'running', 'completed'].includes(record.status) ||
        !Number.isSafeInteger(record.createdAt) || record.createdAt < 0 ||
        !(record.startedAt === null || Number.isSafeInteger(record.startedAt)) ||
        !(record.endedAt === null || Number.isSafeInteger(record.endedAt)) ||
        !Number.isSafeInteger(record.tick) || record.tick < 0 ||
        !Array.isArray(record.players) || record.players.length < 1 || record.players.length > MAX_PLAYERS ||
        !Array.isArray(record.kills) || !record.world && record.status !== 'waiting') {
      throw new TypeError('match-record-invalid');
    }
    const players = new Map();
    for (const item of record.players) {
      if (!item || !validUid(item.uid) || players.has(item.uid) ||
          !Number.isSafeInteger(item.lastSequence) || item.lastSequence < -1 ||
          typeof item.connected !== 'boolean' || typeof item.forfeited !== 'boolean' ||
          !(item.disconnectedAt === null || Number.isSafeInteger(item.disconnectedAt))) {
        throw new TypeError('match-player-record-invalid');
      }
      players.set(item.uid, {
        lastSequence: item.lastSequence, input: null, connected: item.connected,
        disconnectedAt: item.disconnectedAt, forfeited: item.forfeited
      });
    }
    const kills = new Map();
    for (const item of record.kills) {
      if (!item || typeof item.zombieId !== 'string' ||
          !/^[A-Za-z0-9_-]{1,80}$/.test(item.zombieId) || !players.has(item.uid) ||
          kills.has(item.zombieId)) throw new TypeError('match-kill-record-invalid');
      kills.set(item.zombieId, item.uid);
    }
    const world = record.world === null ? null : restoreWorld({
      matchId: record.id, playerUids: [...players.keys()],
      startedAt: record.startedAt, snapshot: record.world
    });
    if (record.status !== 'waiting' && !world) throw new TypeError('match-world-record-invalid');
    matches.set(record.id, {
      id: record.id, status: record.status, createdAt: record.createdAt,
      startedAt: record.startedAt, endedAt: record.endedAt, tick: record.tick,
      players, world, kills, stepInFlight: null
    });
    return publicMatch(matches.get(record.id));
  }

  return { create, join, start, submitInput, disconnect, reconnect, snapshot, step, finish,
    exportState, restoreState, listRunning, get: (id) => publicMatch(getMatch(id)) };

}

module.exports = { MAX_PLAYERS, MAX_INPUT_BYTES, DEFAULT_DISCONNECT_GRACE_MS, validInputValue, createMatchEngine };
