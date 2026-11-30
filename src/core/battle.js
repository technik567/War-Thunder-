import { MAPS, WAVES, UPGRADES, COLS, ROWS, CELL } from './data.js';
import { createWorld, isSolidAt, PLAYER_ID, BOT_ID_BASE } from './world.js';
import { createTank, updateTank, applyDamage, dispersion, canFire } from './tank.js';
import { fire, updateFx, spawnSmoke, spawnDust } from './combat.js';
import { botCommand } from './ai.js';
import { clamp, storage } from './util.js';

const SPAWN_X = 0;
const SPAWN_Z = 33;
const PREP_TIME = 3.0;
const WAVE_BREAK = 6.0;
const UPGRADE_TIME = 12.0;
const TOTAL_WAVES = WAVES.length;
const BEST_KEY = 'wtp.best';

/**
 * Бой — машина состояний волн. Она не знает ни про канвас, ни про DOM:
 * её можно прогнать в тестах, в симуляторе баланса или на сервере.
 *
 * Фазы: prepare → fight → upgrade (выбор модуля) → fight … → victory | defeat.
 */
export class Battle {
  constructor({ mapId = 'village', tankType = 'mt', onEvent = null, autoBest = true } = {}) {
    this.mapId = MAPS[mapId] ? mapId : 'village';
    this.baseMap = MAPS[this.mapId];
    this.world = createWorld(this.baseMap);
    this.waveIndex = 0;
    this.wave = null;
    this.waveDelay = PREP_TIME;
    this.waveActive = false;
    this.phase = 'prepare';
    this.kills = 0;
    this.credits = 0;
    this.shots = 0;
    this.hits = 0;
    this.upgrades = [];
    this.upgradeTimer = 0;
    this.choices = [];
    this.time = 0;
    this.onEvent = onEvent;
    this.playerCmd = null;
    this.autoBest = autoBest;
    this.best = storage.get(BEST_KEY, { kills: 0, waves: 0, credits: 0 });

        const [px, pz] = spawnPoint(this.world.map, SPAWN_X, SPAWN_Z);
    this.player = createTank(PLAYER_ID, tankType, {
      isPlayer: true,
      team: 'blue',
      x: px,
      z: pz,
      angle: -Math.PI / 2
    });
    this.baseHp = this.player.maxHp;
    this.world.tanks.push(this.player);
    this.emit({ type: 'phase', phase: 'prepare' });
  }

  get enemies() {
    return this.world.tanks.filter((t) => t.team === 'red' && t.alive);
  }

  get totalWaves() {
    return TOTAL_WAVES;
  }

  emit(ev) {
    if (this.onEvent) this.onEvent(ev);
  }

  applyUpgrade(mods) {
    const p = this.player;
    p.def.gun.damage *= mods.damage || 1;
    p.def.gun.reload *= mods.reload || 1;
    p.reloadTime = p.def.gun.reload;
    p.def.maxSpeed *= mods.speed || 1;
    p.def.accel *= mods.speed || 1;
    p.def.turret.speed *= mods.turretSpeed || 1;
    if (mods.dispersion) {
      for (const k of Object.keys(p.def.gun.dispersion)) p.def.gun.dispersion[k] *= mods.dispersion;
    }
    if (mods.armor) {
      const extra = Math.round(p.maxHp * mods.armor);
      p.maxHp += extra;
      p.hp = Math.min(p.maxHp, p.hp + extra);
    }
    if (mods.repair) p.repairBonus = (p.repairBonus || 0) + mods.repair;
    this.upgrades.push(mods.id);
  }

  /** Выбирает 3 случайных модуля из пула. */
  rollUpgrades() {
    const pool = UPGRADES.filter((u) => {
      // Не предлагаем «Ремонт» на последней волне: он бесполезен.
      if (u.id === 'repair' && this.waveIndex >= TOTAL_WAVES - 1) return false;
      return true;
    });
    const copy = [...pool];
    const out = [];
    while (out.length < 3 && copy.length) {
      out.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
    }
    this.choices = out;
    return out;
  }

