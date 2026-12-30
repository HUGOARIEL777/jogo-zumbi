'use strict';

const DEFAULT_TICK_INTERVAL_MS = 50;

/**
 * Scheduler that claims a short Firestore lease before advancing each room.
 * The lease is held only for the duration of one tick and released in finally.
 * The match store must still enforce optimistic version checks; this wrapper
 * does not make an unfenced store write safe by itself.
 */
function createLeasedMatchTickScheduler({
  engine,
  lease,
  ownerId,
  intervalMs = DEFAULT_TICK_INTERVAL_MS,
  onTickError = () => {},
  onTick = async () => {},
  runTick = async (matchId, claim, step) => {
    const result = await step();
    await onTick(matchId, claim, result);
    return result;
  },
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval
} = {}) {
  if (!engine || typeof engine.listRunning !== 'function' || typeof engine.step !== 'function') {
    throw new TypeError('engine com listRunning e step é obrigatório');
  }
  if (!lease || typeof lease.acquire !== 'function' || typeof lease.release !== 'function') {
    throw new TypeError('lease com acquire e release é obrigatório');
  }
  if (typeof ownerId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(ownerId)) {
    throw new TypeError('owner-id-invalid');
  }
  if (!Number.isInteger(intervalMs) || intervalMs < 10 || intervalMs > 1000) {
    throw new TypeError('intervalo-de-tick-inválido');
  }
  if (typeof onTickError !== 'function') throw new TypeError('onTickError inválido');
  if (typeof onTick !== 'function') throw new TypeError('onTick inválido');
  if (typeof runTick !== 'function') throw new TypeError('runTick inválido');

  let timer = null;
  let cycle = Promise.resolve();
  let stopped = true;

  async function tick() {
    if (stopped) return;
    const rooms = engine.listRunning();
    await Promise.all(rooms.map(async room => {
      let claim;
      try {
        claim = await lease.acquire(room.matchId, ownerId);
        if (!claim?.acquired) return;
        await runTick(room.matchId, claim, () => engine.step(room.matchId));
      } catch (error) {
        onTickError(error, room.matchId);
      } finally {
        if (claim?.acquired) {
          try {
            await lease.release(room.matchId, ownerId, claim.fencingToken);
          } catch (error) {
            onTickError(error, room.matchId);
          }
        }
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

  return { start, stop, tick, get running() { return !stopped; } };
}

module.exports = { DEFAULT_TICK_INTERVAL_MS, createLeasedMatchTickScheduler };
