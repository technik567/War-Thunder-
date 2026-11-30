// Универсальный ввод: виртуальные джойстики (мышь/палец), клавиатура (WASD) и кнопки действий.
// Это DOM-модуль, поэтому в браузере он подключается отдельно от чистой игровой логики.

export class Input {
  /**
   * @param {HTMLElement} root корневой элемент HUD
   * @param {{onAction: (id: string, down: boolean) => void, onPause: () => void, onGamepadMode?: (on: boolean) => void}} hooks
   */
  constructor(root, hooks = {}) {
    this.root = root;
    this.hooks = hooks;
    this.stickMove = { x: 0, y: 0 };
    this.stickAim = { x: 0, y: 0 };
    this.keys = new Set();
    this.pressed = new Set();
    this._sticks = new Map();

    this._bindStick(root.querySelector('#stick-move'), 'move');
    this._bindStick(root.querySelector('#stick-aim'), 'aim');
    this._bindButtons(root);
    this._bindKeyboard();
  }

  /** Зажатая виртуальная кнопка (огонь / перезарядка). */
  held(id) {
    return this.pressed.has(id);
  }

  /** Кнопка была нажата в этом кадре (edge-trigger). */
  consumePress(id) {
    if (!this.pressed.has(id)) return false;
    this.pressed.delete(id);
    return true;
  }

  /** Сбрасывает ввод — полезно при паузе и смене экрана. */
  reset() {
    this.stickMove.x = this.stickMove.y = 0;
    this.stickAim.x = this.stickAim.y = 0;
    this.keys.clear();
    this.pressed.clear();
    for (const el of this.root.querySelectorAll('.stick .stick-knob')) {
      el.style.transform = 'translate(-50%, -50%)';
    }
    for (const el of this.root.querySelectorAll('.hud-btn.active')) el.classList.remove('active');
  }

  get moveX() {
    let v = this.stickMove.x;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) v -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) v += 1;
    return Math.max(-1, Math.min(1, v));
  }

  get moveY() {
    // Вверх по экрану (джойстик) = вперёд по танку.
    let v = -this.stickMove.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) v += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) v -= 1;
    return Math.max(-1, Math.min(1, v));
  }

  get aimX() {
    return this.stickAim.x;
  }

  get aimY() {
    return this.stickAim.y;
  }

  _bindStick(el, kind) {
    if (!el) return;
    const knob = el.querySelector('.stick-knob');
    const state = { id: null, nx: 0, ny: 0 };
    this._sticks.set(kind, state);
    const radius = () => el.getBoundingClientRect().width * 0.34;

    const update = (clientX, clientY) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const len = Math.hypot(dx, dy);
      const max = radius();
      if (len > max) {
        dx = (dx / len) * max;
        dy = (dy / len) * max;
      }
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      state.nx = dx / max;
      state.ny = dy / max;
      const target = kind === 'move' ? this.stickMove : this.stickAim;
      target.x = state.nx;
      target.y = state.ny;
    };

    const start = (e) => {
      if (state.id !== null) return;
      state.id = e.pointerId;
      el.setPointerCapture(e.pointerId);
      el.classList.add('active');
      update(e.clientX, e.clientY);
      e.preventDefault();
    };
    const move = (e) => {
      if (e.pointerId !== state.id) return;
      update(e.clientX, e.clientY);
      e.preventDefault();
    };
    const end = (e) => {
      if (e.pointerId !== state.id) return;
      state.id = null;
      state.nx = state.ny = 0;
      knob.style.transform = 'translate(-50%, -50%)';
      el.classList.remove('active');
      const target = kind === 'move' ? this.stickMove : this.stickAim;
      target.x = 0;
      target.y = 0;
    };

    el.addEventListener('pointerdown', start);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  _bindButtons(root) {
    for (const btn of root.querySelectorAll('[data-action]')) {
      const id = btn.dataset.action;
      const down = (e) => {
        e.preventDefault();
        this.pressed.add(id);
        btn.classList.add('active');
        if (this.hooks.onAction) this.hooks.onAction(id, true);
      };
      const up = (e) => {
        e.preventDefault();
        this.pressed.delete(id);
        btn.classList.remove('active');
        if (this.hooks.onAction) this.hooks.onAction(id, false);
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    const pause = root.querySelector('#btn-pause');
    if (pause) pause.addEventListener('click', () => this.hooks.onPause && this.hooks.onPause());
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      // На iOS клавиатуры нет, а на десктопе это удобный бонус.
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      if (e.code === 'Space') this.pressed.add('fire');
      if (e.code === 'KeyR') this.pressed.add('reload');
      if (e.code === 'Escape' || e.code === 'KeyP') this.hooks.onPause && this.hooks.onPause();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.pressed.delete('fire');
    });
    window.addEventListener('blur', () => this.reset());
  }
}
