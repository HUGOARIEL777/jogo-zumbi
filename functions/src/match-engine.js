'use strict';

const crypto = require('node:crypto');

const MAX_PLAYERS = 4;
const MAX_INPUT_BYTES = 2048;
const INPUT_TYPES = new Set(['move', 'aim', 'fire', 'reload', 'interact']);

function validUid(uid) {
  return typeof uid === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(uid);
}

/**
 * Server-owned match coordinator.
 *
 * The browser may submit controls only. It cannot submit damage, zombie HP,
 * kills, rewards, or player coordinates as authoritative state. The injected
 * world adapter is deliberately server-side and is responsible for simulation,
 * collision, weapon cooldown/ammo, and line-of-sight.
 */
function createMatchEngine({
  now = Date.now,
  makeId = () => crypto.randomBytes(18).toString('base64url'),
  createWorld,
  applyInput,
  resolveShot,
  onVerifiedKill = async () => {}
} = {}) {
  if (typeof createWorld !== 'function' ||
      typeof applyInput !== 'function' ||
      typeof resolveShot !== 'function') {
    throw new TypeError('createWorld, applyInput e resolveShot são obrigatórios');
  }

  const matches = new Map();

  function publicMatch(match) {
    return {
      matchId: match.id,
      status: match.status,
      playerUids: [...match.players.keys()],
      startedAt: match.startedAt,
      endedAt: match.endedAt,
      tick: match.tick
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
      tick: 0, players: new Map([[hostUid, { lastSequence: -1, input: null }]]),
      world: null, kills: new Map()
    };
    matches.set(id, match);
    return publicMatch(match);
  }

  function join(matchId, uid) {
    if (!validUid(uid)) throw new TypeError('uid-inválido');
    const match = getMatch(matchId);
    if (match.status !== 'waiting') throw new Error('match-not-accepting-players');
    if (!match.players.has(uid) && match.players.size >= MAX_PLAYERS) {
      throw new Error('match-full');
    }
    if (!match.players.has(uid)) match.players.set(uid, { lastSequence: -1, input: null });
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

  function submitInput(matchId, uid, packet) {
    const match = getMatch(matchId);
    if (match.status !== 'running') throw new Error('match-not-running');
    const player = match.players.get(uid);
    if (!player) throw new Error('player-not-in-match');
    if (!packet || typeof packet !== 'object' || Array.isArray(packet) ||
        Buffer.byteLength(JSON.stringify(packet), 'utf8') > MAX_INPUT_BYTES ||
        Object.keys(packet).sort().join(',') !== 'sequence,type,value' ||
        !Number.isSafeInteger(packet.sequence) || packet.sequence <= player.lastSequence ||
        !INPUT_TYPES.has(packet.type)) {
      throw new Error('invalid-input');
    }
    player.lastSequence = packet.sequence;
    player.input = { type: packet.type, value: packet.value };
    return { accepted: true, sequence: packet.sequence };
  }

  async function step(matchId) {
    const match = getMatch(matchId);
    if (match.status !== 'running') throw new Error('match-not-running');
    const inputs = [];
    for (const [uid, player] of match.players) {
      if (!player.input) continue;
      const input = player.input;
      player.input = null;
      const result = await applyInput(match.world, uid, input, { tick: match.tick });
      if (input.type === 'fire') {
        const kill = await resolveShot(match.world, uid, input.value, result, { tick: match.tick });
        if (kill && typeof kill === 'object' && kill.zombieId &&
            !match.kills.has(kill.zombieId)) {
          match.kills.set(kill.zombieId, uid);
          await onVerifiedKill({ matchId, uid, zombieId: kill.zombieId, tick: match.tick });
        }
      }
      inputs.push({ uid, type: input.type });
    }
    match.tick += 1;
    return { tick: match.tick, processed: inputs.length };
  }

  function finish(matchId, requesterUid) {
    const match = getMatch(matchId);
    if (!match.players.has(requesterUid)) throw new Error('player-not-in-match');
    if (match.status !== 'running') throw new Error('invalid-match-state');
    match.status = 'completed';
    match.endedAt = now();
    return { ...publicMatch(match), verifiedKills: match.kills.size };
  }

  return { create, join, start, submitInput, step, finish, get: (id) => publicMatch(getMatch(id)) };
}

module.exports = { MAX_PLAYERS, MAX_INPUT_BYTES, createMatchEngine };
