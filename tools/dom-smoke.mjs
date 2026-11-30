// Смоук-тест интерфейса без браузера: минимальный DOM + canvas-заглушки.
// Запускаем настоящий main.js и проверяем меню, ангар, карты, старт боя, паузу и клавиатуру.
// Запуск: node tools/dom-smoke.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const errors = [];

// ---------------------------------------------------------------- Минимальный DOM
class ClassList {
  constructor() { this.set = new Set(); }
  add(...c) { c.forEach((x) => this.set.add(x)); }
  remove(...c) { c.forEach((x) => this.set.delete(x)); }
  toggle(c, force) {
    const on = force === undefined ? !this.set.has(c) : !!force;
    if (on) this.set.add(c); else this.set.delete(c);
    return on;
  }
  contains(c) { return this.set.has(c); }
}

const all = [];

class El {
  constructor(tag) {
    all.push(this);
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parent = null;
    this.attributes = {};
    this.dataset = {};
    this.style = {};
    this.classList = new ClassList();
    this.listeners = {};
    this._id = '';
    this._text = '';
    this._html = '';
    this.hidden = false;
    this.value = '';
  }
  set id(v) { this._id = v; if (v) registry.set(v, this); }
  get id() { return this._id; }
  set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classList.set].join(' '); }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text; }
  set innerHTML(v) {
    this._html = String(v);
    this.children = [];
    // Вытаскиваем id и канвасы из шаблона, чтобы main.js нашёл элементы.
    for (const m of String(v).matchAll(/id="([^"]+)"/g)) this._adopt(new El('div'), m[1]);
    for (let i = 0; i < (String(v).match(/<canvas/g) || []).length; i++) {
      const c = new El('canvas');
      c.className = 'tank-preview';
      this._adopt(c);
    }
  }
  get innerHTML() { return this._html; }
  _adopt(child, id) {
    if (id) child.id = id;
    child.parent = this;
    this.children.push(child);
  }
  appendChild(child) { this._adopt(child); return child; }
  append(...kids) { kids.forEach((k) => this._adopt(k)); }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  get firstChild() { return this.children[0] || null; }
  get parentElement() { return this.parent; }
  hasAttribute(name) { return name in this.attributes; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
  dispatch(type, event = {}) {
    for (const fn of this.listeners[type] || []) fn({ preventDefault() {}, ...event, target: this });
  }
  click() { this.dispatch('click'); }
  querySelector(sel) { return query(sel, this)[0] || null; }
  querySelectorAll(sel) { return query(sel, this); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 844, height: 390, right: 844, bottom: 390 }; }
  setPointerCapture() {}
  getContext() { return canvasCtx(); }
  get clientWidth() { return 390; }
  get clientHeight() { return 120; }
  get width() { return this._w || 390; }
  set width(v) { this._w = v; }
  get height() { return this._h || 844; }
  set height(v) { this._h = v; }
  focus() {}
}

const registry = new Map();
const gradient = { addColorStop() {} };
function canvasCtx() {
  return new Proxy(
    {},
    {
      get(_, prop) {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => gradient;
        if (prop === 'createPattern') return () => ({});
        if (prop === 'measureText') return () => ({ width: 10 });
        if (prop === 'canvas') return { width: 844, height: 390 };
        return () => {};
      },
      set() { return true; }
    }
  );
}

function query(sel, root) {
  const last = sel.split(/\s+/).pop();
  const out = [];
  const walk = (el) => {
    for (const c of el.children) {
      out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out.filter((c) => {
    if (last.startsWith('.')) return c.classList.contains(last.slice(1));
    if (last.startsWith('#')) return c.id === last.slice(1);
    return c.tagName === last.toUpperCase();
  });
}

// ---------------------------------------------------------------- Разбор настоящего index.html
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
for (const m of html.matchAll(/<(\w+)([^<>]*)>/g)) {
  const tag = m[1];
  const attrs = m[2];
  const idMatch = /id="([^"]+)"/.exec(attrs);
  if (!idMatch || ['meta', 'link', 'title', 'br'].includes(tag)) continue;
  const el = new El(tag);
  el.id = idMatch[1];
  const cls = /class="([^"]+)"/.exec(attrs);
  if (cls) el.className = cls[1];
}
for (const attr of ['data-go', 'data-back', 'data-open', 'data-close']) {
  const re = new RegExp(attr + '="([^"]+)"', 'g');
  for (const m of html.matchAll(re)) {
    const el = new El('button');
    el.attributes[attr] = m[1];
    el.dataset[attr.replace('data-', '')] = m[1];
  }
}
// Стики: input.js ищет вложенный .stick-knob.
for (const id of ['stick-move', 'stick-aim']) {
  const stick = registry.get(id);
  const knob = new El('div');
  knob.className = 'stick-knob';
  stick.appendChild(knob);
}

