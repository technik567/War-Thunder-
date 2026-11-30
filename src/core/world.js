import { COLS, ROWS, CELL } from './data.js';
import { wrapAngle } from './util.js';

/**
 * Позиционные ID объектов. Один и тот же объект всегда получает одинаковый id,
 * поэтому клиент (рендер) и хост (симуляция) не перепутают танки.
 */
export const PLAYER_ID = 1000;
export const BOT_ID_BASE = 100;

export function createWorld(map) {
  return {
    map: buildMap(map),
    tanks: [],
    bullets: [],
    fx: [],
    nextBulletId: 1,
    time: 0,
    stateCollisions: 0
  };
}

export function buildMap(map) {
  const grid = new Uint8Array(COLS * ROWS);
  const cellToMeters = (i, j) => [(i + 0.5 - COLS / 2) * CELL, (j + 0.5 - ROWS / 2) * CELL];
  const add = (x, z) => {
    const i = Math.round(x / CELL + COLS / 2 - 0.5);
    const j = Math.round(z / CELL + ROWS / 2 - 0.5);
    if (i >= 0 && i < COLS && j >= 0 && j < ROWS) grid[j * COLS + i] = 1;
  };

  // Точечные препятствия: деревья, камни, сено.
  for (const p of map.props) {
    if (p.type === 'tree' || p.type === 'palm' || p.type === 'rock' || p.type === 'hay') add(p.x, p.z);
  }
  // Открытые стены (мешки с песком / заборы) — линией клеток без «двойного» счёта.
  for (const w of map.walls || []) {
    const horizontal = w.w >= w.d;
    const length = horizontal ? w.w : w.d;
    const steps = Math.max(2, Math.ceil(length / 1.4));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps - 0.5;
      add(w.x + (horizontal ? w.w * t : 0), w.z + (horizontal ? 0 : w.d * t));
    }
  }
  // Дома — прямоугольником клеток.
  for (const p of map.props) {
    if (p.type !== 'house') continue;
    for (let i = 0; i < COLS; i++) {
      for (let j = 0; j < ROWS; j++) {
        const [mx, mz] = cellToMeters(i, j);
        const dx = mx - p.x;
        const dz = mz - p.z;
        const c = Math.cos(-p.rot);
        const s = Math.sin(-p.rot);
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;
        if (Math.abs(lx) <= p.w / 2 && Math.abs(lz) <= p.d / 2) grid[j * COLS + i] = 1;
      }
    }
  }
  return { grid, map, cols: COLS, rows: ROWS, cell: CELL };
}

export const idx = (m, i, j) => j * m.cols + i;

export function isSolid(m, i, j) {
  if (i < 0 || j < 0 || i >= m.cols || j >= m.rows) return true;
  return m.grid[idx(m, i, j)] === 1;
}

export function isSolidAt(m, x, z) {
  const i = Math.floor((x + (m.cols * m.cell) / 2) / m.cell);
  const j = Math.floor((z + (m.rows * m.cell) / 2) / m.cell);
  if (i < 0 || j < 0 || i >= m.cols || j >= m.rows) return true;
  return m.grid[idx(m, i, j)] === 1;
}

export const cellCenter = (m, i, j) => [
  (i + 0.5) * m.cell - (m.cols * m.cell) / 2,
  (j + 0.5) * m.cell - (m.rows * m.cell) / 2
];

export function worldToCell(m, x, z) {
  const i = Math.floor((x + (m.cols * m.cell) / 2) / m.cell);
  const j = Math.floor((z + (m.rows * m.cell) / 2) / m.cell);
  return [i, j];
}

export const HULL_R = 1.55;
export const TURRET_R = 1.0;

/**
 * Разрешение коллизий корпуса танка с сеткой препятствий.
 * При столкновении скорость гасится — так «упор в дом» не накапливает энергию.
 */
export function resolveCollisions(m, t) {
  let pushed = false;
  for (let iter = 0; iter < 3; iter++) {
    const i0 = Math.floor((t.x - HULL_R + (m.cols * m.cell) / 2) / m.cell);
    const i1 = Math.floor((t.x + HULL_R + (m.cols * m.cell) / 2) / m.cell);
    const j0 = Math.floor((t.z - HULL_R + (m.rows * m.cell) / 2) / m.cell);
    const j1 = Math.floor((t.z + HULL_R + (m.rows * m.cell) / 2) / m.cell);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        let solid;
        if (i < 0 || j < 0 || i >= m.cols || j >= m.rows) solid = true;
        else solid = m.grid[j * m.cols + i] === 1;
        if (!solid) continue;
        const [cx, cz] = cellCenter(m, i, j);
        const hw = m.cell / 2;
        const nx = Math.max(cx - hw, Math.min(t.x, cx + hw));
        const nz = Math.max(cz - hw, Math.min(t.z, cz + hw));
        let dx = t.x - nx;
        let dz = t.z - nz;
        let d = Math.hypot(dx, dz);
        if (d >= HULL_R) continue;
        if (d < 1e-6) {
          // Центр внутри клетки — выталкиваем по минимальной оси.
          dx = t.x - cx;
          dz = t.z - cz;
          if (Math.abs(dx) > Math.abs(dz)) {
            dx = Math.sign(dx) || 1;
            dz = 0;
          } else {
            dz = Math.sign(dz) || 1;
            dx = 0;
          }
          d = 1;
        }
        const pen = HULL_R - d;
        t.x += (dx / d) * pen;
        t.z += (dz / d) * pen;
        pushed = true;
      }
    }
  }
  if (pushed) {
    t.speed *= 0.35;
    t.speed = Math.max(t.speed, -0.5);
  }
  return pushed;
}

export function clearLine(m, ax, az, bx, bz, step = 1.0) {
  const d = Math.hypot(bx - ax, bz - az);
  if (d < step) return true;
  const n = Math.ceil(d / step);
  for (let s = 1; s < n; s++) {
    const t = s / n;
    if (isSolidAt(m, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
  }
  return true;
}

/** Ближайший свободный угол поворота для выталкивания застрявшего танка. */
export function findFreeAngle(m, x, z, startAngle, radius = 2.5) {
  for (let k = 1; k < 16; k++) {
    const a = wrapAngle(startAngle + (k * Math.PI) / 8);
    const px = x + Math.cos(a) * radius;
    const pz = z + Math.sin(a) * radius;
    if (!isSolidAt(m, px, pz) && clearLine(m, x, z, px, pz, 1.2)) return a;
  }
  return wrapAngle(startAngle + Math.PI);
}

export function mapSpawnPoint(m, dx, dz, spread = 4) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const x = dx + (Math.random() - 0.5) * 2 * spread;
    const z = dz + (Math.random() - 0.5) * 2 * spread;
    if (!isSolidAt(m, x, z) && !isSolidAt(m, x + 1.5, z) && !isSolidAt(m, x - 1.5, z) && !isSolidAt(m, x, z + 1.5) && !isSolidAt(m, x, z - 1.5)) {
      return [x, z];
    }
  }
  return [dx, dz];
}
