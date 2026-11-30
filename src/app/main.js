// Точка входа: меню, ангар, выбор карты, бой и результаты.
import { TANKS, TANK_ORDER, MAPS, UPGRADES } from '../core/data.js';
import { buildMap } from '../core/world.js';
import { canFire, dispersion, reloadProgress } from '../core/tank.js';
import { Battle } from '../core/battle.js';
import { clamp, storage } from '../core/util.js';
import { Input } from '../core/input.js';
import { Renderer } from './renderer.js';
import { Sound } from './audio.js';
import { drawTankThumb, drawMapThumb } from './thumbnails.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const SAVE_KEY = 'wtp.save';
const defaultSave = { tank: 'mt', map: 'village', sound: true, best: { kills: 0, waves: 0 } };
const save = Object.assign({}, defaultSave, storage.get(SAVE_KEY, {}));
const persist = () => storage.set(SAVE_KEY, save);

const app = {
  screen: 'menu',
  selectedTank: TANKS[save.tank] ? save.tank : 'mt',
  selectedMap: MAPS[save.map] ? save.map : 'village',
  battle: null,
  input: null,
  renderer: null,
  sound: new Sound(),
  paused: false,
  zoomed: false,
  aim: { x: 0, y: 0, worldX: 0, worldZ: 0 },
  raf: 0,
  lastT: 0,
  upgradeTimerShown: -1
};

// ---------------------------------------------------------------- Экраны
function show(name) {
  app.screen = name;
  for (const s of $$('.screen')) s.classList.toggle('is-active', s.id === `screen-${name}`);
  if (name === 'menu') renderMenu();
  if (name === 'garage') renderGarage();
  if (name === 'maps') renderMaps();
}

// ---------------------------------------------------------------- Меню
function renderMenu() {
  const best = save.best || { kills: 0, waves: 0 };
  const record = $('#menu-record');
  const kills = best.kills || 0;
  if (kills > 0) {
    record.innerHTML = `Личный рекорд: <b>${kills}</b> уничтожено · волн пройдено: <b>${best.waves || 0}</b>`;
  } else {
    record.innerHTML = 'Первый бой впереди. Удачи, командир!';
  }
  $('#sound-ico').textContent = app.sound.enabled ? '🔊' : '🔇';
  const sel = $('#garage-credits');
  if (sel) sel.textContent = '';
}

// ---------------------------------------------------------------- Ангар
function renderGarage() {
  const wrap = $('#garage-cards');
  wrap.innerHTML = '';
  for (const id of TANK_ORDER) {
    const def = TANKS[id];
    const card = document.createElement('div');
    card.className = 'tank-card' + (app.selectedTank === id ? ' is-selected' : '');
    card.innerHTML = `
      <canvas class="tank-preview"></canvas>
      <div class="select-mark">${app.selectedTank === id ? '✓' : ''}</div>
      <h3>${def.name}</h3>
      <div class="klass">${def.klass}</div>
      <p class="desc">${def.desc}</p>
      <div class="tank-stats">
        <div class="stat"><span>БРОНЯ</span><i><b style="width:${clamp((def.hp / 1500) * 100, 5, 100)}%"></b></i></div>
        <div class="stat"><span>ХОД</span><i><b style="width:${clamp((def.maxSpeed / 15) * 100, 5, 100)}%"></b></i></div>
        <div class="stat"><span>УРОН</span><i><b style="width:${clamp((def.gun.damage / 420) * 100, 5, 100)}%"></b></i></div>
        <div class="stat"><span>ТЕМП</span><i><b style="width:${clamp((3 / def.gun.reload) * 100, 5, 100)}%"></b></i></div>
      </div>`;
    card.addEventListener('click', () => {
      app.sound.init();
      app.sound.ui();
      app.selectedTank = id;
      save.tank = id;
      persist();
      renderGarage();
    });
    wrap.appendChild(card);
    requestAnimationFrame(() => drawTankThumb($('.tank-preview', card), id));
  }
}

