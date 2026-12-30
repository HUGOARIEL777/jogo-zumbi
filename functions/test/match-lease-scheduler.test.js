'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createLeasedMatchTickScheduler } = require('../src/match-lease-scheduler');

const roomId = 'room_one_12345678';
const ownerId = 'worker_owner_123456';

function harness(overrides = {}) {
  const calls = [];
  const scheduler = createLeasedMatchTickScheduler({
    engine: {
      listRunning: () => [{ matchId: roomId }],
      step: async id => { calls.push(['step', id]); }
    },
    lease: {
      acquire: async (id, owner) => {
        calls.push(['acquire', id, owner]);
        return { acquired: true, fencingToken: 7 };
      },
      release: async (id, owner, token) => {
        calls.push(['release', id, owner, token]);
        return { released: true };
      }
    },
    ownerId,
    ...overrides
  });
  return { scheduler, calls };
}

test('claims and releases a room lease around an authoritative tick', async () => {
  const { scheduler, calls } = harness();
  scheduler.start();
  await scheduler.tick();
  await scheduler.stop();
  assert.deepEqual(calls, [
    ['acquire', roomId, ownerId],
    ['step', roomId],
    ['release', roomId, ownerId, 7]
  ]);
});

test('does not advance a room when another worker owns its lease', async () => {
  const { scheduler, calls } = harness({
    lease: {
      acquire: async () => ({ acquired: false }),
      release: async () => { throw new Error('must-not-release'); }
    }
  });
  scheduler.start();
  await scheduler.tick();
  await scheduler.stop();
  assert.deepEqual(calls, []);
});

test('releases the lease even when the engine tick fails', async () => {
  const { scheduler, calls } = harness({
    engine: {
      listRunning: () => [{ matchId: roomId }],
      step: async () => { throw new Error('tick-failed'); }
    },
    onTickError: (error, id) => calls.push(['error', error.message, id])
  });
  scheduler.start();
  await scheduler.tick();
  await scheduler.stop();
  assert.deepEqual(calls, [
    ['acquire', roomId, ownerId],
    ['error', 'tick-failed', roomId],
    ['release', roomId, ownerId, 7]
  ]);
});

test('validates required lease identity and dependencies', () => {
  assert.throws(() => createLeasedMatchTickScheduler({}), /engine/);
  assert.throws(() => harness({ ownerId: 'short' }), /owner-id-invalid/);
});

test('persists the completed tick while the fencing lease is still held', async () => {
  const { scheduler, calls } = harness({
    onTick: async (id, claim, result) => {
      calls.push(['persist', id, claim.fencingToken, result ?? null]);
    }
  });
  scheduler.start();
  await scheduler.tick();
  await scheduler.stop();
  assert.deepEqual(calls, [
    ['acquire', roomId, ownerId],
    ['step', roomId],
    ['persist', roomId, 7, null],
    ['release', roomId, ownerId, 7]
  ]);
});
