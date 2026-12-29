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
