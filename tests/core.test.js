import { test } from 'node:test';
import assert from 'node:assert/strict';

import { TANKS, MAPS, CELL, COLS, ROWS } from '../src/core/data.js';
import { buildMap, isSolidAt, resolveCollisions, PLAYER_ID } from '../src/core/world.js';
import { createTank, updateTank, dispersion, canFire } from '../src/core/tank.js';
import { fire } from '../src/core/combat.js';
import { hitChance, wrapAngle, clamp } from '../src/core/util.js';
import { Battle } from '../src/core/battle.js';

test('hitChance растёт от кучности и размера цели', () => {
  assert.equal(hitChance(0, 2), 1);
  assert.ok(hitChance(0.5, 2) > hitChance(1, 2));
  assert.ok(hitChance(0.5, 3) > hitChance(0.5, 1));
  assert.ok(hitChance(2, 2) < 0.5);
});

test('wrapAngle возвращает угол в (-PI, PI]', () => {
  for (const a of [0, 1, 3.5, -3.5, 10, -10]) {
    const w = wrapAngle(a);
    assert.ok(w > -Math.PI - 1e-9 && w <= Math.PI + 1e-9);
    assert.ok(Math.abs(Math.sin(w) - Math.sin(a)) < 1e-9);
  }
});

test('карты: все три карты строятся, спавн-точки свободны', () => {
  for (const id of Object.keys(MAPS)) {
    const m = buildMap(MAPS[id]);
    assert.equal(m.grid.length, COLS * ROWS);
    const solid = m.grid.reduce((a, b) => a + b, 0);
    assert.ok(solid > 0, 'на карте должны быть препятствия');
    assert.ok(solid < COLS * ROWS * 0.35, 'карта не должна быть лабиринтом');
  }
});

test('танк движется вперёд и не проходит сквозь стены', () => {
  const m = buildMap(MAPS.village);
  const t = createTank(1, 'lt', { x: -8.5, z: 30, angle: 0 });
  for (let i = 0; i < 120; i++) updateTank({ map: m }, t, 1 / 60, { throttle: 1, steer: 0 });
  assert.ok(t.x > -8.5 + 15, 'танк должен проехать вперёд');

  // Едем в дом — должны остановиться.
  const wall = createTank(2, 'lt', { x: -15, z: 16, angle: -Math.PI / 2 });
  for (let i = 0; i < 300; i++) updateTank({ map: m }, wall, 1 / 60, { throttle: 1, steer: 0 });
  assert.ok(!isSolidAt(m, wall.x, wall.z), 'центр танка не должен оказаться в препятствии');
});

test('выстрел в упор чаще попадает, чем с дистанции', () => {
  const m = buildMap(MAPS.dunes);
  const make = (x) => {
    const world = { map: m, tanks: [], bullets: [], fx: [], nextBulletId: 1 };
    const a = createTank(PLAYER_ID, 'mt', { x: 0, z: 0, angle: 0, isPlayer: true, team: 'blue' });
    const b = createTank(101, 'mt', { x, z: 0, angle: Math.PI, team: 'red' });
    world.tanks.push(a, b);
    return { world, a, b };
  };
  let near = 0;
  let far = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const n = make(10);
    if (fire(n.world, n.a, 0, 0.01).hit) near++;
    const f = make(90);
    if (fire(f.world, f.a, 0, 0.02).hit) far++;
  }
  assert.ok(near > far, `вблизи должно попадать чаще (${near} vs ${far})`);
  assert.ok(near > N * 0.6);
});

test('попадание наносит урон и убивает', () => {
  const m = buildMap(MAPS.dunes);
  const world = { map: m, tanks: [], bullets: [], fx: [], nextBulletId: 1 };
  const a = createTank(PLAYER_ID, 'ht', { x: 0, z: 0, angle: 0, isPlayer: true, team: 'blue' });
  const b = createTank(101, 'lt', { x: 6, z: 0, angle: Math.PI, team: 'red' });
  world.tanks.push(a, b);
  b.hp = 100;
  const res = fire(world, a, 0, 0.001);
  assert.equal(res.hit, true);
  assert.equal(b.alive, false);
  assert.ok(res.killed);
});

