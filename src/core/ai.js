import { clearLine, isSolidAt, findFreeAngle } from './world.js';
import { clamp, wrapAngle, angleDelta, dist, rand } from './util.js';
import { dispersion } from './tank.js';

const SIGHT = 95;
const CLOSE_RANGE = 70;

/**
 * Управление танком-ботом. Возвращает команду в том же формате, что и игрок:
 * {throttle, steer, aimAngle, aimPoint, wantFire}.
 *
 * Поведение: «охота» — идём к последней известной точке игрока (боты навигационно
 * всеведущи, как в аркадных танковых играх, но стреляют только при прямой видимости
 * и с задержкой наведения), «атака» — держим дистанцию и кружим вокруг цели.
 */
export function botCommand(world, t, dt) {
  const cmd = { throttle: 0, steer: 0, aimAngle: t.turretAngle, aimPoint: null, wantFire: false };
  t.stateT -= dt;
  t.aimT = t.aimT || 0;

  const player = world.tanks.find((x) => x.isPlayer && x.alive);
  if (!player) return cmd;

  const d = dist(t.x, t.z, player.x, player.z);
  const visible = d < SIGHT && clearLine(world.map, t.x, t.z, player.x, player.z, 1.0);

  if (visible) {
    t.lastSeenX = player.x;
    t.lastSeenZ = player.z;
  }

  // --- Смена режима ---
  if (t.stateT <= 0) {
    t.stateT = rand(0.7, 1.5);
    if (visible && d < CLOSE_RANGE) t.aiState = 'attack';
    else t.aiState = 'hunt';
  }

  const toPlayer = Math.atan2(player.z - t.z, player.x - t.x);
  const canPointGun = Math.abs(angleDelta(t.turretAngle, toPlayer)) < 0.12;

  // Время наведения: бот не стреляет мгновенно после перезарядки.
  if (visible && canPointGun) t.aimT += dt;
  else t.aimT = Math.max(0, t.aimT - dt * 2.5);

  if (t.aiState === 'attack') {
    const wanted = 20 + (t.type === 'ht' ? 6 : 0) + (1 - t.skill) * 14;
    if (d > wanted + 10) {
      driveTowards(world, t, player.x, player.z, cmd, 0.9);
    } else if (d < wanted * 0.55) {
      // Откат назад.
      cmd.throttle = -0.6;
      cmd.steer = Math.sign(angleDelta(t.angle, toPlayer)) * -1 + steerTo(t, toPlayer) * 0;
      cmd.steer = clamp(angleDelta(t.angle, toPlayer) * 2, -1, 1);
      cmd.aimAngle = toPlayer;
    } else {
      // Кружение вокруг цели.
      const side = Math.sin(t.id * 7.3) > 0 ? 1 : -1;
      cmd.throttle = 0.3;
      cmd.steer = side * (0.35 + t.skill * 0.3);
      cmd.aimAngle = adjustAim(t, toPlayer, d);
    }
    if (d > wanted * 0.55) cmd.aimAngle = adjustAim(t, toPlayer, d);
    cmd.aimPoint = { x: player.x, z: player.z };

    const patience = 0.55 + (1 - t.skill) * 1.5;
    if (visible && d < 80 && canPointGun && t.aimT > patience) {
      cmd.wantFire = true;
      t.aimT = -patience * 0.5;
    }
  } else {
    // --- Охота: едем к игроку; если близко, но он за стеной — объезжаем ---
    const tx = t.lastSeenX ?? player.x;
    const tz = t.lastSeenZ ?? player.z;
    driveTowards(world, t, tx, tz, cmd, 0.75 + t.skill * 0.25);
    cmd.aimAngle = visible ? adjustAim(t, toPlayer, d) : Math.atan2(tz - t.z, tx - t.x);
    if (visible) cmd.aimPoint = { x: player.x, z: player.z };
    if (visible && d < 45 && canPointGun && t.aimT > 1.0 + (1 - t.skill) * 1.5) {
      cmd.wantFire = true;
      t.aimT = -0.3;
    }
  }

  return cmd;
}

function adjustAim(t, angle, d) {
  // Ошибка наведения: заметна на дистанции, но не «слепая» в упор.
  const error = (1 - t.skill) * 0.09 * Math.min(1, d / 35);
  const wobble = Math.sin(t.id * 13.7 + t.aimT * 2.2) * error * 0.5;
  return wrapAngle(angle + (Math.random() - 0.5) * error + wobble);
}

function steerTo(t, angle) {
  const raw = clamp(angleDelta(t.angle, angle) * 2, -1, 1);
  return Math.abs(angleDelta(t.angle, angle)) > 1.2 && Math.abs(t.speed) < 1 ? raw : raw * 0.7;
}

function driveTowards(world, t, x, z, cmd, speedScale) {
  const a = Math.atan2(z - t.z, x - t.x);
  const d = dist(t.x, t.z, x, z);
  const hullDelta = angleDelta(t.angle, a);
  let steer = clamp(hullDelta * 2.2, -1, 1);
  cmd.throttle = Math.abs(hullDelta) > 1.1 ? 0.35 * speedScale : speedScale;
  if (d < 6) cmd.throttle = Math.min(cmd.throttle, 0.15);

  // Обход препятствий: пробуем луч прямо по курсу, затем «щупаем» в стороны.
  const look = 4.5 + Math.abs(t.speed) * 0.7;
  const probe = (angle) => {
    const px = t.x + Math.cos(angle) * look;
    const pz = t.z + Math.sin(angle) * look;
    return !isSolidAt(world.map, px, pz) && clearLine(world.map, t.x, t.z, px, pz, 1.2);
  };
  if (!probe(t.angle)) {
    let bestAngle = t.angle;
    for (let k = 1; k <= 8; k++) {
      for (const sign of [1, -1]) {
        const cand = wrapAngle(t.angle + sign * (k * Math.PI) / 16);
        if (probe(cand)) {
          bestAngle = cand;
          k = 9;
          break;
        }
      }
    }
    if (!probe(bestAngle)) bestAngle = findFreeAngle(world.map, t.x, t.z, t.angle, look + 1);
    steer = clamp(angleDelta(t.angle, bestAngle) * 2.2, -1, 1);
    cmd.throttle = Math.abs(angleDelta(t.angle, bestAngle)) > 1.5 ? 0.15 : 0.5 * speedScale;
  }
  cmd.steer = steer;
}