// ---------------------------------------------------------------- Карты
function renderMaps() {
  const wrap = $('#map-cards');
  wrap.innerHTML = '';
  $('#maps-tank').textContent = `Танк: ${TANKS[app.selectedTank].name}`;
  for (const id of Object.keys(MAPS)) {
    const def = MAPS[id];
    const card = document.createElement('div');
    card.className = 'map-card' + (app.selectedMap === id ? ' is-selected' : '');
    card.innerHTML = `
      <canvas></canvas>
      <span class="badge">${def.props.filter((p) => p.type === 'house').length} зданий</span>
      <div class="map-info"><h3>${def.name}</h3><p>${def.desc}</p></div>`;
    card.addEventListener('click', () => {
      app.sound.init();
      app.sound.ui();
      app.selectedMap = id;
      save.map = id;
      persist();
      renderMaps();
    });
    wrap.appendChild(card);
    requestAnimationFrame(() => drawMapThumb($('canvas', card), def, buildMap));
  }
  $('#maps-hint').textContent = `Выбрано: ${MAPS[app.selectedMap].name}`;
}

// ---------------------------------------------------------------- Бой
function startBattle() {
  app.sound.init();
  stopLoop();
  show('battle');
  app.paused = false;
  app.zoomed = false;
  $('#overlay-pause').classList.remove('show');
  $('#overlay-upgrade').classList.remove('show');
  $('#kill-feed').innerHTML = '';
  hideBanner();

  const battle = new Battle({
    mapId: app.selectedMap,
    tankType: app.selectedTank,
    onEvent: onBattleEvent,
    autoBest: false
  });
  app.battle = battle;
  app.upgradeTimerShown = -1;

  const canvas = $('#game');
  if (!app.renderer) app.renderer = new Renderer(canvas, $('#minimap'));
  app.renderer.resize();
  app.renderer.setMap(battle.baseMap);
  app.renderer.cam.x = battle.player.x;
  app.renderer.cam.y = battle.player.z;

  // Ввод.
  if (!app.input) {
    app.input = new Input($('#hud'), {
      onPause: togglePause,
      onAction: () => app.sound.init()
    });
  }
  app.input.reset();

  updateHudStatic();
  showBanner('Бой начинается', MAPS[app.selectedMap].name.toUpperCase(), 1600);
  app.sound.startEngine();
  startLoop();
}

function updateHudStatic() {
  const b = app.battle;
  if (!b) return;
  $('#hud-wave').textContent = `Волна ${Math.min(b.waveIndex + 1, b.totalWaves)}/${b.totalWaves}`;
  $('#hud-wave-title').textContent = b.wave ? b.wave.title : 'Разведка';
  $('#hud-kills').textContent = b.kills;
  $('#hud-credits').textContent = b.credits;
  $('#hud-enemies').textContent = b.enemies.length;
  hsliders(b);
}

function hsliders(b) {
  const p = b.player;
  const ratio = clamp(p.hp / p.maxHp, 0, 1);
  const fill = $('#hud-hp-fill');
  fill.style.width = `${ratio * 100}%`;
  fill.className = ratio > 0.5 ? '' : ratio > 0.25 ? 'warn' : 'crit';
  $('#hud-hp-text').textContent = `${Math.round(p.hp)} / ${Math.round(p.maxHp)}`;
  $('#hud-speed').textContent = Math.round(Math.abs(p.speed) * 3.6);
  const ring = $('#reload-ring');
  const progress = reloadProgress(p);
  ring.style.strokeDashoffset = `${283 * (1 - progress)}`;
  ring.style.stroke = progress >= 1 ? '#9dffa9' : '#ffe6a8';
}

