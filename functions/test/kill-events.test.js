'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  signKillEvent, validateKillEvent, fortalezaMonth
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

test('deriva o mês no fuso de Fortaleza', () => {
  assert.equal(fortalezaMonth(Date.parse('2027-01-01T02:59:59.000Z')), '2026-12');
  assert.equal(fortalezaMonth(Date.parse('2027-01-01T03:00:00.000Z')), '2027-01');
});


test('grava evento e incremento mensal na mesma transação; reenvio não incrementa', async () => {
  const docs = new Map();
  let increments = 0;
  const statWrites = [];
  const db = {
    collection(name) {
      return {
        doc(id) {
          return {
            collection(sub) {
              return {
                doc(uid) {
                  const key = `${name}/${id}/${sub}/${uid}`;
                  return {
                    key,
                    async get() { return { exists: docs.has(key) }; }
                  };
                }
              };
            },
            async get() { return { exists: docs.has(`${name}/${id}`) }; }
          };
        }
      };
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) { return { exists: docs.has(ref.key || 'eventos-abates-verificados/' + event.eventId) }; },
        create(ref, value) { docs.set(ref.key || 'eventos-abates-verificados/' + event.eventId, value); },
        set(ref, value) { increments += 1; statWrites.push(value); }
      };
      return fn(tx);
    }
  };
  const { createKillEventHandler } = require('../src/kill-events');
  const req = {
    method: 'POST', body: event,
    get(name) { return name === 'x-game-signature' ? signKillEvent(event, secret) : undefined; }
  };
  const responses = [];
  const makeRes = () => ({
    set() { return this; },
    status(code) { this.code = code; return this; },
    json(value) { responses.push({ code: this.code, value }); return this; }
  });
  const handler = createKillEventHandler({ db, secret, clock: () => now });
  await handler(req, makeRes());
  await handler(req, makeRes());
  assert.equal(responses[0].code, 201);
  assert.equal(responses[1].code, 200);
  assert.equal(responses[1].value.duplicate, true);
  assert.equal(increments, 1);
  assert.equal(statWrites.length, 1);
});
