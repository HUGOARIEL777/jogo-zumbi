'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  signKillEvent, validateKillEvent, eventDocumentId, fortalezaMonth, createKillEventHandler
} = require('../src/kill-events');

const secret = 'test-secret-that-is-at-least-32-characters-long';
const now = Date.parse('2026-12-29T23:00:00-03:00');
const event = {
  uid: 'firebaseUid_123456',
  matchId: 'match_abcdefgh',
  eventId: 'event_1234567890abc',
  timestamp: now,
  zombieType: 'walker'
};

test('aceita evento assinado pelo servidor dentro da janela de tempo', () => {
  const signature = signKillEvent(event, secret);
  assert.deepEqual(validateKillEvent(event, signature, secret, now), {
    ok: true, value: event
  });
});

test('rejeita evento sem assinatura ou com assinatura adulterada', () => {
  assert.equal(validateKillEvent(event, '', secret, now).error, 'invalid-signature');
  const changed = { ...event, zombieType: 'boss' };
  assert.equal(validateKillEvent(changed, signKillEvent(event, secret), secret, now).error,
    'invalid-signature');
});

test('rejeita evento expirado, campos extras e identificadores inválidos', () => {
  assert.equal(validateKillEvent(event, signKillEvent(event, secret), secret,
    now + 60_001).error, 'stale-event');
  assert.equal(validateKillEvent({ ...event, kills: 999 },
    signKillEvent(event, secret), secret, now).error, 'unexpected-fields');
  assert.equal(validateKillEvent({ ...event, uid: 'x' },
    signKillEvent({ ...event, uid: 'x' }, secret), secret, now).error, 'invalid-event');
});

test('rejeita segredo ausente ou curto', () => {
  assert.equal(validateKillEvent(event, signKillEvent(event, secret), '', now).error,
    'server-secret-not-configured');
  assert.equal(validateKillEvent(event, signKillEvent(event, secret), 'short', now).status, 503);
});

test('IDs de evento não colidem quando os componentes contêm underscore', () => {
  assert.notEqual(eventDocumentId('a_b', 'c_event_123456'), eventDocumentId('a', 'b_c_event_123456'));
});

test('deriva o mês no fuso de Fortaleza', () => {
  assert.equal(fortalezaMonth(Date.parse('2027-01-01T02:59:59.000Z')), '2026-12');
  assert.equal(fortalezaMonth(Date.parse('2027-01-01T03:00:00.000Z')), '2027-01');
});

function makeResponse() {
  return {
    code: 0,
    body: null,
    headers: {},
    set(name, value) { this.headers[name] = value; return this; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function makeDb() {
  const docs = new Map();
  const increments = [];
  const ref = (key) => ({ key });
  const db = {
    docs,
    increments,
    collection(name) {
      return {
        doc(id) {
          const key = `${name}/${id}`;
          return {
            key,
            collection(child) {
              return {
                doc(childId) { return ref(`${key}/${child}/${childId}`); }
              };
            }
          };
        }
      };
    },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async get(documentRef) {
          return {
            exists: docs.has(documentRef.key),
            data() { return docs.get(documentRef.key); }
          };
        },
        create(documentRef, value) {
          writes.push(() => docs.set(documentRef.key, value));
        },
        set(documentRef, value) {
          writes.push(() => {
            const old = docs.get(documentRef.key) || { kills: 0 };
            const next = { ...old, ...value };
            if (value.kills && value.kills.__increment === true) {
              next.kills = old.kills + value.kills.by;
            }
            docs.set(documentRef.key, next);
            increments.push(documentRef.key);
          });
        }
      };
      const result = await callback(tx);
      writes.forEach((write) => write());
      return result;
    }
  };
  docs.set('partidas-autoritativas/match_abcdefgh', {
    status: 'running', playerUids: ['firebaseUid_123456'], startedAt: new Date(now - 10_000)
  });
  return db;
}

test('grava evento e incremento mensal na mesma transação; reenvio não incrementa', async () => {
  const db = makeDb();
  const handler = createKillEventHandler({
    db, secret, clock: () => now,
    increment: (by) => ({ __increment: true, by })
  });
  const req = {
    method: 'POST', body: event,
    get(name) { return name === 'x-game-signature' ? signKillEvent(event, secret) : undefined; }
  };
  const first = makeResponse();
  const second = makeResponse();
  await handler(req, first);
  await handler(req, second);

  assert.equal(first.code, 201);
  assert.equal(first.body.duplicate, false);
  assert.equal(second.code, 200);
  assert.equal(second.body.duplicate, true);
  assert.equal(db.docs.get(`eventos-abates-verificados/${eventDocumentId(event.matchId, event.eventId)}`).uid, event.uid);
  assert.equal(db.docs.get('estatisticas-mensais/2026-12/jogadores/firebaseUid_123456').kills, 1);
  assert.equal(db.increments.length, 1);
});

test('endpoint rejeita métodos diferentes de POST sem consultar o Firestore', async () => {
  const handler = createKillEventHandler({ db: makeDb(), secret, clock: () => now });
  const response = makeResponse();
  await handler({ method: 'GET', get() {} }, response);
  assert.equal(response.code, 405);
  assert.equal(response.headers.Allow, 'POST');
  assert.deepEqual(response.body, { error: 'method-not-allowed' });
});


test('rejeita evento assinado para UID que não participa da partida', async () => {
  const db = makeDb();
  db.docs.set('partidas-autoritativas/match_abcdefgh', {
    status: 'running', playerUids: ['outroUid_123456'], startedAt: new Date(now - 10_000)
  });
  const handler = createKillEventHandler({
    db, secret, clock: () => now,
    increment: (by) => ({ __increment: true, by })
  });
  const response = makeResponse();
  await handler({
    method: 'POST', body: event,
    get(name) { return name === 'x-game-signature' ? signKillEvent(event, secret) : undefined; }
  }, response);
  assert.equal(response.code, 403);
  assert.deepEqual(response.body, { error: 'player-not-in-active-match' });
  assert.equal(db.increments.length, 0);
});

test('rejeita evento para partida inexistente ou encerrada', async () => {
  const db = makeDb();
  db.docs.set('partidas-autoritativas/match_abcdefgh', {
    status: 'completed', playerUids: ['firebaseUid_123456'], startedAt: new Date(now - 10_000)
  });
  const handler = createKillEventHandler({ db, secret, clock: () => now });
  const response = makeResponse();
  await handler({
    method: 'POST', body: event,
    get(name) { return name === 'x-game-signature' ? signKillEvent(event, secret) : undefined; }
  }, response);
  assert.equal(response.code, 403);
  assert.equal(db.increments.length, 0);
});


test('rejeita evento anterior ao início real da partida', async () => {
  const db = makeDb();
  db.docs.set('partidas-autoritativas/match_abcdefgh', {
    status: 'running', playerUids: ['firebaseUid_123456'], startedAt: new Date(now + 1_000)
  });
  const handler = createKillEventHandler({ db, secret, clock: () => now,
    increment: (by) => ({ __increment: true, by }) });
  const response = makeResponse();
  await handler({ method: 'POST', body: event,
    get(name) { return name === 'x-game-signature' ? signKillEvent(event, secret) : undefined; }
  }, response);
  assert.equal(response.code, 403);
  assert.deepEqual(response.body, { error: 'event-outside-match-window' });
  assert.equal(db.increments.length, 0);
});
