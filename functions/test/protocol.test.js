'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateClientMessage, SequenceGuard } = require('../src/protocol');

const base = { protocol: 1, matchId: 'sala_teste-01', seq: 1 };

test('aceita join, input, ping e leave válidos', () => {
  assert.equal(validateClientMessage({ ...base, type: 'join' }).ok, true);
  assert.equal(validateClientMessage({ ...base, type: 'input', moveX: 0.5, moveY: -1, aim: 0, fire: true }).ok, true);
  assert.equal(validateClientMessage({ ...base, type: 'ping', nonce: 'n-1' }).ok, true);
  assert.equal(validateClientMessage({ ...base, type: 'leave' }).ok, true);
});

test('rejeita pontuação, dano, posição ou recompensa enviados pelo cliente', () => {
  for (const field of ['kills', 'coins', 'damage', 'position', 'reward', 'uid', 'hp']) {
    assert.equal(validateClientMessage({ ...base, type: 'join', [field]: 100 }).code, 'client-authoritative-field');
  }
});

test('rejeita campos extras e tipos de mensagem desconhecidos', () => {
  assert.equal(validateClientMessage({ ...base, type: 'join', admin: true }).code, 'unexpected-field');
  assert.equal(validateClientMessage({ ...base, type: 'teleport' }).code, 'unknown-message-type');
});

test('rejeita valores não finitos e comandos fora dos limites do envelope', () => {
  assert.equal(validateClientMessage({ ...base, type: 'input', moveX: 2, moveY: 0, aim: 0, fire: false }).code, 'input-out-of-range');
  assert.equal(validateClientMessage({ ...base, type: 'input', moveX: 0, moveY: 0, aim: NaN, fire: false }).code, 'invalid-input-value');
  assert.equal(validateClientMessage({ ...base, type: 'input', moveX: 0, moveY: 0, aim: 0, fire: 1 }).code, 'input-out-of-range');
});

test('sequence guard rejeita replay e sequência fora de ordem por conexão', () => {
  const guard = new SequenceGuard();
  assert.equal(guard.accept('c1', 1), true);
  assert.equal(guard.accept('c1', 1), false);
  assert.equal(guard.accept('c1', 3), true);
  assert.equal(guard.accept('c1', 2), false);
  assert.equal(guard.accept('c2', 1), true);
  guard.forget('c1');
  assert.equal(guard.accept('c1', 1), true);
});
