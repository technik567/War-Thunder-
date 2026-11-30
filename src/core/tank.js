import { TANKS } from './data.js';
import { clamp, damp, wrapAngle, angleDelta } from './util.js';
import { resolveCollisions } from './world.js';

/**
 * Создаёт состояние танка. Вся игровая логика оперирует этим объектом:
 * updateTank() двигает его и наводит башню, а решает «что делать» ИИ или игрок.
 */
export function createTank(id, typeId, opts = {}) {
  const def = TANKS[typeId];
  if (!def) throw new Error(`Unknown tank type: ${typeId}`);
  return {
    id,
    type: def.id,
    def,
    name: opts.name || def.name,
    team: opts.team || 'red',
    isPlayer: !!opts.isPlayer,
    x: opts.x || 0,
    z: opts.z || 0,
    angle: opts.angle || 0,
    turretAngle: opts.angle || 0,
    gunPitch: 0,
    hp: def.hp,
    maxHp: def.hp,
    reloadTime: def.gun.reload,
    reloadT: 0,
    speed: 0,
    skill: opts.skill ?? 0.5,
    aiState: 'idle',
    stateT: 0,
    targetId: null,
    lastSeenX: null,
    lastSeenZ: null,
    stuckT: 0,
    reverseT: 0,
    distMoved: 0,
    hitFlash: 0,
    firing: 0,      // визуальная вспышка выстрела
    alive: true,
    kills: 0,
    dealt: 0
  };
}

/**
 * Физика танка на кадр.
 * @param {object} world
 * @param {object} t танк
 * @param {number} dt секунды
 * @param {{throttle:number, steer:number, aimAngle:number|null, aimPoint:{x,z}|null}} cmd
 */
export function updateTank(world, t, dt, cmd) {
  if (!t.alive) return;
  const def = t.def;
  const throttle = clamp(cmd.throttle || 0, -1, 1);
  const steer = clamp(cmd.steer || 0, -1, 1);

  // --- Разгон / торможение ---
  const forward = throttle >= 0;
  const target = throttle * (forward ? def.maxSpeed : def.maxSpeed * 0.38);
  const rate = forward ? def.accel : def.accel * 1.3;
  if (Math.abs(t.speed - target) > 0.01) {
    const dir = Math.sign(target - t.speed);
    t.speed += dir * rate * dt;
    if ((dir > 0 && t.speed > target) || (dir < 0 && t.speed < target)) t.speed = target;
  } else {
    t.speed = target;
  }
  // Торможение при отпущенном газе.
  if (Math.abs(throttle) < 0.08) {
    const decel = 7.5 * dt;
    t.speed = Math.abs(t.speed) <= decel ? 0 : t.speed - Math.sign(t.speed) * decel;
  }

  // --- Поворот: на месте медленнее, на ходу быстрее; теряем скорость в вираже ---
  const speedFactor = Math.min(1, Math.abs(t.speed) / def.maxSpeed);
  let turn = steer * def.turnRate * (0.4 + 0.6 * speedFactor) * dt;
  if (t.reverseT > 0) {
    t.reverseT -= dt;
    t.speed = Math.min(t.speed, 3.2);
  }
  if (t.speed < -0.2) turn = -turn; // задним ходом руль «зеркалится»
  t.angle = wrapAngle(t.angle + turn);
  t.speed *= 1 - def.speedRetainTurn * Math.abs(turn) * 0.9;

  const px = t.x;
  const pz = t.z;
  t.x += Math.cos(t.angle) * t.speed * dt;
  t.z += Math.sin(t.angle) * t.speed * dt;
  resolveCollisions(world.map, t);
  t.distMoved += Math.hypot(t.x - px, t.z - pz);

  // --- Башня ---
  if (cmd.aimAngle != null) {
    const delta = angleDelta(t.turretAngle, cmd.aimAngle);
    const maxTurn = def.turret.speed * dt;
    t.turretAngle = wrapAngle(t.turretAngle + clamp(delta, -maxTurn, maxTurn));
  }
  // Ограничение поля наведения башни относительно корпуса.
  const rel = angleDelta(t.angle, t.turretAngle);
  const field = def.gun.yaw;
  if (Math.abs(rel) > field) {
    t.turretAngle = wrapAngle(t.angle + Math.sign(rel) * field);
  }
  if (cmd.aimPoint) {
    const dist = Math.hypot(cmd.aimPoint.x - t.x, cmd.aimPoint.z - t.z);
    const desired = Math.atan2(1 - 0.8, Math.max(2, dist)); // небольшая поправка по высоте
    const clamped = clamp(desired, -def.gun.pitchMax, -def.gun.pitchMin);
    t.gunPitch = damp(t.gunPitch, -clamped, 4, dt);
  } else {
    t.gunPitch = damp(t.gunPitch, 0, 3, dt);
  }

  // --- Таймеры ---
  if (t.reloadT > 0) t.reloadT = Math.max(0, t.reloadT - dt);
  if (t.hitFlash > 0) t.hitFlash -= dt;
  if (t.firing > 0) t.firing -= dt;

  // --- Залипание: если долго давим газ, но не двигаемся — сдаём назад ---
  const wantsMove = Math.abs(throttle) > 0.25;
  if (wantsMove && Math.abs(t.speed) < 0.35) {
    t.stuckT += dt;
    if (t.stuckT > 0.9) {
      t.stuckT = 0;
      t.reverseT = 0.8;
      t.speed = -2.4;
    }
  } else {
    t.stuckT = Math.max(0, t.stuckT - dt * 2);
  }
}

/** Пиксельное расстояние от дула до точки. */
export function muzzlePosition(t) {
  const def = t.def;
  const len = def.hull.len / 2 + def.turret.len;
  return [t.x + Math.cos(t.turretAngle) * len, t.z + Math.sin(t.turretAngle) * len];
}

export function gunOrigin(t) {
  return [t.x + Math.cos(t.turretAngle) * (t.def.hull.len / 2), t.z + Math.sin(t.turretAngle) * (t.def.hull.len / 2)];
}

/**
 * Текущий разброс прицела (радианы). Используется и для отрисовки прицела,
 * и для генерации точки попадания.
 */
export function dispersion(t) {
  const g = t.def.gun;
  const moving = Math.min(1, Math.abs(t.speed) / t.def.maxSpeed);
  return g.dispersion.idle + (g.dispersion.move - g.dispersion.idle) * moving + g.dispersion.aimMax;
}

/** Готов ли танк к выстрелу (перезарядка окончена). */
export function canFire(t) {
  return t.alive && t.reloadT <= 0;
}

/** Запускает перезарядку. Возвращает true, если выстрел состоялся. */
export function startReload(t) {
  if (!t.alive) return false;
  if (t.reloadT > 0) return false;
  t.reloadT = t.reloadTime;
  t.firing = 0.09;
  return true;
}

export function applyDamage(t, amount) {
  if (!t.alive) return;
  t.hp -= amount;
  t.hitFlash = 0.18;
  if (t.hp <= 0) {
    t.hp = 0;
    t.alive = false;
  }
}

export function reloadProgress(t) {
  if (t.reloadTime <= 0) return 1;
  return clamp(1 - t.reloadT / t.reloadTime, 0, 1);
}
