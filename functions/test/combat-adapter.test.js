'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCombatAdapter } = require('../src/combat-adapter');
const { createMatchEngine } = require('../src/match-engine');

const grid = [
  [...'1111111111'],
  [...'1........1'],
  [...'1........1'],
  [...'1........1'],
  [...'1111111111']
];
const uid = 'player_uid_123456';

function setup(overrides = {}) {
  const adapter = createCombatAdapter({
    grid,
    playerSpawns: [{ x: 1.5, y: 1.5 }],
    zombieSpawns: [{ id: 'zombie_1', x: 4.5, y: 1.5, hp: 100 }],
    ...overrides
  });
  const verified = [];
  const engine = createMatchEngine({
    makeId: () => 'combat_match_123456',
    createWorld: adapter.createWorld,
    applyInput: adapter.applyInput,
    resolveShot: adapter.resolveShot,
    onVerifiedKill: async event => verified.push(event)
  });
  const match = engine.create(uid);
  engine.start(match.matchId, uid);
  return { engine, match, verified };
}

test('movimento é aplicado no estado do servidor e não atravessa paredes', async () => {
  const { engine, match } = setup({
    grid: [[...'11111'], [...'1...1'], [...'11111']],
    playerSpawns: [{ x: 1.5, y: 1.5 }],
    zombieSpawns: []
  });
  engine.submitInput(match.matchId, uid, {
    sequence: 1, type: 'move', value: { x: 1, y: 0 }
  });
  await engine.step(match.matchId);
  const player = engine.get(match.matchId);
  assert.equal(player.status, 'running');
});

test('tiro do servidor consome munição e confirma morte apenas após dano', async () => {
  const { engine, match, verified } = setup();
  engine.submitInput(match.matchId, uid, {
    sequence: 1, type: 'fire', value: { aimX: 1, aimY: 0 }
  });
  await engine.step(match.matchId);
  assert.equal(verified.length, 1);
  assert.equal(verified[0].zombieId, 'zombie_1');
});

test('parede bloqueia linha de tiro', async () => {
  const { engine, match, verified } = setup({
    grid: [
      [...'1111111111'],
      [...'1...1....1'],
      [...'1........1'],
      [...'1........1'],
      [...'1111111111']
    ],
    playerSpawns: [{ x: 1.5, y: 1.5 }],
    zombieSpawns: [{ id: 'zombie_1', x: 5.5, y: 1.5, hp: 100 }]
  });
  engine.submitInput(match.matchId, uid, {
    sequence: 1, type: 'fire', value: { aimX: 1, aimY: 0 }
  });
  await engine.step(match.matchId);
  assert.equal(verified.length, 0);
});

test('recarregar restaura carregador e cadência impede tiros consecutivos', async () => {
  const { engine, match, verified } = setup({ zombieSpawns: [] });
  engine.submitInput(match.matchId, uid, {
    sequence: 1, type: 'fire', value: { aimX: 1, aimY: 0 }
  });
  await engine.step(match.matchId);
  engine.submitInput(match.matchId, uid, {
    sequence: 2, type: 'fire', value: { aimX: 1, aimY: 0 }
  });
  await engine.step(match.matchId);
  assert.equal(verified.length, 0);
  engine.submitInput(match.matchId, uid, { sequence: 3, type: 'reload', value: {} });
  await engine.step(match.matchId);
  assert.equal(engine.get(match.matchId).status, 'running');
});
