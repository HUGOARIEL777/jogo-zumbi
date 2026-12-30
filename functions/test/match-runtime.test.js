'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatchRuntime } = require('../src/match-runtime');

test('runtime valida dependências e owner antes de abrir transporte', () => {
  assert.throws(() => createMatchRuntime({}), /obrigatórios/);
  assert.throws(() => createMatchRuntime({
    firestore: {}, auth: {}, engine: {}, httpServer: {}, WebSocketServer: function () {},
    allowedOrigins: ['https://test.example']
  }), /owner-id-invalid/);
});
