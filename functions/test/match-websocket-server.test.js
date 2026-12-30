'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createMatchWebSocketServer } = require('../src/match-websocket-server');

class FakeWss extends EventEmitter {
  constructor(options) { super(); this.options = options; this.clients = new Set(); this.closed = false; }
  handleUpgrade(request, socket, head, callback) {
    const ws = new EventEmitter();
    ws.isAlive = true;
    ws.sent = [];
    ws.send = value => ws.sent.push(value);
    ws.close = () => { ws.readyState = 3; ws.emit('close'); };
    ws.ping = () => {};
    ws.terminate = () => { ws.terminated = true; };
    this.clients.add(ws);
    callback(ws);
  }
  close() { this.closed = true; }
}

test('requires explicit HTTPS origin allowlist', () => {
  const httpServer = new EventEmitter();
  assert.throws(() => createMatchWebSocketServer({
    httpServer, gateway: { handle() {} }, WebSocketServer: FakeWss, allowedOrigins: ['http://localhost']
  }), /allowedOrigins/);
});

test('rejects untrusted origin and configures bounded WebSocket frames', () => {
  const httpServer = new EventEmitter();
  const host = createMatchWebSocketServer({
    httpServer, gateway: { handle: async () => ({ ok: true }) },
    WebSocketServer: FakeWss, allowedOrigins: ['https://game.example']
  });
  const rejected = { headers: { origin: 'https://evil.example' } };
  let destroyed = false;
  httpServer.emit('upgrade', rejected, { write: value => { assert.match(value, /403/); }, destroy: () => { destroyed = true; } }, Buffer.alloc(0));
  assert.equal(destroyed, true);
  assert.equal(host.wss.options.maxPayload, 8192);
  assert.equal(host.wss.options.perMessageDeflate, false);
  host.close();
  assert.equal(host.wss.closed, true);
});

test('accepts allowlisted origin and enforces connection cap', () => {
  const httpServer = new EventEmitter();
  const host = createMatchWebSocketServer({
    httpServer, gateway: { handle: async () => ({ ok: true }) },
    WebSocketServer: FakeWss, allowedOrigins: ['https://game.example'], maxConnections: 1
  });
  const request = { headers: { origin: 'https://game.example' } };
  const socket = { write: () => {}, destroy: () => {} };
  httpServer.emit('upgrade', request, socket, Buffer.alloc(0));
  let overloaded = false;
  httpServer.emit('upgrade', request, { write: value => { assert.match(value, /503/); }, destroy: () => { overloaded = true; } }, Buffer.alloc(0));
  assert.equal(overloaded, true);
  assert.equal(host.wss.clients.size, 1);
  host.close();
});
