#!/usr/bin/env python3
"""Генерирует иконки PWA в стиле «танк на закате».

Рисуем в 4x размере и уменьшаем — так получается аккуратное сглаживание.
Запуск: python3 tools/gen_icons.py  (нужен Pillow)
"""
import math
import os

from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "icons")
os.makedirs(OUT, exist_ok=True)

SS = 4  # суперсэмплинг для гладких краёв


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_icon(size, maskable=False):
    S = size * SS
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")

    # --- Фон: вертикальный градиент от оливкового к почти чёрному ---
    top = (52, 66, 44)
    mid = (38, 46, 32)
    bot = (16, 20, 14)
    for y in range(S):
        t = y / (S - 1)
        c = lerp(top, mid, t / 0.55) if t < 0.55 else lerp(mid, bot, (t - 0.55) / 0.45)
        d.line([(0, y), (S, y)], fill=c + (255,))

    pad = S * (0.16 if maskable else 0.0)

    # --- Солнце с мягким ореолом (отдельный слой + размытие) ---
    sun_r = S * 0.155
    sun_x, sun_y = S * 0.70, S * 0.30
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow, "RGBA")
    for mult, alpha in [(2.35, 90), (1.75, 110), (1.35, 130)]:
        r = sun_r * mult
        gd.ellipse([sun_x - r, sun_y - r, sun_x + r, sun_y + r], fill=(255, 190, 110, alpha))
    glow = glow.filter(ImageFilter.GaussianBlur(S * 0.05))
    img.alpha_composite(glow)

    # Пара облачных полос
    for (cx, cy, cw, ch, a) in [
        (S * 0.20, S * 0.21, S * 0.30, S * 0.024, 60),
        (S * 0.28, S * 0.27, S * 0.18, S * 0.017, 44),
        (S * 0.64, S * 0.12, S * 0.26, S * 0.02, 52),
    ]:
        d.rounded_rectangle([cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2], radius=ch / 2,
                            fill=(255, 236, 205, a))

    # Диск солнца (чуть подкрашен)
    d.ellipse([sun_x - sun_r, sun_y - sun_r, sun_x + sun_r, sun_y + sun_r],
              fill=(255, 224, 158, 255))
    d.ellipse([sun_x - sun_r * 0.9, sun_y - sun_r * 0.9, sun_x + sun_r * 0.9, sun_y + sun_r * 0.9],
              fill=(255, 232, 176, 255))

    # --- Земля ---
    horizon = S * 0.735
    d.rectangle([0, horizon, S, S], fill=(47, 44, 30, 255))
    d.rectangle([0, horizon, S, horizon + S * 0.012], fill=(86, 78, 48, 255))
    # Дальние холмы мягкими кругами
    for (hx, hr) in [(S * 0.16, S * 0.30), (S * 0.50, S * 0.36), (S * 0.86, S * 0.30)]:
        d.ellipse([hx - hr, horizon - hr * 0.40, hx + hr, horizon + hr * 0.60],
                  fill=(44, 49, 31, 255))

    # --- Танк в профиль ---
    cx = S * 0.50
    base_y = S * 0.735 + pad * 0.35
    tank_w = S * (0.72 if not maskable else 0.62)
    k = tank_w / 100.0  # масштаб: танк описан в координатах 100x46

    def P(x, y):
        # локальные координаты танка -> пиксели
        return (cx + (x - 50) * k, base_y + (y - 46) * k)

    # Тень под танком
    d.ellipse([P(4, 47)[0], P(4, 47)[1] - 1.5 * k, P(98, 47)[0], P(98, 47)[1] + 3.5 * k],
              fill=(120, 108, 74, 110))

    hull = (116, 132, 76, 255)
    hull_dark = (86, 99, 56, 255)
    hull_light = (150, 166, 98, 255)
    track = (34, 38, 28, 255)
    wheel = (62, 68, 47, 255)

    # Гусеницы (наклонная лента)
    d.rounded_rectangle([P(2, 36)[0], P(2, 36)[1], P(98, 46)[0], P(98, 46)[1]],
                        radius=4 * k, fill=track)
    # Катки
    for wx in (14, 26, 38, 50, 62, 74, 86):
        r = 4.0 * k
        px, py = P(wx, 41)
        d.ellipse([px - r, py - r, px + r, py + r], fill=wheel)
        r2 = 1.7 * k
        d.ellipse([px - r2, py - r2, px + r2, py + r2], fill=(40, 44, 32, 255))
    # Нижняя кромка гусеницы
    d.rounded_rectangle([P(4, 45)[0], P(4, 45)[1], P(96, 47.4)[0], P(96, 47.4)[1]],
                        radius=1.6 * k, fill=(24, 27, 20, 255))

    # Верхняя наклонная ветвь гусеницы
    d.rounded_rectangle([P(6, 35.2)[0], P(6, 35.2)[1], P(94, 38.2)[0], P(94, 38.2)[1]],
                        radius=1.4 * k, fill=(52, 57, 40, 255))

    # Корпус: трапеция с наклонным лбом
    hull_pts = [P(8, 20), P(66, 20), P(80, 25), P(86, 35.5), P(12, 35.5), P(6, 30)]
    d.polygon(hull_pts, fill=hull)
    # Верхняя плоскость (свет)
    d.polygon([P(8, 20), P(66, 20), P(72, 23.4), P(10, 23.4)], fill=hull_light)
    # Лобовой лист (тень)
    d.polygon([P(66, 20), P(80, 25), P(86, 35.5), P(72, 23.4)], fill=hull_dark)
    # Бортовая линия
    d.line([P(12, 35.5), P(86, 35.5)], fill=(70, 80, 46, 255), width=max(1, int(1.1 * k)))

    # Башня: скруглённая, сидит на корпусе
    tor = [P(30, 9), P(62, 9), P(70, 14), P(66, 19.6), P(28, 19.6), P(24, 14)]
    d.polygon(tor, fill=hull)
    d.polygon([P(30, 9), P(62, 9), P(66, 12), P(29, 12)], fill=hull_light)
    d.polygon([P(62, 9), P(70, 14), P(66, 19.6), P(64, 12.6)], fill=hull_dark)
    # Командирская башенка
    d.ellipse([P(36, 6)[0], P(36, 6)[1], P(46, 12)[0], P(46, 12)[1]], fill=hull_dark)
    d.ellipse([P(37.4, 7.0)[0], P(37.4, 7.0)[1], P(43.6, 11.0)[0], P(43.6, 11.0)[1]],
              fill=hull_light)

    # Ствол с дульным тормозом — смотрит вправо-вверх
    barrel = [P(64, 10.6), P(99, 5.4), P(99, 8.0), P(64, 13.6)]
    d.polygon(barrel, fill=(58, 64, 44, 255))
    d.polygon([P(64, 10.6), P(99, 5.4), P(99, 6.6), P(64, 11.7)], fill=(80, 88, 60, 255))
    # Дульный тормоз
    d.rounded_rectangle([P(96, 4.2)[0], P(96, 4.2)[1], P(99.6, 8.9)[0], P(99.6, 8.9)[1]],
                        radius=0.8 * k, fill=(44, 48, 33, 255))

    # Нашивка «звезда»
    star_cx, star_cy = P(44, 29)
    star = []
    for i in range(10):
        ang = -math.pi / 2 + i * math.pi / 5
        rr = (3.3 if i % 2 == 0 else 1.45) * k
        star.append((star_cx + math.cos(ang) * rr, star_cy + math.sin(ang) * rr))
    d.polygon(star, fill=(232, 214, 165, 255))

    return img.resize((size, size), Image.LANCZOS)


def main():
    draw_icon(192).save(os.path.join(OUT, "icon-192.png"))
    draw_icon(512).save(os.path.join(OUT, "icon-512.png"))
    draw_icon(512, maskable=True).save(os.path.join(OUT, "icon-maskable-512.png"))
    draw_icon(64).save(os.path.join(OUT, "favicon-64.png"))
    print("Иконки созданы в", OUT)


if __name__ == "__main__":
    main()
