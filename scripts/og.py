#!/usr/bin/env python3
"""Картинки превью, аватар и значок сайта. Запуск: python3 scripts/og.py <аватар.jpg>
Нужны Pillow и шрифт Inter (статические начертания, путь ниже)."""
import sys
from PIL import Image, ImageDraw, ImageFont

FONTS = '/usr/share/fonts/opentype/inter/'
OUT = 'web/site/'
BG, INK, MUTED, ACCENT, PLUM = '#F4F5F7', '#20242C', '#5B6270', '#5542C7', '#542A4D'
SCALE = [('#211638', 1.0), ('#493296', 0.75), ('#6755BA', 0.5), ('#897EC9', 0.34)]
S = 2  # рисуем вдвое крупнее и уменьшаем: края гладкие

def font(weight, size):
    return ImageFont.truetype(f'{FONTS}Inter-{weight}.otf', size * S)

def circle(img, size):
    side = min(img.size)
    sq = img.crop(((img.width - side) // 2, (img.height - side) // 2, (img.width + side) // 2, (img.height + side) // 2)).resize((size * 4, size * 4), Image.LANCZOS)
    mask = Image.new('L', sq.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, sq.width - 1, sq.height - 1), fill=255)
    out = Image.new('RGBA', sq.size, (0, 0, 0, 0))
    out.paste(sq, (0, 0), mask)
    return out.resize((size, size), Image.LANCZOS)

def og(avatar, name, title, year, sub):
    W, H = 1200 * S, 630 * S
    im = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(im)
    x = 72 * S
    av = circle(avatar, 84 * S)
    im.paste(av, (x, 56 * S), av)
    f = font('Bold', 34)
    tx, ty = x + 104 * S, 56 * S + 42 * S
    d.text((tx, ty), 'streamingverse', font=f, fill=PLUM, anchor='lm')
    d.text((tx + d.textlength('streamingverse', font=f), ty), '/score', font=f, fill=ACCENT, anchor='lm')
    f = font('Bold', 104)
    d.text((x, 372 * S), title + ' ', font=f, fill=INK, anchor='ls')
    d.text((x + d.textlength(title + ' ', font=f), 372 * S), year, font=f, fill=ACCENT, anchor='ls')
    f = font('Regular', 44)
    assert d.textlength(sub, font=f) < W - 2 * x, f'подпись не влезает в строку: {sub}'
    d.text((x, 446 * S), sub, font=f, fill=MUTED, anchor='ls')
    # полоса отметок: шкала сайта, столбики разной высоты по общей нижней линии
    base, w, gap, full = 566 * S, 28 * S, 10 * S, 44 * S
    cx = x
    for (col, k), n in zip(SCALE, (3, 6, 9, 5)):
        for _ in range(n):
            hgt = int(full * k)
            d.rounded_rectangle((cx, base - hgt, cx + w, base), radius=5 * S, fill=col)
            cx += w + gap
    for _ in range(6):
        hgt = int(full * 0.75)
        d.rounded_rectangle((cx + 2 * S, base - hgt + 2 * S, cx + w - 2 * S, base - 2 * S), radius=4 * S, outline=ACCENT, width=4 * S)
        cx += w + gap
    im.resize((1200, 630), Image.LANCZOS).save(OUT + name, optimize=False)

def main():
    avatar = Image.open(sys.argv[1]).convert('RGB')
    circle(avatar, 112).save(OUT + 'avatar.png')
    circle(avatar, 64).save(OUT + 'favicon.png')
    touch = Image.new('RGB', (180, 180), '#3B1F3A')
    a = circle(avatar, 180); touch.paste(a, (0, 0), a); touch.save(OUT + 'apple-touch-icon.png')
    og(avatar, 'og-ru.png', 'Итоги года', '2026', 'Фильмы и сериалы по спискам критиков')
    og(avatar, 'og-en.png', 'Best of', '2026', 'TV and film picks from critics')
    og(avatar, 'og-film-ru.png', 'Фильмы года', '2026', 'Сводный рейтинг по спискам критиков')
    og(avatar, 'og-film-en.png', 'Films of', '2026', 'An aggregate of critics’ year-end lists')

main()
