// Небольшие математические и общие хелперы, которые используются и в игре, и в тестах.

export const TAU = Math.PI * 2;

export const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/** Плавное сглаживание кадра, не зависящее от FPS. */
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));

export const rand = (min, max) => min + Math.random() * (max - min);
export const randInt = (min, max) => Math.floor(rand(min, max + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

/** Приводит угол к диапазону (-PI, PI]. */
export function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Кратчайший поворот от a к b. */
export function angleDelta(a, b) {
  return wrapAngle(b - a);
}

export function normalize(x, y) {
  const len = Math.hypot(x, y);
  if (len < 1e-6) return [0, 0];
  return [x / len, y / len];
}

/** Метод «Монте-Карло»: вероятность попадания в круг радиуса r при разбросе sigma (Гаусс). */
export function hitChance(sigma, r) {
  if (sigma <= 0.0001) return 1;
  const p = 1 - Math.exp(-(r * r) / (2 * sigma * sigma));
  return clamp(p, 0, 1);
}

/** Смещение точки попадания гауссовым разбросом относительно центра. */
export function gaussianOffset(sigma) {
  const u = Math.max(Math.random(), 1e-9);
  const v = Math.random();
  const mag = sigma * Math.sqrt(-2 * Math.log(u));
  const ang = v * TAU;
  return [Math.cos(ang) * mag, Math.sin(ang) * mag];
}

/** Делит массив на count примерно равных частей. */
export function chunk(arr, count) {
  const out = [];
  const n = Math.max(1, Math.min(count, arr.length));
  for (let i = 0; i < n; i++) {
    const start = Math.round((arr.length * i) / n);
    const end = Math.round((arr.length * (i + 1)) / n);
    out.push(arr.slice(start, end));
  }
  return out;
}

/** Безопасное чтение localStorage (iOS в приватном режиме может кидать исключения). */
export const storage = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
};
