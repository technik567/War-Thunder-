// Игровые данные: танки и карты. Значения подобраны так, чтобы бой длился 2–4 минуты.
// Все характеристики — в «игровых» единицах: HP, метры/сек, секунды, метры.

export const TANKS = {
  lt: {
    id: 'lt',
    name: '«Вихрь»',
    klass: 'Лёгкий танк',
    role: 'scout',
    desc: 'Быстрый разведчик. Отличная динамика, слабая броня — побеждай за счёт манёвра.',
    hp: 520,
    hull: { len: 5.0, wid: 3.0 },
    mass: 14,
    engine: 520,       // л.с. — влияет на разгон
    accel: 9.5,        // м/с²
    maxSpeed: 14.5,    // м/с
    turnRate: 2.4,     // рад/с на месте
    speedRetainTurn: 0.55,
    gun: {
      name: '60 мм автопушка',
      damage: 56,
      reload: 2.6,
      yaw: Math.PI * 0.9,
      pitchMin: -0.10,
      pitchMax: 0.22,
      pitchSpeed: 1.4,
      dispersion: { move: 0.048, idle: 0.013, aimMax: 0.012 },
      velocity: 80,
      splash: 0
    },
    turret: { len: 2.2, wid: 1.35, field: Math.PI, speed: 3.6 },
    palette: { body: '#7f8f4e', dark: '#5c6a35', light: '#a2b068', track: '#2f3324' }
  },
  mt: {
    id: 'mt',
    name: '«Т-34М»',
    klass: 'Средний танк',
    role: 'brawler',
    desc: 'Универсальный боец: приемлемая скорость, крепкий корпус и мощное орудие.',
    hp: 950,
    hull: { len: 5.8, wid: 3.3 },
    mass: 30,
    engine: 760,
    accel: 7.2,
    maxSpeed: 11,
    turnRate: 1.6,
    speedRetainTurn: 0.42,
    gun: {
      name: '85 мм пушка',
      damage: 205,
      reload: 4.6,
      yaw: Math.PI * 0.85,
      pitchMin: -0.12,
      pitchMax: 0.26,
      pitchSpeed: 1.1,
      dispersion: { move: 0.045, idle: 0.012, aimMax: 0.008 },
      velocity: 90,
      splash: 0
    },
    turret: { len: 2.3, wid: 1.5, field: Math.PI, speed: 2.6 },
    palette: { body: '#5f7a5a', dark: '#42583f', light: '#7d9a73', track: '#2b3428' }
  },
  ht: {
    id: 'ht',
    name: '«Гранит»',
    klass: 'Тяжёлый танк',
    role: 'heavy',
    desc: 'Плавучая крепость. Медлительный, но переживёт почти всё и ударит очень больно.',
    hp: 1500,
    hull: { len: 6.8, wid: 3.8 },
    mass: 52,
    engine: 850,
    accel: 4.4,
    maxSpeed: 7.6,
    turnRate: 1.0,
    speedRetainTurn: 0.3,
    gun: {
      name: '122 мм гаубица',
      damage: 420,
      reload: 10.2,
      yaw: Math.PI * 0.7,
      pitchMin: -0.08,
      pitchMax: 0.2,
      pitchSpeed: 0.9,
      dispersion: { move: 0.055, idle: 0.016, aimMax: 0.004 },
      velocity: 70,
      splash: 1.1
    },
    turret: { len: 2.5, wid: 1.85, field: Math.PI, speed: 1.7 },
    palette: { body: '#7d6a55', dark: '#5b4b3b', light: '#9c866d', track: '#2e2822' }
  }
};

export const TANK_ORDER = ['lt', 'mt', 'ht'];

// Составы ботов по волнам. index — номер волны (0-based), последняя повторяется.
export const WAVES = [
  { tanks: ['lt'], skill: 0.16, title: 'Разведка' },
  { tanks: ['lt', 'lt'], skill: 0.24, title: 'Патруль' },
  { tanks: ['lt', 'mt'], skill: 0.32, title: 'Штурмовой отряд' },
  { tanks: ['mt', 'ht'], skill: 0.42, title: 'Бронированный кулак' },
  { tanks: ['ht', 'mt', 'lt'], skill: 0.5, title: 'Последний рубеж' }
];

// Улучшения, которые выбираются между волнами (в духе модулей из War Thunder Mobile).
export const UPGRADES = [
  { id: 'ap', icon: '⚔️', title: 'Бронебойные', desc: '+12% урона орудия' },
  { id: 'loader', icon: '🔄', title: 'Заряжающий', desc: '-12% времени перезарядки' },
  { id: 'engine', icon: '⚙️', title: 'Форсаж', desc: '+10% скорости и разгона' },
  { id: 'armor', icon: '🛡️', title: 'Навесная броня', desc: '+18% прочности корпуса' },
  { id: 'stabilizer', icon: '🎯', title: 'Стабилизатор', desc: '-25% разброса в движении' },
  { id: 'repair', icon: '🔧', title: 'Ремонтная бригада', desc: '+50% ремонта между волнами' },
  { id: 'turret', icon: '🌀', title: 'Электропривод', desc: '+30% скорости башни' },
  { id: 'optics', icon: '🔭', title: 'Оптика', desc: 'Враги видны на миникарте точнее' }
];