const body = new El('body');
global.document = {
  documentElement: body,
  body,
  getElementById: (id) => registry.get(id) || null,
  querySelector(sel) {
    const m = /^#([\w-]+)$/.exec(sel);
    if (m) return registry.get(m[1]) || null;
    const c = /^\.([\w-]+)$/.exec(sel);
    if (c) return all.find((el) => el.classList.contains(c[1])) || null;
    return null;
  },
  querySelectorAll(sel) {
    if (sel === '.screen') return all.filter((el) => el.classList.contains('screen'));
    const attr = /^\[([\w-]+)\]$/.exec(sel);
    if (attr) return all.filter((el) => el.attributes[attr[1]]);
    return [];
  },
  createElement: (tag) => new El(tag),
  addEventListener(type, fn) { (body.listeners[type] = body.listeners[type] || []).push(fn); },
  hidden: false
};
global.window = {
  devicePixelRatio: 2,
  innerWidth: 844,
  innerHeight: 390,
  listeners: {},
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
};
global.localStorage = {
  store: {},
  getItem(k) { return this.store[k] ?? null; },
  setItem(k, v) { this.store[k] = String(v); }
};
global.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);
Object.defineProperty(global, 'navigator', { value: { serviceWorker: undefined }, configurable: true });
Object.defineProperty(global, 'location', { value: { protocol: 'file:', href: 'file:///index.html' }, configurable: true });
global.HTMLCanvasElement = El;
global.Element = El;

process.on('unhandledRejection', (e) => errors.push(String(e)));
process.on('uncaughtException', (e) => errors.push(String(e.stack || e)));

// ---------------------------------------------------------------- Прогон
const tick = (ms = 120) => new Promise((r) => setTimeout(r, ms));

await import(pathToFileURL(path.join(ROOT, 'src/app/main.js')).href);
const WTP = global.window.WTP;
if (!WTP) throw new Error('WTP не инициализировался');

const go = (target) => all.find((c) => c.attributes['data-go'] === target).click();
const back = (target) => all.find((c) => c.attributes['data-back'] === target)?.click();
const activeScreen = () => all.filter((c) => c.classList.contains('screen') && c.classList.contains('is-active')).map((c) => c.id);

console.log('стартовый экран:', WTP.screen, activeScreen());
go('maps');
console.log('после «В бой»:', WTP.screen, activeScreen());
if (WTP.screen !== 'maps') errors.push('data-go=maps не сработал');
back('menu');
go('garage');
console.log('после «Ангар»:', WTP.screen, activeScreen());
if (WTP.screen !== 'garage') errors.push('data-go=garage не сработал');
go('maps');
if (WTP.screen !== 'maps') errors.push('переход в карты из ангара');

const tankCards = all.filter((c) => c.classList.contains('tank-card'));
if (!tankCards.length) errors.push('ангар пуст');
tankCards[0].click();
const mapCards = all.filter((c) => c.classList.contains('map-card'));
if (!mapCards.length) errors.push('карты не отрисованы');
mapCards[1].click();
console.log('выбрано:', WTP.selectedTank, WTP.selectedMap);

registry.get('btn-start-battle').click();
console.log('старт боя:', WTP.screen, 'фаза:', WTP.battle?.phase);
if (WTP.screen !== 'battle') errors.push('бой не стартовал');
if (!WTP.battle) errors.push('нет объекта боя');

// Волна спавнится через 3 с подготовки.
await tick(3400);
console.log('через 3.4 с: фаза', WTP.battle.phase, 'врагов', WTP.battle.enemies.length);
if (!WTP.battle.waveActive) errors.push('волна не заспавнилась');

// Клавиатура: W — вперёд, Esc — пауза.
const keydown = global.window.listeners.keydown || [];
if (!keydown.length) errors.push('клавиатура не подключена');
const player = WTP.battle.player;
const x0 = player.x;
const z0 = player.z;
for (const fn of keydown) fn({ code: 'KeyW', preventDefault() {} });
await tick(900);
for (const fn of global.window.listeners.keyup || []) fn({ code: 'KeyW' });
const moved = Math.hypot(player.x - x0, player.z - z0);
console.log('проехали по W:', moved.toFixed(2), 'м');
if (moved < 1) errors.push('танк не едет по клавише W');

for (const fn of keydown) fn({ code: 'Escape', preventDefault() {} });
await tick();
console.log('пауза по Esc:', WTP.paused, 'оверлей:', registry.get('overlay-pause').classList.contains('show'));
if (!WTP.paused) errors.push('Esc не ставит паузу');
registry.get('btn-resume').click();
await tick();
console.log('после «Продолжить»: paused =', WTP.paused);
if (WTP.paused) errors.push('пауза не снимается');

// Финальная зачистка: не должно быть исключений внутри игрового цикла.
console.log('ошибки:', errors.length ? errors : 'нет');
process.exit(errors.length ? 1 : 0);
