'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatchEngine } = require('../src/match-engine');

function setup(overrides = {}) {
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
    applyInput: async (world, uid, input) => ({ uid, input }),
    resolveShot: (world) => {
      world.shots += 1;
      return world.nextKill ? { zombieId: world.nextKill } : null;
    },
    onVerifiedKill: async (event) => verified.push(event),
    ...overrides
  });
  return { engine, worlds, verified, advance: () => { time += 50; } };
}

const host = 'host_uid_12345678';
const guest = 'guest_uid_12345678';
const move = (sequence, x = 1, y = 0) => ({ sequence, type: 'move', value: { x, y } });
const fire = (sequence) => ({ sequence, type: 'fire', value: { aimX: 0, aimY: 0 } });

test('cria sala, admite jogadores e só host inicia', () => {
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

test('rejeita input de não participante, sequência repetida e campos extras', () => {
  const { engine } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  assert.throws(() => engine.submitInput(match.matchId, guest, move(1)), /player-not-in-match/);
  assert.throws(() => engine.submitInput(match.matchId, host, { ...move(1), kills: 900 }), /invalid-input/);
  engine.submitInput(match.matchId, host, move(1));
  assert.throws(() => engine.submitInput(match.matchId, host, move(1, 0)), /invalid-input/);
});

test('valida limites de controles e rejeita valores não finitos ou formas inesperadas', () => {
  const { engine } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  assert.throws(() => engine.submitInput(match.matchId, host, move(1, 99, 0)), /invalid-input/);
  assert.throws(() => engine.submitInput(match.matchId, host, move(2, NaN, 0)), /invalid-input/);
  assert.throws(() => engine.submitInput(match.matchId, host, {
    sequence: 3, type: 'fire', value: { aimX: 0, aimY: 0, damage: 999 }
  }), /invalid-input/);
});

test('abates vêm somente do resolver do servidor e o mesmo zombie não pontua duas vezes', async () => {
  const { engine, verified, worlds } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  worlds[0].nextKill = 'zombie-1';
  engine.submitInput(match.matchId, host, fire(1));
  await engine.step(match.matchId);
  engine.submitInput(match.matchId, host, fire(2));
  await engine.step(match.matchId);
  assert.equal(verified.length, 1);
  assert.equal(verified[0].uid, host);
  assert.equal(engine.finish(match.matchId, host).verifiedKills, 1);
});

test('serializa chamadas simultâneas de tick e processa o input apenas uma vez', async () => {
  let release;
  let calls = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const { engine } = setup({
    applyInput: async () => { calls += 1; await gate; return {}; }
  });
  const match = engine.create(host);
  engine.start(match.matchId, host);
  engine.submitInput(match.matchId, host, move(1));
  const first = engine.step(match.matchId);
  const second = engine.step(match.matchId);
  assert.equal(calls, 1);
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a, b);
  assert.equal(calls, 1);
  assert.equal(engine.get(match.matchId).tick, 1);
});

test('não permite finalizar enquanto um tick está em andamento', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const { engine } = setup({ applyInput: async () => { await gate; return {}; } });
  const match = engine.create(host);
  engine.start(match.matchId, host);
  engine.submitInput(match.matchId, host, move(1));
  const pending = engine.step(match.matchId);
  assert.throws(() => engine.finish(match.matchId, host), /tick-in-progress/);
  release();
  await pending;
  assert.equal(engine.finish(match.matchId, host).status, 'completed');
});

test('partida encerrada não aceita novos inputs nem ticks', async () => {
  const { engine } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  engine.finish(match.matchId, host);
  assert.throws(() => engine.submitInput(match.matchId, host, move(1)), /match-not-running/);
  await assert.rejects(engine.step(match.matchId), /match-not-running/);
});


test('snapshot entrega estado serializável sem referências mutáveis do motor', () => {
  const { engine } = setup({
    createWorld: () => ({ snapshot: () => ({ players: [{ uid: host, x: 1 }] }) })
  });
  const match = engine.create(host);
  engine.start(match.matchId, host);
  const snap = engine.snapshot(match.matchId);
  assert.equal(snap.status, 'running');
  assert.deepEqual(snap.world.players, [{ uid: host, x: 1 }]);
  snap.world.players[0].x = 999;
  assert.equal(engine.snapshot(match.matchId).world.players[0].x, 1);
});