function onBattleEvent(ev) {
  switch (ev.type) {
    case 'wave':
      updateHudStatic();
      showBanner(`Волна ${ev.index + 1}`, ev.title.toUpperCase(), 1800);
      app.sound.waveStart();
      break;
    case 'waveClear':
      $('#hud-kills').textContent = app.battle.kills;
      $('#hud-credits').textContent = app.battle.credits;
      showUpgradeChoices(ev.choices);
      break;
    case 'kill':
      addFeed('💀', `Уничтожен вражеский танк`);
      app.sound.explosion();
      $('#hud-kills').textContent = app.battle.kills;
      $('#hud-credits').textContent = app.battle.credits;
      break;
    case 'playerHit':
      flashDamage();
      app.sound.takeDamage();
      if (ev.killed) showBanner('Танк подбит', 'Нажмите «Ещё бой»', 2400);
      break;
    case 'enemyFire':
      if (ev.hit) toast('Вас обстреливают!', 900);
      break;
    case 'victory':
      finishBattle(true, ev);
      break;
    case 'defeat':
      finishBattle(false, ev);
      break;
    case 'upgradeChosen':
      $('#overlay-upgrade').classList.remove('show');
      toast(`Модуль установлен: ${UPGRADES.find((u) => u.id === ev.id)?.title || ''}`, 1500);
      break;
    default:
      break;
  }
}

function showUpgradeChoices(choices) {
  const wrap = $('#upgrade-list');
  wrap.innerHTML = '';
  $('#overlay-upgrade').classList.add('show');
  app.sound.waveStart();
  for (const u of choices) {
    const btn = document.createElement('button');
    btn.className = 'upgrade-card';
    btn.innerHTML = `<span class="up-ico">${u.icon}</span><span><b>${u.title}</b><span>${u.desc}</span></span>`;
    btn.addEventListener('click', () => {
      app.sound.ui();
      app.battle.chooseUpgrade(u.id);
    });
    wrap.appendChild(btn);
  }
}

function finishBattle(win, ev) {
  stopLoop();
  app.sound.stopEngine();
  if (win) app.sound.victory();
  else app.sound.defeat();

  // Рекорд.
  const best = save.best || { kills: 0, waves: 0 };
  const isRecord = (app.battle.kills || 0) > (best.kills || 0);
  if (isRecord) {
    save.best = { kills: app.battle.kills, waves: app.battle.waveIndex };
    persist();
  }

  $('#results-emblem').textContent = win ? '🏆' : '💥';
  $('#results-title').textContent = win ? 'Победа!' : 'Танк подбит';
  $('#results-title').style.color = win ? 'var(--sand-2)' : '#f0917c';
  $('#results-sub').textContent = win
    ? 'Все волны отбиты. Отличная работа, командир!'
    : `Бой окончен на волне ${Math.min((ev.wave || 0) + 1, app.battle.totalWaves)}. Ещё попытка?`;
  const b = app.battle;
  const accuracy = b.shots ? Math.round((b.hits / b.shots) * 100) : 0;
  const items = [
    ['Уничтожено', `${b.kills}`],
    ['Волн пройдено', `${win ? b.totalWaves : b.waveIndex}/${b.totalWaves}`],
    ['Точность', `${accuracy}%`],
    ['Серебро', `${b.credits}`]
  ];
  $('#results-grid').innerHTML = items
    .map(([k, v]) => `<div class="res-item"><span>${k}</span><b>${v}</b></div>`)
    .join('');
  $('#results-record').textContent = isRecord ? '🏅 Новый личный рекорд!' : `Рекорд: ${best.kills || 0} уничтоженных`;
  show('results');
}

function addFeed(icon, text, good = true) {
  const feed = $('#kill-feed');
  const el = document.createElement('div');
  el.className = 'feed-item' + (good ? ' good' : '');
  el.textContent = `${icon} ${text}`;
  feed.appendChild(el);
  while (feed.children.length > 4) feed.firstChild.remove();
  setTimeout(() => el.remove(), 3600);
}

function showBanner(title, sub = '', ms = 1600) {
  const b = $('#banner');
  b.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
  b.classList.add('show');
  clearTimeout(b._t);
  b._t = setTimeout(() => b.classList.remove('show'), ms);
}

function hideBanner() {
  $('#banner').classList.remove('show');
}

function toast(text, ms = 1200) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove('show'), ms);
}

function flashDamage() {
  const v = $('#damage-vignette');
  v.style.opacity = '1';
  clearTimeout(v._t);
  v._t = setTimeout(() => (v.style.opacity = '0'), 160);
}

