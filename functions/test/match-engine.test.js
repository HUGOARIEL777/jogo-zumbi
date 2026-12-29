'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatchEngine } = require('../src/match-engine');

function setup() {
  let time = 1000;
  const worlds = [];
  const verified = [];
  const engine = createMatchEngine({
    now: () => time,
    makeId: () => 'match_authority_123456',
    createWorld: (meta) => {
      const world = { meta, shots: 0 };
      worlds.push(world);
      return world;
    },
    applyInput: (world, uid, input) => ({ uid, input }),
    resolveShot: (world, uid, shot) => {
      world.shots += 1;
      // Resolver do servidor decide se houve morte; packet do cliente não informa kills.
      return world.nextKill ? { zombieId: world.nextKill } : null;
    },
    onVerifiedKill: async (event) => verified.push(event)
  });
  return { engine, worlds, verified, advance: () => { time += 50; } };
}

const host = 'host_uid_12345678';
const guest = 'guest_uid_12345678';

test('cria sala, admite até quatro jogadores e só host inicia', () => {
  const { engine, worlds } = setup();
  const created = engine.create(host);
  assert.equal(created.status, 'waiting');
  engine.join(created.matchId, guest);
  assert.throws(() => engine.start(created.matchId, guest), /host-only/);
  const started = engine.start(created.matchId, host);
  assert.equal(started.status, 'running');
  assert.equal(worlds[0].meta.playerUids.length, 2);
  assert.equal(worlds[0].meta.startedAt, started.startedAt);
});

test('não aceita input de não participante, sequência repetida nem campo de kills', () => {
  const { engine } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  assert.throws(() => engine.submitInput(match.matchId, guest,
    { sequence: 1, type: 'move', value: { x: 1 } }), /player-not-in-match/);
  assert.throws(() => engine.submitInput(match.matchId, host,
    { sequence: 1, type: 'move', value: { x: 1 }, kills: 900 }), /invalid-input/);
  engine.submitInput(match.matchId, host, { sequence: 1, type: 'move', value: { x: 1 } });
  assert.throws(() => engine.submitInput(match.matchId, host,
    { sequence: 1, type: 'move', value: { x: 0 } }), /invalid-input/);
});

test('abates vêm somente do resolver do servidor e o mesmo zombie não pontua duas vezes', async () => {
  const { engine, verified, worlds } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  worlds[0].nextKill = 'zombie-1'; // resultado calculado pelo mundo autoritativo
  engine.submitInput(match.matchId, host, {
    sequence: 1, type: 'fire', value: { aimX: 0, aimY: 0 }
  });
  await engine.step(match.matchId);
  engine.submitInput(match.matchId, host, {
    sequence: 2, type: 'fire', value: { aimX: 0, aimY: 0 }
  });
  await engine.step(match.matchId);
  assert.equal(verified.length, 1);
  assert.equal(verified[0].uid, host);
  assert.equal(engine.finish(match.matchId, host).verifiedKills, 1);
});

test('partida encerrada não aceita novos inputs nem ticks', async () => {
  const { engine } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  engine.finish(match.matchId, host);
  assert.throws(() => engine.submitInput(match.matchId, host,
    { sequence: 1, type: 'move', value: {} }), /match-not-running/);
  await assert.rejects(engine.step(match.matchId), /match-not-running/);
});
