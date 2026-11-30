// Быстрая симуляция боя без графики: `node tools/sim.js [mapId] [tankType]`
// «Автопилот» показывает, насколько бой проходим при заданных характеристиках.
// Пример: node tools/sim.js village mt
import { Battle } from '../src/core/battle.js';
import { canFire } from '../src/core/tank.js';
import { clearLine } from '../src/core/world.js';

const mapId = process.argv[2] || 'village';
const tankType = process.argv[3] || 'mt';
const battle = new Battle({ mapId, tankType, autoBest: false });
const dt = 1 / 60;
let t = 0;
let aimHeld = 0;

function nearestEnemyVisible() {
  const p = battle.player;
  let best = null;
  for (const e of battle.enemies) {
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if (!clearLine(battle.world.map, p.x, p.z, e.x, e.z, 1)) continue;
    if (!best || d < best.d) best = { e, d };
  }
  return best;
}

while (t < 900 && battle.phase !== 'defeat' && battle.phase !== 'victory') {
  const p = battle.player;
  if (battle.phase === 'upgrade') {
    battle.chooseUpgrade(battle.choices[Math.floor(Math.random() * battle.choices.length)].id);
  }
  const seen = nearestEnemyVisible();
  // Если врага не видно, но он где-то есть — «игрок» едет к нему (как по миникарте).
  let goal = null;
  if (!seen && battle.enemies.length) {
    let best = null;
    for (const e of battle.enemies) {
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (!best || d < best.d) best = { e, d };
    }
    goal = best;
  }
  const aim = seen ? Math.atan2(seen.e.z - p.z, seen.e.x - p.x) : p.turretAngle;
  if (seen && Math.abs(Math.atan2(Math.sin(aim - p.turretAngle), Math.cos(aim - p.turretAngle))) < 0.05) aimHeld += dt;
  else aimHeld = 0;
  // «Игрок»: если враг виден — тормозим и доворачиваем корпус к нему, иначе катаемся.
  let steer = 0;
  let throttle = 0;
  if (seen) {
    const hull = Math.atan2(Math.sin(aim - p.angle), Math.cos(aim - p.angle));
    steer = Math.max(-1, Math.min(1, hull * 1.6));
    throttle = Math.abs(hull) > 1.2 ? 0 : seen.d > 35 ? 0.6 : 0.05;
  } else if (goal) {
    const a = Math.atan2(goal.e.z - p.z, goal.e.x - p.x);
    const hull = Math.atan2(Math.sin(a - p.angle), Math.cos(a - p.angle));
    steer = Math.max(-1, Math.min(1, hull * 1.6));
    throttle = Math.abs(hull) > 1.4 ? 0.2 : 0.7;
  }
  battle.playerCmd = { throttle, steer, aimAngle: aim, aimPoint: seen ? { x: seen.e.x, z: seen.e.z } : null };
  if (seen && aimHeld > 0.35 && canFire(p)) battle.playerFire(aim);
  battle.update(dt);
  t += dt;
}

console.log({
  map: mapId,
  tank: tankType,
  phase: battle.phase,
  time: Math.round(t),
  wave: battle.waveIndex,
  kills: battle.kills,
  accuracy: battle.shots ? Math.round((100 * battle.hits) / battle.shots) + '%' : '—',
  shots: battle.shots,
  credits: battle.credits,
  hp: `${Math.round(battle.player.hp)}/${Math.round(battle.player.maxHp)}`
});