test('desconexão pausa inputs e permite reconectar dentro da janela', () => {
  const { engine, advance } = setup();
  const match = engine.create(host);
  engine.start(match.matchId, host);
  engine.submitInput(match.matchId, host, move(7));
  engine.disconnect(match.matchId, host);
  assert.throws(() => engine.submitInput(match.matchId, host, move(8)), /player-disconnected/);
  assert.deepEqual(engine.reconnect(match.matchId, host), { reconnected: true, tick: 0 });
  assert.throws(() => engine.submitInput(match.matchId, host, move(7)), /invalid-input/);
  assert.equal(engine.snapshot(match.matchId).players[0].connected, true);
});

test('desconexão expirada marca jogador como desistente e remove vida no mundo', async () => {
  let time = 1000;
  const { engine } = setup({
    now: () => time,
    disconnectGraceMs: 100,
    createWorld: () => ({
      state: { players: new Map([[host, { uid: host, hp: 100, alive: true }]]) },
      snapshot() { return { players: [...this.state.players.values()].map(p => ({ ...p })) }; }
    }),
    applyInput: async () => ({}),
    resolveShot: () => null
  });
  const match = engine.create(host);
  engine.start(match.matchId, host);
  engine.disconnect(match.matchId, host);
  time += 101;
  await engine.step(match.matchId);
  const snap = engine.snapshot(match.matchId);
  assert.equal(snap.players[0].forfeited, true);
  assert.equal(snap.world.players[0].alive, false);
  assert.throws(() => engine.reconnect(match.matchId, host), /reconnect-expired/);
});


test('exporta estado recuperável sem inputs transitórios e restaura a partida', () => {
  const makeWorld = meta => ({
    meta,
    snapshot() { return { tick: 4, marker: 'world-state' }; }
  });
  const first = setup({ createWorld: makeWorld });
  const match = first.engine.create(host);
  first.engine.join(match.matchId, guest);
  first.engine.start(match.matchId, host);
  first.engine.submitInput(match.matchId, host, move(3));
  const saved = first.engine.exportState(match.matchId);
  assert.equal(saved.schemaVersion, 1);
  assert.equal(saved.world.marker, 'world-state');
  assert.equal(saved.players[0].lastSequence, 3);
  assert.equal(Object.hasOwn(saved.players[0], 'input'), false);

  const second = setup({
    createWorld: makeWorld,
    restoreWorld: ({ matchId, playerUids, startedAt, snapshot }) => ({
      meta: { matchId, playerUids, startedAt }, snapshot: () => ({ ...snapshot })
    })
  });
  const restored = second.engine.restoreState(saved);
  assert.equal(restored.matchId, match.matchId);
  assert.equal(restored.status, 'running');
  assert.deepEqual(second.engine.snapshot(match.matchId).world, saved.world);
  assert.throws(() => second.engine.restoreState(saved), /match-record-invalid/);
  assert.throws(() => second.engine.submitInput(match.matchId, host, move(3)), /invalid-input/);
});

test('exportação de estado não ocorre durante tick em andamento', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { engine } = setup({ applyInput: async () => { await gate; return {}; } });
  const match = engine.create(host);
  engine.start(match.matchId, host);
  engine.submitInput(match.matchId, host, move(1));
  const pending = engine.step(match.matchId);
  assert.throws(() => engine.exportState(match.matchId), /tick-in-progress/);
  release();
  await pending;
});


test('restaura snapshot sobre a sala já carregada após falha de persistência', async () => {
  const makeWorld = meta => ({
    meta,
    snapshot() { return { tick: this.meta.tick ?? 0 }; }
  });
  const { engine } = setup({
    createWorld: makeWorld,
    restoreWorld: ({ matchId, playerUids, startedAt, snapshot }) => ({
      meta: { matchId, playerUids, startedAt, tick: snapshot.tick },
      snapshot() { return { tick: this.meta.tick }; }
    })
  });
  const match = engine.create(host);
  engine.start(match.matchId, host);
  const saved = engine.exportState(match.matchId);
  await engine.step(match.matchId);
  assert.equal(engine.get(match.matchId).tick, 1);
  engine.restoreState(saved, { replace: true });
  assert.equal(engine.get(match.matchId).tick, 0);
});
