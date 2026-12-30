'use strict';

const { createZombieWorld } = require('./zombie-world');

const DEFAULT_WEAPON = Object.freeze({
  magazineSize: 12,
  damage: 100,
  range: 8,
  fireIntervalTicks: 8,
  playerSpeedPerCommand: 0.12,
  zombieRadius: 0.32,
  zombieSpeed: 1.2,
  zombieAttackRange: 0.65,
  zombieAttackDamage: 10,
  zombieAttackCooldownTicks: 20,
  zombieStepSeconds: 0.05
});

function createCombatAdapter({ grid, playerSpawns, zombieSpawns, weapon = {} } = {}) {
  if (!Array.isArray(playerSpawns) || !Array.isArray(zombieSpawns)) {
    throw new TypeError('spawns-inválidos');
  }
  const config = { ...DEFAULT_WEAPON, ...weapon };
  for (const [key, value] of Object.entries(config)) {
    if (!Number.isFinite(value) || value <= 0) throw new TypeError('arma-inválida');
    if (key === 'magazineSize' || key === 'fireIntervalTicks') {
      if (!Number.isInteger(value)) throw new TypeError('arma-inválida');
    }
  }

  function createWorld({ playerUids }) {
    if (playerUids.length !== playerSpawns.length) {
      throw new Error('spawn-de-jogador-indisponível');
    }
    const world = createZombieWorld({
      grid,
      players: playerUids.map((uid, i) => ({ uid, ...playerSpawns[i], hp: 100 })),
      zombies: zombieSpawns.map((z, i) => ({
        ...z, id: z.id || `zombie_${i + 1}`, hp: z.hp ?? config.damage,
        speed: z.speed ?? config.zombieSpeed,
        attackCooldown: z.attackCooldown ?? 0, alive: true,
        nextAttackTick: 0
      }))
    });
    world.combat = {
      players: new Map(playerUids.map(uid => [uid, {
        ammo: config.magazineSize, lastFireTick: -config.fireIntervalTicks
      }]))
    };
    return world;
  }

  async function applyInput(world, uid, input, { tick }) {
    const player = world.state.players.get(uid);
    const weaponState = world.combat.players.get(uid);
    if (!player || !weaponState || !player.alive) throw new Error('jogador-indisponível');

    if (input.type === 'move') {
      world.move(player,
        input.value.x * config.playerSpeedPerCommand,
        input.value.y * config.playerSpeedPerCommand
      );
    } else if (input.type === 'reload') {
      weaponState.ammo = config.magazineSize;
    }
    return { tick, ammo: weaponState.ammo };
  }

  function resolveShot(world, uid, aim, _result, { tick }) {
    const player = world.state.players.get(uid);
    const weaponState = world.combat.players.get(uid);
    if (!player || !weaponState || !player.alive) return null;
    if (weaponState.ammo <= 0 || tick - weaponState.lastFireTick < config.fireIntervalTicks) return null;

    weaponState.ammo -= 1;
    weaponState.lastFireTick = tick;
    const length = Math.hypot(aim.aimX, aim.aimY);
    if (length < 0.0001) return null;
    const dx = aim.aimX / length, dy = aim.aimY / length;
    const steps = Math.ceil(config.range / 0.05);

    for (let i = 1; i <= steps; i++) {
      const distance = i * 0.05;
      const x = player.x + dx * distance;
      const y = player.y + dy * distance;
      if (world.state.grid[y | 0]?.[x | 0] !== '.') return null;
      for (const zombie of world.state.zombies.values()) {
        if (zombie.alive === false || zombie.hp <= 0) continue;
        if (Math.hypot(zombie.x - x, zombie.y - y) <= config.zombieRadius) {
          zombie.hp = Math.max(0, zombie.hp - config.damage);
          if (zombie.hp === 0) {
            zombie.alive = false;
            return { zombieId: zombie.id };
          }
          return null;
        }
      }
    }
    return null;
  }

  function advanceWorld(world, { tick }) {
    const players = [...world.state.players.values()].filter(p => p.alive && p.hp > 0);
    if (!players.length) return { tick, attacks: 0, livingZombies: 0 };

    const field = world.distanceField(players);
    let attacks = 0;
    for (const zombie of world.state.zombies.values()) {
      if (zombie.alive === false || zombie.hp <= 0) continue;
      world.moveZombieToward(zombie.id, field, config.zombieStepSeconds);
      const target = players
        .filter(p => Math.hypot(p.x - zombie.x, p.y - zombie.y) <= config.zombieAttackRange)
        .sort((a, b) => Math.hypot(a.x - zombie.x, a.y - zombie.y) -
          Math.hypot(b.x - zombie.x, b.y - zombie.y) || a.uid.localeCompare(b.uid))[0];
      if (target && tick >= zombie.nextAttackTick) {
        target.hp = Math.max(0, target.hp - config.zombieAttackDamage);
        if (target.hp === 0) target.alive = false;
        zombie.nextAttackTick = tick + config.zombieAttackCooldownTicks;
        attacks += 1;
      }
    }
    world.advanceTick();
    return {
      tick, attacks,
      livingZombies: [...world.state.zombies.values()].filter(z => z.alive !== false && z.hp > 0).length
    };
  }

  return { createWorld, applyInput, resolveShot, advanceWorld };
}

module.exports = { DEFAULT_WEAPON, createCombatAdapter };
