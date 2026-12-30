'use strict';

const { createZombieWorld } = require('./zombie-world');

const MATCH_STATE_SCHEMA_VERSION = 1;
const MAX_ENTITIES = 10000;

function encodeWorld(world) {
  const state = world?.state;
  if (!state || !Array.isArray(state.grid) ||
      !(state.players instanceof Map) || !(state.zombies instanceof Map) ||
      !Number.isSafeInteger(state.tick) || state.tick < 0) {
    throw new TypeError('world-state-invalid');
  }
  if (state.players.size + state.zombies.size > MAX_ENTITIES) {
    throw new RangeError('world-too-large');
  }
  return {
    schemaVersion: MATCH_STATE_SCHEMA_VERSION,
    tick: state.tick,
    grid: state.grid.map(row => [...row]),
    players: [...state.players.values()].map(player => ({ ...player })),
    zombies: [...state.zombies.values()].map(zombie => ({ ...zombie }))
  };
}

function decodeWorld(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      record.schemaVersion !== MATCH_STATE_SCHEMA_VERSION ||
      !Number.isSafeInteger(record.tick) || record.tick < 0 ||
      !Array.isArray(record.players) || !Array.isArray(record.zombies) ||
      record.players.length + record.zombies.length > MAX_ENTITIES) {
    throw new TypeError('world-record-invalid');
  }
  const world = createZombieWorld({
    grid: record.grid,
    players: record.players,
    zombies: record.zombies
  });
  world.state.tick = record.tick;
  return world;
}

module.exports = { MATCH_STATE_SCHEMA_VERSION, MAX_ENTITIES, encodeWorld, decodeWorld };