export const MAPS = {
  village: {
    id: 'village',
    name: 'Деревня «Борки»',
    desc: 'Непростой рельеф, много укрытий. Классика для засад.',
    waveOffset: 0,
    walls: [
      { x: -6, z: 5, w: 11, d: 0.9, h: 0.5 },    // околица
      { x: 7, z: -11, w: 0.9, d: 10, h: 0.5 },
      { x: 18, z: 7, w: 7, d: 0.9, h: 0.5 },
      { x: -17, z: -13, w: 8, d: 1, h: 0.5 }
    ],
    props: [
      { type: 'house', x: -13, z: 9, rot: 0.2, w: 6, d: 4.6, h: 2.6 },
      { type: 'house', x: 12, z: -9, rot: -0.3, w: 5.4, d: 4.4, h: 2.4, fallen: true },
      { type: 'house', x: -20, z: -12, rot: 1.1, w: 6.4, d: 4.2, h: 2.7 },
      { type: 'house', x: 22, z: 12, rot: -0.6, w: 7, d: 5, h: 2.8, fallen: true },
      { type: 'house', x: -3, z: -20, rot: 0.5, w: 5, d: 4, h: 2.3 },
      { type: 'hay', x: 0, z: 0, rot: 0.3, w: 2, d: 1.3, h: 0.9 },
      { type: 'hay', x: 15, z: 3, rot: 1.2, w: 2, d: 1.3, h: 0.9 },
      { type: 'hay', x: -8, z: -6, rot: -0.4, w: 1.8, d: 1.2, h: 0.8 },
      { type: 'tree', x: 5, z: 10 },
      { type: 'tree', x: -16, z: 2 },
      { type: 'tree', x: 19, z: -18 },
      { type: 'tree', x: -11, z: 19 },
      { type: 'tree', x: 2, z: -13 },
      { type: 'tree', x: 25, z: -4 },
      { type: 'tree', x: -24, z: 5 },
      { type: 'tree', x: 9, z: 20 },
      { type: 'tree', x: -21, z: 20 },
      { type: 'tree', x: 24, z: -22 }
    ],
    grass: { x: 0, z: 0, rx: 32, rz: 22 }
  },
  dunes: {
    id: 'dunes',
    name: 'Пустынные дюны',
    desc: 'Открытые пространства. Держи дистанцию — или умри.',
    waveOffset: 2,
    walls: [{ x: -2, z: 14, w: 10, d: 0.9, h: 0.45 }],
    props: [
      { type: 'rock', x: -14, z: 6, r: 1.9, h: 1.6 },
      { type: 'rock', x: 16, z: -4, r: 2.2, h: 1.9 },
      { type: 'rock', x: 6, z: 18, r: 1.6, h: 1.2 },
      { type: 'rock', x: -22, z: -8, r: 2.4, h: 2.1 },
      { type: 'rock', x: 24, z: 10, r: 2, h: 1.7 },
      { type: 'rock', x: -6, z: -18, r: 1.8, h: 1.5 },
      { type: 'rock', x: 2, z: -6, r: 1.4, h: 1.1 },
      { type: 'crate', x: 10, z: 6, rot: 0.4, w: 1.4, d: 1.4, h: 1.1 },
      { type: 'crate', x: -10, z: -2, rot: -0.2, w: 1.4, d: 1.4, h: 1.1 },
      { type: 'palm', x: -18, z: 15 },
      { type: 'palm', x: 20, z: -14 },
      { type: 'palm', x: 28, z: 2 },
      { type: 'palm', x: -28, z: -18 }
    ],
    grass: { x: 0, z: 0, rx: 30, rz: 24 }
  },
  town: {
    id: 'town',
    name: 'Городок «Киров»',
    desc: 'Узкие улицы и здания-крепости. Бой на ближней дистанции.',
    waveOffset: 1,
    walls: [
      { x: 0, z: -4, w: 8, d: 0.8, h: 0.5 },
      { x: -10, z: 8, w: 0.8, d: 8, h: 0.5 }
    ],
    props: [
      { type: 'house', x: -15, z: 0, rot: 0, w: 8, d: 5, h: 3.2 },
      { type: 'house', x: 15, z: 2, rot: 0, w: 8, d: 5, h: 3.2 },
      { type: 'house', x: 0, z: -14, rot: 0.1, w: 9, d: 5, h: 3.4, fallen: true },
      { type: 'house', x: -4, z: 14, rot: -0.15, w: 7, d: 4.5, h: 3 },
      { type: 'house', x: 14, z: -16, rot: 0.4, w: 6, d: 4.5, h: 2.8, fallen: true },
      { type: 'house', x: -20, z: -18, rot: 0.8, w: 5, d: 4, h: 2.6 },
      { type: 'crate', x: 6, z: 6, rot: 0.3, w: 1.6, d: 1.6, h: 1.2 },
      { type: 'crate', x: -6, z: -8, rot: -0.5, w: 1.5, d: 1.5, h: 1.1 },
      { type: 'crate', x: 8, z: 8, rot: 1.0, w: 1.2, d: 1.2, h: 1.0 },
      { type: 'tree', x: 22, z: 18 },
      { type: 'tree', x: -24, z: 14 }
    ],
    grass: { x: 0, z: 0, rx: 26, rz: 26 }
  }
};

export const COLS = 32;
export const ROWS = 22;
export const CELL = 3.2;   // метров на клетку арены
