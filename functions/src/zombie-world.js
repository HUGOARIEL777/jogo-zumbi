'use strict';

// Núcleo determinístico extraído das regras de colisão e navegação do jogo.
// Não depende de DOM, Canvas, relógio ou Math.random. O servidor fornece a grade
// e controla os estados; o cliente recebe apenas snapshots.
function validateGrid(grid) {
  if (!Array.isArray(grid) || grid.length < 3 || grid.length > 128) {
    throw new TypeError('grade-inválida');
  }
  const width = grid[0]?.length;
  if (!Number.isInteger(width) || width < 3 || width > 128 ||
      grid.some(row => !Array.isArray(row) || row.length !== width ||
        row.some(cell => typeof cell !== 'string' || cell.length !== 1))) {
    throw new TypeError('grade-inválida');
  }
  return { width, height: grid.length };
}

function createZombieWorld({ grid, players = [], zombies = [] } = {}) {
  const { width, height } = validateGrid(grid);
  const state = {
    grid: grid.map(row => [...row]),
    players: new Map(),
    zombies: new Map(),
    tick: 0
  };

  const validPoint = o => o && Number.isFinite(o.x) && Number.isFinite(o.y) &&
    o.x >= 0 && o.y >= 0 && o.x < width && o.y < height;
  const blocked = (x, y) => {
    const row = state.grid[y | 0];
    return !row || row[x | 0] !== '.';
  };

  for (const p of players) {
    if (!p || typeof p.uid !== 'string' || !p.uid || !validPoint(p) ||
        state.players.has(p.uid)) throw new TypeError('jogador-inválido');
    state.players.set(p.uid, { uid: p.uid, x: p.x, y: p.y, hp: p.hp ?? 100, alive: true });
  }
  for (const z of zombies) {
    if (!z || typeof z.id !== 'string' || !z.id || !validPoint(z) ||
        state.zombies.has(z.id)) throw new TypeError('zumbi-inválido');
    state.zombies.set(z.id, {
      id: z.id, kind: z.kind ?? 'c', x: z.x, y: z.y,
      hp: z.hp, speed: z.speed ?? 0, attackCooldown: z.attackCooldown ?? 0,
      alive: z.alive !== false, nextAttackTick: z.nextAttackTick ?? 0
    });
  }

  function move(entity, dx, dy, radius = 0.2) {
    if (![dx, dy, radius].every(Number.isFinite) || radius < 0 || radius > 0.49) {
      throw new TypeError('movimento-inválido');
    }
    let movedX = false, movedY = false;
    if (!blocked(entity.x + dx + Math.sign(dx) * radius, entity.y)) {
      entity.x += dx; movedX = dx !== 0;
    }
    if (!blocked(entity.x, entity.y + dy + Math.sign(dy) * radius)) {
      entity.y += dy; movedY = dy !== 0;
    }
    return { x: entity.x, y: entity.y, movedX, movedY };
  }

  // Distância em passos pela grade, reproduzindo o BFS usado pelo flow() do jogo.
  function distanceField(targets) {
    const field = Array.from({ length: height }, () => Array(width).fill(999));
    const queue = [];
    for (const target of targets) {
      if (!validPoint(target) || target.alive === false) continue;
      const x = target.x | 0, y = target.y | 0;
      if (field[y][x] !== 0) { field[y][x] = 0; queue.push([x, y]); }
    }
    for (let i = 0; i < queue.length; i++) {
      const [x, y] = queue[i], next = field[y][x] + 1;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height ||
            blocked(nx + 0.5, ny + 0.5) || field[ny][nx] <= next) continue;
        field[ny][nx] = next;
        queue.push([nx, ny]);
      }
    }
    return field;
  }

  function moveZombieToward(zombieId, field, dt) {
    const zombie = state.zombies.get(zombieId);
    if (!zombie) throw new Error('zumbi-inexistente');
    if (!Number.isFinite(dt) || dt < 0 || dt > 0.05 ||
        !Array.isArray(field) || field.length !== height) {
      throw new TypeError('passo-inválido');
    }
    const cx = zombie.x | 0, cy = zombie.y | 0;
    let gx = zombie.x, gy = zombie.y;
    const current = field[cy]?.[cx] ?? 999;
    if (current > 1.2) {
      let best = current;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const value = field[cy + dy]?.[cx + dx] ?? 999;
        if (value < best) {
          best = value; gx = cx + dx + 0.5; gy = cy + dy + 0.5;
        }
      }
    }
    const angle = Math.atan2(gy - zombie.y, gx - zombie.x);
    const distance = zombie.speed * dt;
    return move(zombie, Math.cos(angle) * distance, Math.sin(angle) * distance);
  }

  function snapshot() {
    return {
      tick: state.tick,
      players: [...state.players.values()].map(p => ({ ...p })),
      zombies: [...state.zombies.values()].map(z => ({ ...z }))
    };
  }

  return { state, move, distanceField, moveZombieToward, snapshot,
    advanceTick() { state.tick += 1; return state.tick; } };
}

module.exports = { validateGrid, createZombieWorld };
