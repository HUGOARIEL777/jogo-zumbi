'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createZombieWorld } = require('../src/zombie-world');
const { encodeWorld, decodeWorld } = require('../src/match-state-codec');

const grid = [
  [...'11111'],
  [...'1...1'],
  [...'1...1'],
  [...'11111']
];

test('codec preserva grade, entidades, campos e tick de mundo', () => {
  const original = createZombieWorld({
    grid,
    players: [{ uid: 'player_123', x: 1.5, y: 1.5, hp: 73 }],
    zombies: [{ id: 'zombie_1', kind: 'runner', x: 2.5, y: 1.5,
      hp: 40, speed: 2, attackCooldown: 3, alive: true, nextAttackTick: 8 }]
  });
  original.advanceTick();
  original.advanceTick();

  const saved = encodeWorld(original);
  assert.equal(JSON.stringify(saved).includes('{}'), false);
  const restored = decodeWorld(JSON.parse(JSON.stringify(saved)));

  assert.equal(restored.state.tick, 2);
  assert.deepEqual(restored.snapshot(), original.snapshot());
  assert.deepEqual(restored.state.grid, grid);
  assert.ok(restored.state.players instanceof Map);
  assert.ok(restored.state.zombies instanceof Map);
});

test('codec rejeita versões, ticks e entidades inválidos', () => {
  assert.throws(() => decodeWorld({ schemaVersion: 99 }), /world-record-invalid/);
  assert.throws(() => decodeWorld({
    schemaVersion: 1, tick: -1, grid, players: [], zombies: []
  }), /world-record-invalid/);
  assert.throws(() => decodeWorld({
    schemaVersion: 1, tick: 0, grid, players: [{ uid: 'bad' }], zombies: []
  }), /jogador-inválido/);
  assert.throws(() => encodeWorld({ state: { grid, players: [], zombies: [], tick: 0 } }),
    /world-state-invalid/);
});
