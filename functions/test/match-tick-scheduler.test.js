'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatchTickScheduler } = require('../src/match-tick-scheduler');

test('scheduler advances every running room and ignores stopped callbacks', async () => {
  let callback;
  let ticks = [];
  let cleared = false;
  const scheduler = createMatchTickScheduler({
    engine: {
      listRunning: () => [{ matchId: 'room_one_12345678' }, { matchId: 'room_two_12345678' }],
      step: async id => { ticks.push(id); }
    },
    setIntervalFn: fn => { callback = fn; return 42; },
    clearIntervalFn: id => { assert.equal(id, 42); cleared = true; }
  });
  assert.equal(scheduler.start(), true);
  assert.equal(scheduler.start(), false);
  callback();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(ticks.sort(), ['room_one_12345678', 'room_two_12345678']);
  assert.equal(await scheduler.stop(), true);
  assert.equal(cleared, true);
  callback();
  await Promise.resolve();
  assert.equal(ticks.length, 2);
});

test('isolates room tick errors and reports the affected room', async () => {
  let callback;
  const errors = [];
  const scheduler = createMatchTickScheduler({
    engine: {
      listRunning: () => [{ matchId: 'room_one_12345678' }, { matchId: 'room_two_12345678' }],
      step: async id => { if (id === 'room_one_12345678') throw new Error('tick-failed'); }
    },
    onTickError: (error, id) => errors.push([error.message, id]),
    setIntervalFn: fn => { callback = fn; return 1; },
    clearIntervalFn: () => {}
  });
  scheduler.start();
  callback();
  await Promise.resolve();
  await Promise.resolve();
  await scheduler.stop();
  assert.deepEqual(errors, [['tick-failed', 'room_one_12345678']]);
});