  chooseUpgrade(id) {
    const mod = UPGRADE_MODS[id];
    if (!mod) return false;
    this.applyUpgrade(mod);
    this.phase = 'prepare';
    this.waveDelay = WAVE_BREAK * 0.6;
    this.upgradeTimer = 0;
    this.emit({ type: 'upgradeChosen', id });
    return true;
  }

  spawnWave() {
    this.wave = WAVES[Math.min(this.waveIndex, TOTAL_WAVES - 1)];
    const p = this.player;
    const baseAngle = Math.random() * Math.PI * 2;
    this.wave.tanks.forEach((type, i) => {
      const a = baseAngle + (i * Math.PI * 2) / this.wave.tanks.length + Math.random() * 0.6;
      const r = 20 + Math.random() * 10;
      let x = clamp(p.x + Math.cos(a) * r, -46, 46);
      let z = clamp(p.z + Math.sin(a) * r, -30, 30);
      if (isSolidAt(this.world.map, x, z)) [x, z] = randomFree(this.world.map);
      const bot = createTank(BOT_ID_BASE + i + this.waveIndex * 10, type, {
        team: 'red',
        name: shortName(i),
        x,
        z,
        angle: Math.atan2(p.z - z, p.x - x),
        skill: clamp(this.wave.skill * (0.85 + Math.random() * 0.3), 0.1, 0.95)
      });
      this.world.tanks.push(bot);
      this.world.fx.push({ kind: 'spawn', x, z, t: 0, life: 0.8 });
    });
    this.waveActive = true;
    this.phase = 'fight';
    this.emit({ type: 'wave', index: this.waveIndex, title: this.wave.title, count: this.wave.tanks.length });
  }

  /** Основной тик. Возвращает список событий кадра (продублировано в onEvent). */
  update(dt) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const out = [];

    // --- Переходы между фазами ---
    if (this.phase === 'prepare' || this.phase === 'fight') {
      if (!this.waveActive) {
        this.waveDelay -= dt;
        if (this.waveDelay <= 0) this.spawnWave();
      }
    }

    // --- Игрок ---
    if (this.playerCmd && this.phase !== 'upgrade') {
      updateTank(this.world, this.player, dt, this.playerCmd);
      this.playerCmd = null;
    }

    // --- Боты ---
    if (this.phase !== 'upgrade') {
      for (const bot of this.world.tanks) {
        if (bot.team !== 'red' || !bot.alive) continue;
        const cmd = botCommand(this.world, bot, dt);
        updateTank(this.world, bot, dt, cmd);
        if (cmd.wantFire && this.phase === 'fight' && canFire(bot)) {
          const minSigma = 0.8 + (1 - bot.skill) * 1.3;
          const result = fire(this.world, bot, bot.turretAngle, dispersion(bot), { minSigma });
          if (result) {
            const ev = { type: 'enemyFire', id: bot.id, hit: result.hit };
            this.emit(ev);
            out.push(ev);
            if (result.hit && result.target === this.player.id) {
              const hitEv = {
                type: 'playerHit',
                damage: result.damage,
                by: bot.def.name,
                killed: !this.player.alive
              };
              this.emit(hitEv);
              out.push(hitEv);
            }
          }
        }
      }
    }

    // Дым/пыль.
    for (const t of this.world.tanks) {
      if (!t.alive) continue;
      if (t.hp / t.maxHp < 0.35 && Math.random() < dt * 3) spawnSmoke(this.world, t.x, t.z);
      if (Math.abs(t.speed) > 4 && Math.random() < dt * 6) spawnDust(this.world, t.x - Math.cos(t.angle) * 2, t.z - Math.sin(t.angle) * 2);
    }