// ---------------------------------------------------------------- Пауза
function togglePause() {
  if (app.screen !== 'battle' || !app.battle) return;
  if (app.battle.phase === 'victory' || app.battle.phase === 'defeat') return;
  app.paused = !app.paused;
  $('#overlay-pause').classList.toggle('show', app.paused);
  if (app.paused) {
    app.input.reset();
    app.sound.stopEngine();
  } else {
    app.sound.startEngine();
    app.lastT = performance.now();
  }
}

// ---------------------------------------------------------------- Игровой цикл
function startLoop() {
  stopLoop();
  app.lastT = performance.now();
  app.raf = requestAnimationFrame(loop);
}

function stopLoop() {
  if (app.raf) cancelAnimationFrame(app.raf);
  app.raf = 0;
}

function loop(now) {
  app.raf = requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0.001, (now - app.lastT) / 1000));
  app.lastT = now;
  const battle = app.battle;
  if (!battle) return;

  if (!app.paused) {
    // --- Управление игроком ---
    const input = app.input;
    const p = battle.player;
    if (input) {
      // Точка прицела в мире: она чуть впереди танка по направлению ствола,
      // смещённая правым джойстиком. Прицел всегда впереди танка в радиусе
      // обзора — так работает автонаведение башни на мобильном.
      const aimPoint = getAimPoint(p, input);
      app.aim.worldX = aimPoint.x;
      app.aim.worldZ = aimPoint.z;
      const aimAngle = Math.atan2(aimPoint.z - p.z, aimPoint.x - p.x);

      if (battle.phase === 'upgrade') {
        // В фазе выбора модуля танк стоит.
      } else {
        battle.playerCmd = {
          throttle: input.moveY,
          steer: input.moveX,
          aimAngle,
          aimPoint
        };
      }

      // Огонь.
      if (input.held('fire') || input.consumePress('fire')) {
        if (canFire(p)) {
          const result = battle.playerFire(p.turretAngle, dispersion(p));
          if (result) {
            app.sound.shot(p.type);
            app.renderer.shake(result.hit ? 0.4 : 0.22);
            if (result.hit) {
              app.sound.hit();
              if (result.critical) app.sound.ding();
            }
          }
        }
      }
      // Прицел (зум) — кнопка 🔭 или кнопка Shift на клавиатуре.
      const zoomHeld = input.held('zoom') || input.keys.has('ShiftLeft');
      app.zoomed = zoomHeld;
    }

    battle.update(dt);
    updateHud();
    app.sound.updateEngine(Math.min(1, Math.abs(p.speed) / p.def.maxSpeed), Math.abs(p.speed) > 0.4);

    // Таймер выбора модуля.
    if (battle.phase === 'upgrade') {
      const sec = Math.max(0, Math.ceil(battle.upgradeTimer));
      if (sec !== app.upgradeTimerShown) {
        app.upgradeTimerShown = sec;
        const el = $('#upgrade-timer');
        if (el) el.textContent = sec;
      }
    }
  }

  // --- Рендер ---
  const view = { dt, zoomed: app.zoomed };
  app.renderer.draw(battle, view);
}

/**
 * Точка прицела в мире. База — направление ствола; правый джойстик вращает
 * прицел вокруг танка, вверх/вниз — дальше/ближе.
 */
function getAimPoint(p, input) {
  const ax = input ? input.aimX : 0;
  const ay = input ? input.aimY : 0;
  const baseAngle = p.turretAngle + ax * 1.35;
  // Дистанцию прицела ограничиваем видимой областью, чтобы маркер не уезжал за экран.
  const r = app.renderer;
  const visible = r ? (Math.min(r.w, r.h) * 0.42) / r.cam.zoom : 30;
  const dist = clamp(Math.min(30 - ay * 18, visible), 6, 46);
  return { x: p.x + Math.cos(baseAngle) * dist, z: p.z + Math.sin(baseAngle) * dist };
}

