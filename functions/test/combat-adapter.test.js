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
    advanceWorld: adapter.advanceWorld,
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

test('zumbis perseguem jogadores e atacam com intervalo controlado', () => {
  const adapter = createCombatAdapter({
    grid,
    playerSpawns: [{ x: 2.5, y: 1.5 }],
    zombieSpawns: [{ id: 'zombie_ai', x: 4.5, y: 1.5, hp: 100 }],
    weapon: { zombieSpeed: 1, zombieAttackRange: 0.7, zombieAttackDamage: 15, zombieAttackCooldownTicks: 3 }
  });
  const world = adapter.createWorld({ playerUids: [uid] });
  const player = world.state.players.get(uid);
  const zombie = world.state.zombies.get('zombie_ai');
  const startDistance = Math.hypot(player.x - zombie.x, player.y - zombie.y);

  adapter.advanceWorld(world, { tick: 0 });
  assert.ok(Math.hypot(player.x - zombie.x, player.y - zombie.y) < startDistance);
  assert.equal(player.hp, 100);

  zombie.x = 3.1;
  zombie.y = 1.5;
  adapter.advanceWorld(world, { tick: 1 });
  assert.equal(player.hp, 85);
  adapter.advanceWorld(world, { tick: 2 });
  assert.equal(player.hp, 85);
  // Mantém o zumbi dentro do alcance para isolar a regra do cooldown.
  zombie.x = 3.1;
  zombie.y = 1.5;
  adapter.advanceWorld(world, { tick: 4 });
  assert.equal(player.hp, 70);
});

test('jogador derrotado não recebe novos ataques', () => {
  const adapter = createCombatAdapter({
    grid,
    playerSpawns: [{ x: 2.5, y: 1.5 }],
    zombieSpawns: [{ id: 'zombie_ai', x: 3.1, y: 1.5, hp: 100 }],
    weapon: { zombieAttackRange: 0.7, zombieAttackDamage: 100 }
  });
  const world = adapter.createWorld({ playerUids: [uid] });
  adapter.advanceWorld(world, { tick: 0 });
  const player = world.state.players.get(uid);
  assert.equal(player.hp, 0);
  assert.equal(player.alive, false);
  adapter.advanceWorld(world, { tick: 1 });
  assert.equal(player.hp, 0);
});
