// 2D-рендер боя: карта, танки, снаряды, эффекты, прицел.
// Всё рисуется примитивами — так игра грузится мгновенно и работает офлайн.
import { COLS, ROWS, CELL } from '../core/data.js';
import { clamp, damp } from '../core/util.js';

const TAU = Math.PI * 2;

export class Renderer {
  constructor(canvas, minimap) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.mini = minimap;
    this.mctx = minimap ? minimap.getContext('2d') : null;
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.cam = { x: 0, y: 0, zoom: 16, shake: 0, angle: 0 };
    this.targetZoom = 16;
    this.zoomFactor = 1;
    this.tankScreens = new Map(); // id -> {x, y}
    this.aim = { x: 0, y: 0, worldX: 0, worldZ: 0 };
    this.hitMarker = 0;
    this.time = 0;
    this.mapDef = null;
    this.noise = null;
    this.ground = '#55703f';
    this.ground2 = '#4a6437';
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
  }

  resize() {
    const rect = (this.canvas.parentElement || this.canvas).getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2.2);
    this.dpr = dpr;
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx = this.canvas.getContext('2d', { alpha: false });
  }

  _buildPattern() {
    // Небольшой «шум» для травы — рисуем один раз в offscreen-канвас.
    if (this.noise) return;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = this.ground;
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 500; i++) {
      const x = Math.random() * 128;
      const y = Math.random() * 128;
      const a = Math.random() * 0.1;
      g.fillStyle = Math.random() > 0.5 ? `rgba(255,255,220,${a})` : `rgba(20,40,10,${a})`;
      g.fillRect(x, y, 2 + Math.random() * 3, 1 + Math.random() * 2);
    }
    this.noise = c;
  }

  setMap(mapDef) {
    this.mapDef = mapDef;
    const dune = mapDef.id === 'dunes';
    const town = mapDef.id === 'town';
    this.ground = dune ? '#b09a6c' : town ? '#8d8a72' : '#55703f';
    this.ground2 = dune ? '#a08a5c' : town ? '#7e7b65' : '#4a6437';
    this.noise = null;
    this._buildPattern();
  }

  worldToScreen(x, z) {
    return [
      (x - this.cam.x) * this.cam.zoom + this.w / 2,
      (z - this.cam.y) * this.cam.zoom + this.h / 2
    ];
  }

  screenToWorld(sx, sy) {
    return [
      (sx - this.w / 2) / this.cam.zoom + this.cam.x,
      (sy - this.h / 2) / this.cam.zoom + this.cam.y
    ];
  }

  /** Дым/вспышки двигают камеру. */
  shake(power = 0.35) {
    this.cam.shake = Math.max(this.cam.shake, power);
  }

  /**
   * Кадр.
   * @param {object} battle
   * @param {{playerX:number,playerZ:number,aimX:number,aimY:number,zoomed:boolean,dt:number}} view
   */
  draw(battle, view) {
    const { ctx, w, h, dpr } = this;
    this.time += view.dt;
    const player = battle.player;

    // --- Камера ---
    // Смотрим чуть вперёд по направлению ствола, чтобы видеть цель.
    const lead = 4.2 + (view.zoomed ? 2.5 : 0);
    const lookX = Math.cos(player.turretAngle) * lead;
    const lookZ = Math.sin(player.turretAngle) * lead;
    const zoomBase = view.zoomed ? 24 : 17;
    // Зум зависит от размеров экрана: на маленьком экране нужно больше обзора.
    const fit = clamp(Math.min(w, h) / 420, 0.72, 1.35);
    this.cam.zoom = damp(this.cam.zoom, zoomBase * fit, 6, view.dt);
    this.cam.x = damp(this.cam.x, player.x + lookX, 7, view.dt);
    this.cam.y = damp(this.cam.y, player.z + lookZ, 7, view.dt);
    if (this.cam.shake > 0) {
      this.cam.x += (Math.random() - 0.5) * this.cam.shake;
      this.cam.y += (Math.random() - 0.5) * this.cam.shake;
      this.cam.shake *= 0.86;
      if (this.cam.shake < 0.02) this.cam.shake = 0;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = this.ground2;
    ctx.fillRect(0, 0, w, h);

    // --- Земля ---
    const pat = ctx.createPattern(this.noise, 'repeat');
    ctx.save();
    const scale = this.cam.zoom / 16;
    ctx.translate(w / 2 - this.cam.x * this.cam.zoom, h / 2 - this.cam.y * this.cam.zoom);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(this.cam.x - w / 2 / this.cam.zoom - 1, this.cam.y - h / 2 / this.cam.zoom - 1, w / this.cam.zoom + 2, h / this.cam.zoom + 2);
    }
    ctx.restore();

    // Декоративные пятна травы (не коллизии).
    this._drawPatches(ctx);

    // --- Карта и объекты рисуются в мировых координатах ---
    this._drawGrid(ctx);
    this._drawProps(ctx, battle);

    // --- Танки ---
    this.tankScreens.clear();
    const sorted = [...battle.world.tanks].sort((a, b) => a.z - b.z);
    for (const t of sorted) {
      if (!t.alive) continue;
      this._drawTank(ctx, t);
    }

    // --- Снаряды и эффекты ---
    this._drawBullets(ctx, battle.world);
    this._drawFx(ctx, battle.world);

    // --- Прицел ---
    this._drawCrosshair(ctx, battle, view);

    // --- Миникарта (не каждый кадр: она меняется медленно) ---
    this._miniT = (this._miniT || 0) + view.dt;
    if (this._miniT > 0.12) {
      this._miniT = 0;
      this._drawMinimap(battle);
    }
  }

  _drawPatches(ctx) {
    const { w, h } = this;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 0.09;
    ctx.fillStyle = '#1f3314';
    for (let i = 0; i < 26; i++) {
      const x = ((i * 137.5) % w) + Math.sin(i) * 40;
      const y = ((i * 91.7) % h) + Math.cos(i * 1.7) * 30;
      ctx.beginPath();
      ctx.ellipse(x, y, 30 + (i % 5) * 14, 18 + (i % 3) * 10, i, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawGrid(ctx) {
    const { w, h, dpr } = this;
    const z = this.cam.zoom;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = 'rgba(0,0,0,0.06)';
    ctx.lineWidth = 1;
    const startX = Math.floor(this.cam.x - w / 2 / z);
    const endX = Math.ceil(this.cam.x + w / 2 / z);
    const startZ = Math.floor(this.cam.y - h / 2 / z);
    const endZ = Math.ceil(this.cam.y + h / 2 / z);
    ctx.beginPath();
    for (let x = startX; x <= endX; x += 8) {
      const sx = (x - this.cam.x) * z + w / 2;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    for (let zz = startZ; zz <= endZ; zz += 8) {
      const sy = (zz - this.cam.y) * z + h / 2;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawProps(ctx, battle) {
    const z = this.cam.zoom;
    const { w: W, h: H } = this;
    const walls = this.mapDef ? this.mapDef.walls || [] : [];
    for (const w of walls) {
      const sx = (w.x - this.cam.x) * z + W / 2;
      const sy = (w.z - this.cam.y) * z + H / 2;
      if (sx < -160 || sy < -160 || sx > W + 160 || sy > H + 160) continue;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(z, z);
      this._drawSandbags(ctx, w);
      ctx.restore();
    }
    const props = this.mapDef ? this.mapDef.props : [];
    for (const p of props) {
      const sx = (p.x - this.cam.x) * z + W / 2;
      const sy = (p.z - this.cam.y) * z + H / 2;
      if (sx < -120 || sy < -120 || sx > W + 120 || sy > H + 120) continue;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(z, z);
      if (p.type === 'house') this._drawHouse(ctx, p);
      else if (p.type === 'tree') this._drawTree(ctx, p);
      else if (p.type === 'palm') this._drawPalm(ctx, p);
      else if (p.type === 'rock') this._drawRock(ctx, p);
      else if (p.type === 'hay') this._drawHay(ctx, p);
      else if (p.type === 'crate') this._drawCrate(ctx, p);
      ctx.restore();
    }
  }

  _drawSandbags(ctx, w) {
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fillRect(-w.w / 2 + 0.2, -w.d / 2 + 0.28, w.w, w.d);
    ctx.fillStyle = '#b3a074';
    ctx.fillRect(-w.w / 2, -w.d / 2, w.w, w.d);
    ctx.strokeStyle = 'rgba(90,75,45,.45)';
    ctx.lineWidth = 0.06;
    const horiz = w.w >= w.d;
    const len = horiz ? w.w : w.d;
    for (let t = -len / 2; t < len / 2; t += 0.55) {
      ctx.beginPath();
      if (horiz) {
        ctx.moveTo(t, -w.d / 2);
        ctx.lineTo(t, w.d / 2);
      } else {
        ctx.moveTo(-w.w / 2, t);
        ctx.lineTo(w.w / 2, t);
      }
      ctx.stroke();
    }
  }

  _drawHouse(ctx, p) {
    const w = p.w;
    const d = p.d;
    ctx.rotate(p.rot);
    // Тень
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.fillRect(-w / 2 + 0.35, -d / 2 + 0.55, w, d);
    // Стены
    ctx.fillStyle = '#8a6f52';
    ctx.fillRect(-w / 2, -d / 2, w, d);
    // Крыша
    const g = ctx.createLinearGradient(0, -d / 2, 0, d / 2);
    g.addColorStop(0, p.fallen ? '#5c3a2c' : '#9a4b34');
    g.addColorStop(1, p.fallen ? '#3f281f' : '#70301f');
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2 + 0.12, -d / 2 + 0.12, w - 0.24, d - 0.24);
    // Конёк
    ctx.strokeStyle = 'rgba(0,0,0,.25)';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 0.12, 0);
    ctx.lineTo(w / 2 - 0.12, 0);
    ctx.stroke();
    // Разрушенное здание — пролом.
    if (p.fallen) {
      ctx.fillStyle = 'rgba(30,25,18,.55)';
      ctx.beginPath();
      ctx.ellipse(w * 0.12, -d * 0.1, w * 0.22, d * 0.2, 0.3, 0, TAU);
      ctx.fill();
    }
    // Окна.
    ctx.fillStyle = 'rgba(20,26,18,.55)';
    for (const wx of [-0.28, 0.28]) {
      for (const wz of [-0.22, 0.22]) {
        ctx.fillRect(w * wx - 0.28, d * wz - 0.18, 0.56, 0.36);
      }
    }
  }

  _drawTree(ctx, p) {
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath();
    ctx.ellipse(0.5, 0.8, 2.1, 1.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#3d2e1e';
    ctx.fillRect(-0.16, -0.4, 0.32, 0.9);
    ctx.fillStyle = '#2f4a23';
    ctx.beginPath(); ctx.arc(0, 0, 1.9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3d5e2c';
    ctx.beginPath(); ctx.arc(-0.45, -0.5, 1.35, 0, TAU); ctx.fill();
    ctx.fillStyle = '#4d7236';
    ctx.beginPath(); ctx.arc(-0.7, -0.85, 0.8, 0, TAU); ctx.fill();
  }

  _drawPalm(ctx, p) {
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath();
    ctx.ellipse(0.6, 0.7, 1.7, 1.2, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#5d4a2c';
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    ctx.moveTo(0, 0.6);
    ctx.lineTo(0, -0.2);
    ctx.stroke();
    ctx.fillStyle = '#3f6b2f';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(1.15, 0, 1.15, 0.26, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawRock(ctx, p) {
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    ctx.beginPath();
    ctx.ellipse(0.45, 0.6, p.r, p.r * 0.8, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#7d7466';
    ctx.beginPath();
    ctx.ellipse(0, 0, p.r, p.r * 0.82, 0.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#958b7b';
    ctx.beginPath();
    ctx.ellipse(-p.r * 0.25, -p.r * 0.25, p.r * 0.6, p.r * 0.45, 0.3, 0, TAU);
    ctx.fill();
  }

  _drawHay(ctx, p) {
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fillRect(-p.w / 2 + 0.3, -p.d / 2 + 0.4, p.w, p.d);
    ctx.fillStyle = '#b98f42';
    ctx.fillRect(-p.w / 2, -p.d / 2, p.w, p.d);
    ctx.strokeStyle = 'rgba(90,60,20,.5)';
    ctx.lineWidth = 0.06;
    for (let x = -p.w / 2 + 0.35; x < p.w / 2; x += 0.45) {
      ctx.beginPath();
      ctx.moveTo(x, -p.d / 2);
      ctx.lineTo(x, p.d / 2);
      ctx.stroke();
    }
  }

  _drawCrate(ctx, p) {
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fillRect(-p.w / 2 + 0.25, -p.d / 2 + 0.35, p.w, p.d);
    ctx.fillStyle = '#6e5a38';
    ctx.fillRect(-p.w / 2, -p.d / 2, p.w, p.d);
    ctx.strokeStyle = 'rgba(30,22,10,.6)';
    ctx.lineWidth = 0.08;
    ctx.strokeRect(-p.w / 2 + 0.1, -p.d / 2 + 0.1, p.w - 0.2, p.d - 0.2);
    ctx.beginPath();
    ctx.moveTo(-p.w / 2, -p.d / 2);
    ctx.lineTo(p.w / 2, p.d / 2);
    ctx.moveTo(p.w / 2, -p.d / 2);
    ctx.lineTo(-p.w / 2, p.d / 2);
    ctx.stroke();
  }

  _drawTank(ctx, t) {
    const z = this.cam.zoom;
    const [sx, sy] = this.worldToScreen(t.x, t.z);
    this.tankScreens.set(t.id, { x: sx, y: sy });
    const def = t.def;
    const hullL = def.hull.len;
    const hullW = def.hull.wid;

    ctx.save();
    ctx.translate(sx, sy);

    // Тень
    ctx.save();
    ctx.rotate(t.angle);
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    ctx.fillRect(-(hullL / 2) * z + 3, -(hullW / 2) * z + 5, hullL * z, hullW * z);
    ctx.restore();

    // Гусеницы (в локальных координатах корпуса).
    ctx.save();
    ctx.rotate(t.angle);
    const L = hullL * z;
    const Wd = hullW * z;
    ctx.fillStyle = '#20241a';
    ctx.fillRect(-L / 2, -Wd / 2, L, Wd * 0.24);
    ctx.fillRect(-L / 2, Wd / 2 - Wd * 0.24, L, Wd * 0.24);
    // Траки
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.lineWidth = Math.max(1, z * 0.06);
    const trackOff = (this.time * Math.abs(t.speed) * 1.6) % (z * 0.32);
    for (let x = -L / 2 - trackOff; x < L / 2; x += z * 0.32) {
      ctx.beginPath();
      ctx.moveTo(x, -Wd / 2);
      ctx.lineTo(x, -Wd / 2 + Wd * 0.24);
      ctx.moveTo(x, Wd / 2 - Wd * 0.24);
      ctx.lineTo(x, Wd / 2);
      ctx.stroke();
    }
    // Корпус
    const pal = def.palette;
    const grad = ctx.createLinearGradient(0, -Wd / 2, 0, Wd / 2);
    grad.addColorStop(0, pal.light);
    grad.addColorStop(0.45, pal.body);
    grad.addColorStop(1, pal.dark);
    ctx.fillStyle = grad;
    this._roundRect(ctx, -L / 2 + z * 0.06, -Wd / 2 + Wd * 0.22, L - z * 0.12, Wd * 0.56, Math.min(z * 0.2, 6));
    ctx.fill();
    // Носовое бронирование
    ctx.fillStyle = pal.dark;
    ctx.beginPath();
    ctx.moveTo(L / 2 - z * 0.12, -Wd * 0.2);
    ctx.lineTo(L / 2, -Wd * 0.08);
    ctx.lineTo(L / 2, Wd * 0.08);
    ctx.lineTo(L / 2 - z * 0.12, Wd * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Башня
    ctx.save();
    ctx.rotate(t.turretAngle);
    const td = def.turret;
    const tw = td.wid * z;
    const tl = td.len * z;
    // Ствол
    const recoil = t.firing > 0 ? Math.min(1, t.firing / 0.09) : 0;
    const barrelLen = tl + z * 1.4 - recoil * z * 0.5;
    ctx.fillStyle = '#22261b';
    ctx.fillRect(z * 0.4, -z * 0.09, barrelLen, z * 0.18);
    ctx.fillStyle = '#3a4030';
    ctx.fillRect(barrelLen + z * 0.25, -z * 0.13, z * 0.22, z * 0.26);
    // Башня
    const tg = ctx.createLinearGradient(0, -tw / 2, 0, tw / 2);
    tg.addColorStop(0, pal.light);
    tg.addColorStop(0.5, pal.body);
    tg.addColorStop(1, pal.dark);
    ctx.fillStyle = tg;
    this._roundRect(ctx, -tl * 0.45, -tw / 2, tl * 0.95, tw, Math.min(tw * 0.26, z * 0.5));
    ctx.fill();
    // Командирская башенка
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath();
    ctx.arc(-tl * 0.12, 0, tw * 0.19, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Опознавательные знаки
    if (t.team === 'red') {
      ctx.fillStyle = 'rgba(226,86,63,.95)';
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(3.6, z * 0.15), 0, TAU);
      ctx.fill();
    }

    // Вспышка выстрела
    if (t.firing > 0) {
      const k = t.firing / 0.09;
      const muzzleX = Math.cos(t.turretAngle) * (def.hull.len / 2 + td.len + 1.6) * z;
      const muzzleY = Math.sin(t.turretAngle) * (def.hull.len / 2 + td.len + 1.6) * z;
      const g = ctx.createRadialGradient(muzzleX, muzzleY, 0, muzzleX, muzzleY, z * 1.6 * k);
      g.addColorStop(0, 'rgba(255,245,200,.95)');
      g.addColorStop(0.4, 'rgba(255,190,90,.7)');
      g.addColorStop(1, 'rgba(255,140,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(muzzleX, muzzleY, z * 1.6 * k, 0, TAU);
      ctx.fill();
    }

    // Хит-флеш
    if (t.hitFlash > 0) {
      ctx.fillStyle = `rgba(255,90,60,${Math.min(0.55, t.hitFlash * 2.5)})`;
      ctx.beginPath();
      ctx.arc(0, 0, z * 1.5, 0, TAU);
      ctx.fill();
    }

    // Полоска HP над танком (только для врагов / если повреждён)
    const hpRatio = clamp(t.hp / t.maxHp, 0, 1);
    if (t.team === 'red' || hpRatio < 0.999) {
      const bw = Math.max(26, hullL * z * 0.62);
      const by = -hullW * z * 0.5 - 12;
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(-bw / 2, by, bw, 4.5);
      ctx.fillStyle = t.team === 'blue' ? (hpRatio > 0.5 ? '#7dcf6a' : hpRatio > 0.25 ? '#e2a03f' : '#e2563f') : '#e2563f';
      ctx.fillRect(-bw / 2, by, bw * hpRatio, 4.5);
    }
    // Метка игрока
    if (t.isPlayer) {
      ctx.fillStyle = 'rgba(120,200,255,.9)';
      ctx.beginPath();
      ctx.moveTo(0, -hullW * z * 0.5 - 18);
      ctx.lineTo(-4, -hullW * z * 0.5 - 24);
      ctx.lineTo(4, -hullW * z * 0.5 - 24);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  _drawBullets(ctx, world) {
    const z = this.cam.zoom;
    for (const b of world.bullets) {
      const k = clamp(b.t / b.duration, 0, 1);
      const x = b.x + (b.tx - b.x) * k;
      const zz = b.z + (b.tz - b.z) * k;
      const [sx, sy] = this.worldToScreen(x, zz);
      const px = (x - (b.tx - b.x) * 0.04 - this.cam.x) * z + this.w / 2;
      const py = (zz - (b.tz - b.z) * 0.04 - this.cam.y) * z + this.h / 2;
      ctx.strokeStyle = 'rgba(255,225,150,.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.arc(sx, sy, 2.4, 0, TAU);
      ctx.fill();
    }
  }

  _drawFx(ctx, world) {
    const z = this.cam.zoom;
    if (!world.fx.length) return;
    for (const f of world.fx) {
      const [sx, sy] = this.worldToScreen(f.x, f.z);
      const k = f.t / f.life;
      if (f.kind === 'explosion') {
        const r = (3 + k * 18) * f.scale * (z / 16);
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 1.6);
        g.addColorStop(0, `rgba(255,240,180,${1 - k})`);
        g.addColorStop(0.35, `rgba(255,160,60,${0.8 * (1 - k)})`);
        g.addColorStop(1, 'rgba(120,60,20,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 1.6, 0, TAU);
        ctx.fill();
      } else if (f.kind === 'debris') {
        ctx.fillStyle = f.color;
        ctx.globalAlpha = 1 - k;
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
        ctx.globalAlpha = 1;
      } else if (f.kind === 'muzzle') {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(f.angle);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 18 * f.size);
        g.addColorStop(0, 'rgba(255,250,220,.95)');
        g.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(6 * f.size, 0, 16 * f.size, 9 * f.size, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (f.kind === 'smoke') {
        ctx.fillStyle = `rgba(60,60,60,${0.32 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(sx, sy - k * 14, (6 + k * 16) * f.size, 0, TAU);
        ctx.fill();
      } else if (f.kind === 'dust') {
        ctx.fillStyle = `rgba(200,185,140,${0.22 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, (4 + k * 10) * f.size, 0, TAU);
        ctx.fill();
      } else if (f.kind === 'spawn') {
        ctx.strokeStyle = `rgba(226,86,63,${0.65 * (1 - k)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, 8 + k * 40, 0, TAU);
        ctx.stroke();
      }
    }
  }

  _drawCrosshair(ctx, battle, view) {
    const { w, h } = this;
    const player = battle.player;
    const [px, py] = this.worldToScreen(player.x, player.z);

    // Точка прицела: чуть впереди танка по стволу + смещение правым джойстиком.
    const ax = view.aimX || 0;
    const ay = view.aimY || 0;
    const baseAngle = player.turretAngle + ax * 1.35;
    const dist = clamp(30 - ay * 18, 6, 46);
    const [cx, cy] = this.worldToScreen(player.x + Math.cos(baseAngle) * dist, player.z + Math.sin(baseAngle) * dist);

    // Есть ли враг в зоне прицела?
    let onTarget = false;
    let closest = null;
    for (const t of battle.world.tanks) {
      if (!t.alive || t.team !== 'red') continue;
      const [sx, sy] = this.worldToScreen(t.x, t.z);
      const d = Math.hypot(sx - cx, sy - cy);
      if (d < 30 && (!closest || d < closest.d)) closest = { t, d };
    }
    if (closest) onTarget = true;

    // Сектор обстрела.
    const half = player.def.gun.yaw;
    ctx.save();
    const g = ctx.createRadialGradient(px, py, 14, px, py, Math.min(w, h) * 0.5);
    g.addColorStop(0, 'rgba(255,255,255,.09)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, Math.min(w, h) * 0.5, player.turretAngle - half, player.turretAngle + half);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Пунктир от ствола к прицелу.
    ctx.save();
    ctx.strokeStyle = onTarget ? 'rgba(110,230,130,.7)' : 'rgba(255,255,255,.22)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 9]);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    ctx.restore();

    // Сам прицел.
    const color = onTarget ? '#7fe08a' : 'rgba(255,255,255,.88)';
    const disp = this._dispersionRadius(player);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, disp, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - disp - 8, cy); ctx.lineTo(cx - disp + 2, cy);
    ctx.moveTo(cx + disp - 2, cy); ctx.lineTo(cx + disp + 8, cy);
    ctx.moveTo(cx, cy - disp - 8); ctx.lineTo(cx, cy - disp + 2);
    ctx.moveTo(cx, cy + disp - 2); ctx.lineTo(cx, cy + disp + 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 1.6, 0, TAU);
    ctx.fill();

    if (onTarget) {
      ctx.strokeStyle = 'rgba(127,224,138,.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, disp + 9, 0, TAU);
      ctx.stroke();
    }

    // Перезарядка прямо у прицела.
    const reload = player.reloadTime ? clamp(1 - player.reloadT / player.reloadTime, 0, 1) : 1;
    if (reload < 1) {
      ctx.strokeStyle = 'rgba(255,210,110,.95)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, disp + 15, -Math.PI / 2, -Math.PI / 2 + TAU * reload);
      ctx.stroke();
    }
    ctx.restore();
  }

  _dispersionRadius(player) {
    const spread = player.def.gun.dispersion;
    let d = 0.014;
    for (const v of Object.values(spread)) d += v;
    const moving = Math.min(1, Math.abs(player.speed) / player.def.maxSpeed);
    const px = (spread.idle + (spread.move - spread.idle) * moving + spread.aimMax) * 40 * this.cam.zoom * 0.06;
    return clamp(px + 6, 8, 48);
  }

  _drawMinimap(battle) {
    if (!this.mctx) return;
    const ctx = this.mctx;
    const W = this.mini.width;
    const H = this.mini.height;
    ctx.clearRect(0, 0, W, H);
    const map = battle.world.map;
    const cellW = W / COLS;
    const cellH = H / ROWS;
    ctx.fillStyle = 'rgba(40,50,30,.9)';
    ctx.fillRect(0, 0, W, H);
    // Препятствия
    ctx.fillStyle = 'rgba(20,24,14,.85)';
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        if (map.grid[j * COLS + i]) ctx.fillRect(i * cellW, j * cellH, cellW + 0.5, cellH + 0.5);
      }
    }
    const toMini = (x, z) => [
      ((x + (COLS * CELL) / 2) / (COLS * CELL)) * W,
      ((z + (ROWS * CELL) / 2) / (ROWS * CELL)) * H
    ];
    for (const t of battle.world.tanks) {
      if (!t.alive) continue;
      const [mx, my] = toMini(t.x, t.z);
      ctx.beginPath();
      if (t.team === 'red') {
        ctx.fillStyle = '#e2563f';
        ctx.arc(mx, my, 2.6, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = '#7fd6ff';
        ctx.beginPath();
        ctx.moveTo(mx + Math.cos(t.angle) * 5, my + Math.sin(t.angle) * 5);
        ctx.lineTo(mx + Math.cos(t.angle + 2.5) * 4, my + Math.sin(t.angle + 2.5) * 4);
        ctx.lineTo(mx + Math.cos(t.angle - 2.5) * 4, my + Math.sin(t.angle - 2.5) * 4);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Прямоугольник камеры
    const z = this.cam.zoom;
    const [tx, ty] = toMini(this.cam.x - this.w / 2 / z, this.cam.y - this.h / 2 / z);
    const [bx, by] = toMini(this.cam.x + this.w / 2 / z, this.cam.y + this.h / 2 / z);
    ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(tx, ty, bx - tx, by - ty);
  }
}