function updateHud() {
  const b = app.battle;
  if (!b) return;
  const p = b.player;
  hsliders(b);
  $('#hud-kills').textContent = b.kills;
  $('#hud-credits').textContent = b.credits;
  $('#hud-enemies').textContent = b.enemies.length;
  $('#hud-wave').textContent = `Волна ${Math.min(b.waveIndex + 1, b.totalWaves)}/${b.totalWaves}`;
  $('#hud-wave-title').textContent = b.wave ? b.wave.title : 'Подготовка';
  if (!p.alive) $('#hud-hp-text').textContent = 'УНИЧТОЖЕН';
}

// ---------------------------------------------------------------- Глобальные обработчики
function bindUi() {
  document.addEventListener('pointerdown', () => app.sound.init(), { once: true });

  for (const el of $$('[data-go]')) {
    el.addEventListener('click', () => {
      app.sound.init();
      app.sound.ui();
      const target = el.dataset.go;
      if (target === 'maps' && app.screen === 'battle') {
        // из боя «в карту» нельзя — только через паузу
        return;
      }
      show(target);
    });
  }
  for (const el of $$('[data-back]')) {
    el.addEventListener('click', () => {
      app.sound.ui();
      show(el.dataset.back);
    });
  }
  for (const el of $$('[data-open]')) {
    el.addEventListener('click', () => {
      app.sound.ui();
      $(`#modal-${el.dataset.open}`).classList.add('show');
    });
  }
  for (const el of $$('[data-close]')) {
    el.addEventListener('click', () => {
      app.sound.ui();
      $(`#modal-${el.dataset.close}`).classList.remove('show');
    });
  }
  $('#btn-start-battle').addEventListener('click', startBattle);
  $('#btn-again').addEventListener('click', startBattle);
  $('#btn-resume').addEventListener('click', togglePause);
  $('#btn-restart').addEventListener('click', () => {
    app.paused = false;
    $('#overlay-pause').classList.remove('show');
    startBattle();
  });
  $('#btn-to-garage').addEventListener('click', () => {
    app.paused = false;
    $('#overlay-pause').classList.remove('show');
    stopLoop();
    app.sound.stopEngine();
    show('garage');
  });
  $('#btn-to-menu').addEventListener('click', () => {
    app.paused = false;
    $('#overlay-pause').classList.remove('show');
    stopLoop();
    app.sound.stopEngine();
    show('menu');
  });
  $('#btn-sound').addEventListener('click', () => {
    app.sound.init();
    app.sound.setEnabled(!app.sound.enabled);
    save.sound = app.sound.enabled;
    persist();
    $('#sound-ico').textContent = app.sound.enabled ? '🔊' : '🔇';
  });

  // «Как играть»: список танков.
  $('#help-tanks').innerHTML = TANK_ORDER.map((id) => {
    const t = TANKS[id];
    return `<li><b>${t.name}</b> — ${t.klass.toLowerCase()}: ${t.hp} HP, ${Math.round(t.gun.damage * 2)} DPS-импульс, ${t.gun.reload} с перезарядка.</li>`;
  }).join('');

  // Сохранение звука.
  app.sound.setEnabled(save.sound !== false);

  // Установка PWA.
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    $('#btn-install').hidden = false;
  });
  $('#btn-install').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') $('#btn-install').hidden = true;
    deferredPrompt = null;
  });

  // Пауза при уходе из приложения (iOS/Android) — чтобы не подстрелили в кармане.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && app.screen === 'battle' && !app.paused && app.battle && app.battle.phase !== 'victory' && app.battle.phase !== 'defeat') {
      togglePause();
    }
  });

  // ПК: мышь управляет башней, если наведена на поле боя.
  // Service worker (офлайн).
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// ---------------------------------------------------------------- Старт
function init() {
  bindUi();
  renderMenu();
  show('menu');
  // Авто-пауза при потере фокуса вкладки.
  window.addEventListener('blur', () => {
    if (app.screen === 'battle' && !app.paused) togglePause();
  });
}

init();

// Отладка из консоли: window.WTP.battle
window.WTP = app;
