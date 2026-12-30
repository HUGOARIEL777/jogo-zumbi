'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { bindMatchSocket, MAX_FRAME_BYTES } = require('../src/match-websocket');

class FakeSocket extends EventEmitter {
  constructor() { super(); this.readyState = 1; this.sent = []; this.closed = null; }
  send(value) { this.sent.push(JSON.parse(value)); }
  close(code, reason) { this.closed = { code, reason }; this.readyState = 3; this.emit('close'); }
}

test('serializes messages and forwards authenticated envelopes to gateway', async () => {
  const socket = new FakeSocket();
  const calls = [];
  const gateway = { handle: async value => { calls.push(value); return { ok: true, result: { matchId: 'room-1' } }; } };
  bindMatchSocket(socket, gateway);
  socket.emit('message', Buffer.from(JSON.stringify({ idToken: 'token-valid-123456789', message: { command: 'create' } })));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.equal(socket.sent[0].ok, true);
});

test('rejects malformed envelopes without calling gateway', async () => {
  const socket = new FakeSocket();
  let calls = 0;
  bindMatchSocket(socket, { handle: async () => { calls += 1; return { ok: true }; } });
  socket.emit('message', Buffer.from(JSON.stringify({ uid: 'spoofed', message: { command: 'create' } })));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 0);
  assert.equal(socket.sent[0].code, 'invalid-envelope');
});

test('closes oversized frames', async () => {
  const socket = new FakeSocket();
  bindMatchSocket(socket, { handle: async () => ({ ok: true }) });
  socket.emit('message', Buffer.alloc(MAX_FRAME_BYTES + 1, 65));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(socket.closed.code, 1009);
  assert.equal(socket.sent[0].code, 'frame-too-large');
});

test('applies a per-connection message rate limit', async () => {
  const socket = new FakeSocket();
  let now = 1000;
  bindMatchSocket(socket, { handle: async () => ({ ok: true }) }, { now: () => now, maxMessages: 1 });
  const frame = Buffer.from(JSON.stringify({ idToken: 'token-valid-123456789', message: { command: 'create' } }));
  socket.emit('message', frame);
  socket.emit('message', frame);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(socket.closed.code, 1008);
  assert.equal(socket.sent.some(item => item.code === 'rate-limited'), true);
});

test('does not allow changing Firebase identity on an established socket', async () => {
  const socket = new FakeSocket();
  let identity = 'player_uid_0001';
  const gateway = { handle: async () => ({ ok: true, uid: identity, result: { matchId: 'room-1' } }) };
  bindMatchSocket(socket, gateway);
  const frame = () => Buffer.from(JSON.stringify({
    idToken: 'token-valid-123456789',
    message: { command: 'create' }
  }));
  socket.emit('message', frame());
  await new Promise(resolve => setImmediate(resolve));
  identity = 'player_uid_0002';
  socket.emit('message', frame());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(socket.closed.code, 1008);
  assert.equal(socket.sent.some(item => item.code === 'connection-identity-changed'), true);
});