    // --- Волна зачищена ---
    if (this.phase === 'fight' && this.waveActive && this.enemies.length === 0) {
      this.waveActive = false;
      this.waveIndex++;
      this.credits += 80 + this.waveIndex * 30;
      // Ремонт между волнами.
      const repair = 0.12 + (this.player.repairBonus || 0);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.player.maxHp * repair);
      if (this.waveIndex >= TOTAL_WAVES) {
        this.finish('victory');
      } else {
        this.phase = 'upgrade';
        this.upgradeTimer = UPGRADE_TIME;
        const choices = this.rollUpgrades();
        const ev = { type: 'waveClear', next: this.waveIndex, choices };
        this.emit(ev);
        out.push(ev);
      }
    }

    // --- Таймер выбора модуля ---
    if (this.phase === 'upgrade') {
      this.upgradeTimer -= dt;
      if (this.upgradeTimer <= 0) {
        const auto = this.choices[0];
        if (auto) this.chooseUpgrade(auto.id);
      }
    }

    if (this.phase !== 'victory' && this.phase !== 'defeat' && !this.player.alive) {
      this.finish('defeat');
    }

    updateFx(this.world, dt);
    return out;
  }

  finish(result) {
    this.phase = result;
    const stats = {
      type: result,
      kills: this.kills,
      credits: this.credits,
      wave: this.waveIndex,
      accuracy: this.shots ? Math.round((this.hits / this.shots) * 100) : 0,
      best: this.best
    };
    if (this.autoBest && (this.kills > (this.best.kills || 0))) {
      this.best = { kills: this.kills, waves: this.waveIndex, credits: this.credits };
      storage.set(BEST_KEY, this.best);
      stats.newRecord = true;
    }
    this.emit(stats);
  }

  /** Залп игрока. */
  playerFire(angle, disp) {
    if (!this.player.alive || this.phase === 'defeat' || this.phase === 'victory' || this.phase === 'upgrade') return null;
    if (!canFire(this.player)) return null;
    const result = fire(this.world, this.player, angle, disp ?? dispersion(this.player));
    if (result) {
      this.shots++;
      if (result.hit) {
        this.hits++;
        this.credits += Math.round(result.damage * 0.5);
        if (result.killed) {
          this.kills++;
          this.credits += 150;
          const ev = { type: 'kill', target: result.target, total: this.kills };
          this.emit(ev);
        }
      }
      this.emit({ type: 'fire', hit: result.hit });
    }
    return result;
  }

  damagePlayer(amount) {
    const before = this.player.alive;
    applyDamage(this.player, amount);
    return before && !this.player.alive;
  }

  snapshot() {
    return this.world.tanks.map((t) => ({
      id: t.id,
      type: t.type,
      x: Math.round(t.x * 10) / 10,
      z: Math.round(t.z * 10) / 10,
      a: Math.round(t.angle * 100) / 100,
      ta: Math.round(t.turretAngle * 100) / 100,
      hp: Math.round(t.hp),
      alive: t.alive,
      name: t.name
    }));
  }
}

const UPGRADE_MODS = {
  ap: { id: 'ap', damage: 1.12 },
  loader: { id: 'loader', reload: 0.88 },
  engine: { id: 'engine', speed: 1.1 },
  armor: { id: 'armor', armor: 0.18 },
  stabilizer: { id: 'stabilizer', dispersion: 0.75 },
  repair: { id: 'repair', repair: 0.5 },
  turret: { id: 'turret', turretSpeed: 1.3 },
  optics: { id: 'optics' }
};

function spawnPoint(map, x, z) {
  for (let r = 0; r < 14; r++) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (!isSolidAt(map, px, pz) && !isSolidAt(map, px + 2, pz) && !isSolidAt(map, px - 2, pz)) return [px, pz];
    }
  }
  return [x, z];
}

function randomFree(map) {
  for (let i = 0; i < 80; i++) {
    const x = (Math.random() - 0.5) * (COLS * CELL - 8);
    const z = (Math.random() - 0.5) * (ROWS * CELL - 8);
    if (!isSolidAt(map, x, z)) return [x, z];
  }
  return [0, 0];
}

function shortName(i) {
  return ['«Волк»', '«Беркут»', '«Сокол»', '«Барс»', '«Рысь»'][i % 5];
}