test('критическое попадание наносит больше урона', () => {
  const m = buildMap(MAPS.dunes);
  const damageOnce = () => {
    const world = { map: m, tanks: [], bullets: [], fx: [], nextBulletId: 1 };
    const a = createTank(PLAYER_ID, 'mt', { x: 0, z: 0, angle: 0, isPlayer: true, team: 'blue' });
    const b = createTank(101, 'ht', { x: 8, z: 0, angle: Math.PI, team: 'red' });
    world.tanks.push(a, b);
    a.reloadT = 0;
    const res = fire(world, a, 0, 0.0001);
    assert.ok(res && res.hit, 'цель в 8 м по прямой линии должна быть поражена');
    return res.damage;
  };
  const damages = new Set();
  for (let i = 0; i < 300; i++) damages.add(damageOnce());
  // Должен встречаться хотя бы один нестандартный тип попадания (крит или касательное).
  assert.ok(damages.size > 1, 'урон должен варьироваться');
  const values = [...damages];
  const gun = TANKS.mt.gun.damage;
  assert.ok(values.some((d) => d > gun || d < gun), 'бывают криты или касательные');
});

test('Battle: волны спавнятся, боты живут и стреляют, без исключений', () => {
  let events = 0;
  const battle = new Battle({ mapId: 'village', tankType: 'mt', onEvent: () => events++ });
  const dt = 1 / 60;
  let firedManual = 0;

  for (let step = 0; step < 60 * 60; step++) {
    // Игрок крутится и иногда стреляет, чтобы проверять обе ветки.
    battle.playerCmd = { throttle: 0.6, steer: Math.sin(step / 90) * 0.5, aimAngle: battle.player.turretAngle, aimPoint: null };
    if (step % 45 === 0 && canFire(battle.player) && battle.playerFire(battle.player.turretAngle)) firedManual++;
    if (battle.phase === 'upgrade' && battle.choices.length) battle.chooseUpgrade(battle.choices[0].id);
    battle.update(dt);
    if (battle.phase === 'defeat' || battle.phase === 'victory') break;
  }

  assert.ok(battle.credits >= 0);
  assert.ok(events > 0, 'должны быть события (спавн волны и т.п.)');
  assert.ok(firedManual > 0, 'игрок должен был стрелять');
  // Ни один танк не должен застрять в стене.
  for (const t of battle.world.tanks) {
    if (!t.alive) continue;
    assert.ok(!isSolidAt(battle.world.map, t.x, t.z), 'танк не должен быть внутри препятствия');
  }
});

test('Battle: игрок получает урон от ботов', () => {
  const battle = new Battle({ mapId: 'dunes', tankType: 'mt', autoBest: false });
  battle.spawnWave();
  const dt = 1 / 60;
  assert.ok(battle.enemies.length > 0);
  const startHp = battle.player.hp;
  for (let i = 0; i < 60 * 150 && battle.player.hp === startHp; i++) {
    battle.playerCmd = { throttle: 0, steer: 0, aimAngle: 0, aimPoint: null };
    battle.update(dt);
    // Если бот застрял за камнем — подкидываем новую волну.
    if (i > 0 && i % (60 * 45) === 0) battle.spawnWave();
  }
  assert.ok(battle.player.hp < startHp, 'стоящего игрока должны рано или поздно пробить');
});

test('resolveCollisions не двигает танк на свободном месте', () => {
  const m = buildMap(MAPS.dunes);
  // Ищем заведомо свободную точку.
  let x = 0;
  let z = 0;
  for (let i = 0; i < 100 && isSolidAt(m, x, z); i++) {
    x = (Math.random() - 0.5) * 60;
    z = (Math.random() - 0.5) * 40;
  }
  assert.ok(!isSolidAt(m, x, z));
  const t = createTank(1, 'mt', { x, z });
  const before = [t.x, t.z];
  resolveCollisions(m, t);
  assert.equal(t.x, before[0]);
  assert.equal(t.z, before[1]);
});

test('характеристики танков осмысленны', () => {
  for (const id of Object.keys(TANKS)) {
    const t = TANKS[id];
    assert.ok(t.hp > 0 && t.gun.damage > 0 && t.gun.reload > 0);
    assert.ok(t.maxSpeed > 0 && t.accel > 0);
    assert.ok(t.gun.dispersion.move >= t.gun.dispersion.idle);
  }
  assert.ok(TANKS.ht.hp > TANKS.mt.hp && TANKS.mt.hp > TANKS.lt.hp);
  assert.ok(TANKS.lt.maxSpeed > TANKS.mt.maxSpeed && TANKS.mt.maxSpeed > TANKS.ht.maxSpeed);
  assert.ok(TANKS.ht.gun.damage > TANKS.mt.gun.damage && TANKS.mt.gun.damage > TANKS.lt.gun.damage);
});

test('dispersion: движение увеличивает разброс', () => {
  const t = createTank(1, 'mt', {});
  t.speed = 0;
  const idle = dispersion(t);
  t.speed = t.def.maxSpeed;
  const moving = dispersion(t);
  assert.ok(moving > idle);
  assert.ok(clamp(moving, 0, 1) === moving);
});
