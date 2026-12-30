'use strict';

const DEFAULT_TICK_INTERVAL_MS = 50;

/**
 * Drives authoritative rooms independently of client traffic. Each room's
 * engine.step() already serializes concurrent ticks; failures are isolated so
 * one broken room cannot stop the scheduler for every other room.
 */
function createMatchTickScheduler({
  engine,
  intervalMs = DEFAULT_TICK_INTERVAL_MS,
  onTickError = () => {},
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval
} = {}) {
  if (!engine || typeof engine.listRunning !== 'function' ||
      typeof engine.step !== 'function') {
    throw new TypeError('engine com listRunning e step é obrigatório');
  }
  if (!Number.isInteger(intervalMs) || intervalMs < 10 || intervalMs > 1000) {
    throw new TypeError('intervalo-de-tick-inválido');
  }
  if (typeof onTickError !== 'function') throw new TypeError('onTickError inválido');

  let timer = null;
  let cycle = Promise.resolve();
  let stopped = true;

  async function tick() {
    if (stopped) return;
    const rooms = engine.listRunning();
    await Promise.all(rooms.map(async room => {
      try {
        await engine.step(room.matchId);
      } catch (error) {
        onTickError(error, room.matchId);
      }
    }));
  }

  function start() {
    if (!stopped) return false;
    stopped = false;
    timer = setIntervalFn(() => {
      cycle = cycle.then(tick).catch(error => onTickError(error, null));
    }, intervalMs);
    timer?.unref?.();
    return true;
  }

  async function stop() {
    if (stopped) return false;
    stopped = true;
    clearIntervalFn(timer);
    timer = null;
    await cycle;
    return true;
  }

  return { start, stop, get running() { return !stopped; } };
}

module.exports = { DEFAULT_TICK_INTERVAL_MS, createMatchTickScheduler };
