import { clamp, gaussianOffset, pick } from './util.js';
import { isSolidAt, clearLine, HULL_R } from './world.js';
import { applyDamage, canFire, startReload, gunOrigin } from './tank.js';

/**
 * Выстрел: быстрый рейкаст + проверка разброса. Возвращает объект результата
 * для звука и эффектов или null, если орудие не готово.
 *
 * Попадание: точки попадания распределены гауссом вокруг оси ствола,
 * расстояние до центра цели <= радиусу корпуса. Это дешёвый аналог
 * «сетки попаданий» War Thunder, но с той же логикой: чем дальше и чем
 * хуже кучность — тем меньше шансов.
 */
export function fire(world, shooter, aimAngle, disp, opts = {}) {
  if (!canFire(shooter)) return null;
  startReload(shooter);
  const [ox, oz] = gunOrigin(shooter);
  const dx = Math.cos(aimAngle);
  const dz = Math.sin(aimAngle);
  const maxRange = 120;

  let best = null;
  for (const target of world.tanks) {
    if (!target.alive || target === shooter || target.team === shooter.team) continue;
    const rx = target.x - ox;
    const rz = target.z - oz;
    // Дальняя граница попадания: снаряд должен «дотянуться» до цели.
    const reach = maxRange + HULL_R;
    const d2 = rx * rx + rz * rz;
    if (d2 > reach * reach) continue;

    // Ищем ближайшую к линии огня точку силуэта, а не только центр:
    // иначе в упор (когда центр цели сбоку) стрельба «мимо стены».
    const along = clamp(rx * dx + rz * dz, -HULL_R, Math.hypot(rx, rz));
    const px = ox + dx * along;
    const pz = oz + dz * along;
    const lateral = Math.hypot(target.x - px, target.z - pz);
    const angleToTarget = Math.atan2(rz, rx);
    if (Math.abs(Math.atan2(Math.sin(angleToTarget - aimAngle), Math.cos(angleToTarget - aimAngle))) > 0.9 && along < HULL_R) continue;

    // Отклонение точки попадания от оси (minSigma — «пол» разброса в метрах,
    // чтобы боты мазали даже в упор; у игрока minSigma = 0).
    const spread = Math.max(0.001, Math.max(disp * Math.max(along, 4), opts.minSigma || 0));
    const off = gaussianOffset(spread);
    if (Math.abs(lateral + off[0]) > HULL_R) continue;

    const endX = ox + dx * along;
    const endZ = oz + dz * along;
    if (!clearLine(world.map, ox, oz, endX, endZ, 0.9)) continue;

    if (!best || along < best.along) best = { target, along, endX, endZ, lateral };
  }

  const gun = shooter.def.gun;
  let result;
  if (best) {
    const target = best.target;
    // Чем ближе точка к краю силуэта, тем меньше урон (попадание «по касательной»).
    const q = clamp(Math.abs(best.lateral) / HULL_R, 0, 1);
    let factor = q > 0.72 ? 0.62 : 1;
    if (Math.random() < 0.06) factor = 1.5; // крит: башня/двигатель
    // Автопушка легкашки по тяжу часто лишь «царапает» броню.
    if (shooter.type === 'lt' && target.type === 'ht') factor *= 0.72;
    const damage = Math.round(gun.damage * factor);
    applyDamage(target, damage);
    shooter.dealt += damage;
    if (!target.alive) {
      shooter.kills++;
      target.killedBy = shooter.id;
    }
    result = {
      hit: true,
      target: target.id,
      targetType: target.type,
      targetX: target.x,
      targetZ: target.z,
      damage,
      critical: factor > 1.2,
      killed: !target.alive,
      splash: gun.splash,
      tracer: { x: best.endX, z: best.endZ }
    };
  } else {
    // Мимо: снаряд улетает или пылит в первой стене на пути.
    const travel = Math.min(maxRange, 80);
    let ex = ox + dx * travel;
    let ez = oz + dz * travel;
    let hitWall = false;
    for (let d = 3; d < travel; d += 2) {
      if (isSolidAt(world.map, ox + dx * d, oz + dz * d)) {
        ex = ox + dx * d;
        ez = oz + dz * d;
        hitWall = true;
        break;
      }
    }
    result = { hit: false, hitWall, tracer: { x: ex, z: ez }, splash: gun.splash };
  }

  world.bullets.push({
    id: world.nextBulletId++,
    x: ox,
    z: oz,
    tx: result.tracer.x,
    tz: result.tracer.z,
    duration: Math.max(0.1, Math.hypot(result.tracer.x - ox, result.tracer.z - oz) / Math.max(30, gun.velocity)),
    t: 0,
    owner: shooter.id
  });
  spawnMuzzle(world, ox, oz, aimAngle, shooter.type);
  if (result.hit) spawnExplosion(world, result.targetX, result.targetZ, gun.splash > 0 ? 1.4 : 0.7);
  if (result.hitWall) spawnExplosion(world, result.tracer.x, result.tracer.z, 0.4);
  return result;
}

export function spawnMuzzle(world, x, z, angle, type) {
  world.fx.push({
    kind: 'muzzle',
    x,
    z,
    angle,
    t: 0,
    life: 0.12,
    size: type === 'ht' ? 1.5 : type === 'mt' ? 1.0 : 0.7
  });
}

export function spawnExplosion(world, x, z, scale = 1) {
  world.fx.push({ kind: 'explosion', x, z, t: 0, life: 0.5, scale });
  for (let i = 0; i < Math.round(5 * scale); i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (2 + Math.random() * 4) * scale;
    world.fx.push({
      kind: 'debris',
      x,
      z,
      vx: Math.cos(a) * sp,
      vz: Math.sin(a) * sp,
      t: 0,
      life: 0.45 + Math.random() * 0.35,
      color: pick(['#3d3d3d', '#5a5a5a', '#8a6d4a'])
    });
  }
}

export function spawnSmoke(world, x, z) {
  world.fx.push({
    kind: 'smoke',
    x: x + (Math.random() - 0.5),
    z: z + (Math.random() - 0.5),
    t: 0,
    life: 1.1 + Math.random(),
    size: 0.6 + Math.random() * 0.9
  });
}

export function spawnDust(world, x, z) {
  world.fx.push({ kind: 'dust', x, z, t: 0, life: 0.5, size: 0.5 + Math.random() * 0.4 });
}

export function updateFx(world, dt) {
  for (const f of world.fx) {
    f.t += dt;
    if (f.kind === 'debris') {
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      f.vx *= 0.9;
      f.vz *= 0.9;
    }
  }
  world.fx = world.fx.filter((f) => f.t < f.life);
  for (const b of world.bullets) b.t += dt;
  world.bullets = world.bullets.filter((b) => b.t < b.duration);
}

export { clamp };
