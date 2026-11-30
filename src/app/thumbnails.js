// Мини-превью танков и карт для меню/ангара — рисуются на canvas без картинок.
import { TANKS, COLS, ROWS } from '../core/data.js';

const TAU = Math.PI * 2;

/** Вид сверху на танк в маленький canvas (для карточек ангара). */
export function drawTankThumb(canvas, typeId) {
  const def = TANKS[typeId];
  if (!def) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 116;
  const h = canvas.clientHeight || 84;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const scale = Math.min(w / (def.hull.len + 4.2), h / (def.hull.wid + 2.2)) * 0.95;
  ctx.save();
  ctx.translate(w / 2, h / 2 + 2);
  ctx.rotate(-Math.PI / 2 + 0.28);

  const L = def.hull.len * scale;
  const Wd = def.hull.wid * scale;
  // «Капот» танка смотрит вправо: сдвигаем корпус так, чтобы башня была по центру.
  ctx.translate(-L * 0.06, 0);

  // Тень
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.fillRect(-L / 2 + 2, -Wd / 2 + 4, L, Wd);


  // Гусеницы
  ctx.fillStyle = '#20241a';
  ctx.fillRect(-L / 2, -Wd / 2, L, Wd * 0.25);
  ctx.fillRect(-L / 2, Wd / 2 - Wd * 0.25, L, Wd * 0.25);

  // Корпус
  const g = ctx.createLinearGradient(0, -Wd / 2, 0, Wd / 2);
  g.addColorStop(0, def.palette.light);
  g.addColorStop(0.5, def.palette.body);
  g.addColorStop(1, def.palette.dark);
  ctx.fillStyle = g;
  roundRect(ctx, -L / 2, -Wd * 0.24, L, Wd * 0.48, 3);
  ctx.fill();

  // Ствол и башня
  ctx.save();
  ctx.rotate(0.12);
  ctx.fillStyle = '#2a2e21';
  ctx.fillRect(L * 0.35, -scale * 0.09, L * 0.62, scale * 0.18);
  const tg = ctx.createLinearGradient(0, -Wd / 2, 0, Wd / 2);
  tg.addColorStop(0, def.palette.light);
  tg.addColorStop(0.55, def.palette.body);
  tg.addColorStop(1, def.palette.dark);
  ctx.fillStyle = tg;
  roundRect(ctx, -L * 0.2, -Wd * 0.3, L * 0.5, Wd * 0.6, 4);
  ctx.fill();
  ctx.restore();

  ctx.restore();
}

/** Мини-карта в карточке выбора карты (свободен ли цвет и препятствия). */
export function drawMapThumb(canvas, mapDef, buildMap) {
  const m = buildMap(mapDef);
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 112;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const dune = mapDef.id === 'dunes';
  const town = mapDef.id === 'town';
  const bg = dune ? '#b39b6c' : town ? '#8d8a72' : '#5c7844';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Лёгкий шум земли
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 1 + Math.random() * 2);
  }

  const cw = w / COLS;
  const ch = h / ROWS;
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      if (!m.grid[j * COLS + i]) continue;
      ctx.fillStyle = 'rgba(30,32,22,.8)';
      ctx.fillRect(i * cw, j * ch, cw + 0.4, ch + 0.4);
    }
  }

  // Символ спавна игрока снизу.
  const sx = w * 0.5;
  const sy = h * 0.86;
  ctx.fillStyle = '#7fd6ff';
  ctx.beginPath();
  ctx.moveTo(sx, sy - 5);
  ctx.lineTo(sx - 4, sy + 3);
  ctx.lineTo(sx + 4, sy + 3);
  ctx.closePath();
  ctx.fill();

  // Враги сверху.
  ctx.fillStyle = 'rgba(226,86,63,.9)';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(w * (0.2 + i * 0.2), h * (0.16 + (i % 2) * 0.08), 2.4, 0, TAU);
    ctx.fill();
  }

  // Виньетка, чтобы текст снизу читался.
  const vg = ctx.createLinearGradient(0, h * 0.3, 0, h);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,.65)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, h * 0.3, w, h * 0.7);
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
