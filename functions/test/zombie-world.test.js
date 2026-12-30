'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createZombieWorld, validateGrid } = require('../src/zombie-world');

const grid = [
  [...'1111111'],
  [...'1.....1'],
  [...'1..1..1'],
  [...'1.....1'],
  [...'1111111']
];

test('valida grade retangular e rejeita dimensões inconsistentes', () => {
  assert.deepEqual(validateGrid(grid), { width: 7, height: 5 });
  assert.throws(() => validateGrid([['.'], ['.', '.']]), /grade-inválida/);
});

test('movimento respeita colisão e separa eixos', () => {
  const world = createZombieWorld({ grid, players: [{ uid: 'player_123', x: 2.5, y: 2.5 }] });
  const player = world.state.players.get('player_123');
  const beforeY = player.y;
  world.move(player, 1, 0);
  assert.equal(player.x, 2.5); // parede em x=3
  assert.equal(player.y, beforeY);
  world.move(player, 0, -0.5);
  assert.equal(player.y, 2);
});

test('campo de distância encontra caminho e não atravessa parede', () => {
  const world = createZombieWorld({
    grid, players: [{ uid: 'player_123', x: 5.5, y: 2.5 }],
    zombies: [{ id: 'zombie_1', x: 1.5, y: 2.5, speed: 1 }]
  });
  const field = world.distanceField([...world.state.players.values()]);
  assert.equal(field[2][5], 0);
  assert.ok(field[2][1] > 0);
  assert.equal(field[2][3], 999); // bloco sólido
});

test('zumbi se move em passo limitado e snapshot não expõe referências mutáveis', () => {
  const world = createZombieWorld({
    grid, players: [{ uid: 'player_123', x: 5.5, y: 1.5 }],
    zombies: [{ id: 'zombie_1', x: 1.5, y: 1.5, speed: 1 }]
  });
  const field = world.distanceField([...world.state.players.values()]);
  const z = world.state.zombies.get('zombie_1');
  const oldX = z.x;
  world.moveZombieToward(z.id, field, 0.05);
  assert.ok(z.x > oldX);
  const snap = world.snapshot();
  snap.zombies[0].x = 999;
  assert.notEqual(z.x, 999);
  assert.equal(world.advanceTick(), 1);
});

test('rejeita passo fora do limite e IDs duplicados', () => {
  assert.throws(() => createZombieWorld({
    grid, zombies: [{ id: 'same', x: 1.5, y: 1.5 }, { id: 'same', x: 2.5, y: 1.5 }]
  }), /zumbi-inválido/);
  const world = createZombieWorld({ grid });
  assert.throws(() => world.moveZombieToward('missing', [], 0.01), /zumbi-inexistente/);
});
