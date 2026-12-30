'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthenticatedMatchGateway } = require('../src/match-gateway');

const uid = 'player_uid_12345678';

function setup() {
  const calls = [];
  const auth = {
    verifyIdToken: async (token, checkRevoked) => {
      calls.push({ token, checkRevoked });
      if (token === 'revoked-or-invalid-token') throw new Error('invalid-token');
      return { uid };
    }
  };
  const engine = {
    create: (id) => ({ matchId: 'room_123', host: id }),
    join: (room, id) => ({ room, uid: id }),
    start: (room, id) => ({ room, host: id, status: 'running' }),
    submitInput: (room, id, packet) => ({ room, uid: id, packet }),
    snapshot: (room) => ({ room }),
    disconnect: (room, id) => ({ room, uid: id, disconnected: true }),
    reconnect: (room, id) => ({ room, uid: id, reconnected: true })
  };
  return { gateway: createAuthenticatedMatchGateway({ auth, engine }), calls };
}

test('identidade do jogador vem do token Firebase verificado, não da mensagem', async () => {
  const { gateway, calls } = setup();
  const result = await gateway.handle({
    idToken: 'a-valid-looking-firebase-id-token',
    message: { command: 'create' }
  });
  assert.deepEqual(result, { ok: true, uid, result: { matchId: 'room_123', host: uid } });
  assert.deepEqual(calls, [{ token: 'a-valid-looking-firebase-id-token', checkRevoked: true }]);
});

test('rejeita token inválido ou revogado antes de chamar o motor', async () => {
  const { gateway } = setup();
  assert.deepEqual(await gateway.handle({
    idToken: 'revoked-or-invalid-token',
    message: { command: 'create' }
  }), { ok: false, code: 'unauthenticated' });
  assert.deepEqual(await gateway.handle({
    idToken: '',
    message: { command: 'create' }
  }), { ok: false, code: 'unauthenticated' });
});

test('não aceita UID enviado pelo cliente nem campos extras', async () => {
  const { gateway } = setup();
  assert.deepEqual(await gateway.handle({
    idToken: 'a-valid-looking-firebase-id-token',
    message: { command: 'create', uid: 'attacker_uid_123456' }
  }), { ok: false, code: 'invalid-message' });
});

test('encaminha comandos permitidos usando UID autenticado', async () => {
  const { gateway } = setup();
  const idToken = 'a-valid-looking-firebase-id-token';
  const matchId = 'room_123';
  const packet = { sequence: 1, type: 'move', value: { x: 1, y: 0 } };
  assert.deepEqual(await gateway.handle({ idToken, message: { command: 'join', matchId } }),
    { ok: true, uid, result: { room: matchId, uid } });
  assert.deepEqual(await gateway.handle({ idToken, message: { command: 'input', matchId, packet } }),
    { ok: true, uid, result: { room: matchId, uid, packet } });
  assert.deepEqual(await gateway.handle({ idToken, message: { command: 'reconnect', matchId } }),
    { ok: true, uid, result: { room: matchId, uid, reconnected: true } });
});

test('normaliza erros do motor sem expor detalhes do token', async () => {
  const auth = { verifyIdToken: async () => ({ uid }) };
  const engine = { create: () => { throw new Error('match-id-collision'); } };
  const gateway = createAuthenticatedMatchGateway({ auth, engine });
  assert.deepEqual(await gateway.handle({
    idToken: 'a-valid-looking-firebase-id-token',
    message: { command: 'create' }
  }), { ok: false, code: 'match-id-collision' });
});


test('aguarda operações assíncronas do runtime antes de responder ao WebSocket', async () => {
  const expected = { matchId: 'persisted_room_123', status: 'waiting' };
  const auth = { verifyIdToken: async () => ({ uid }) };
  const engine = {
    create: async (id) => {
      await Promise.resolve();
      assert.equal(id, uid);
      return expected;
    }
  };
  const gateway = createAuthenticatedMatchGateway({ auth, engine });
  assert.deepEqual(await gateway.handle({
    idToken: 'a-valid-looking-firebase-id-token',
    message: { command: 'create' }
  }), { ok: true, uid, result: expected });
});

test('converte rejeição assíncrona do runtime em erro de protocolo', async () => {
  const auth = { verifyIdToken: async () => ({ uid }) };
  const engine = { create: async () => { throw new Error('match-version-conflict'); } };
  const gateway = createAuthenticatedMatchGateway({ auth, engine });
  assert.deepEqual(await gateway.handle({
    idToken: 'a-valid-looking-firebase-id-token',
    message: { command: 'create' }
  }), { ok: false, code: 'match-version-conflict' });
});
