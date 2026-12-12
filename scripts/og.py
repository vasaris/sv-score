#!/usr/bin/env python3
"""Картинки превью, аватар и значок сайта. Запуск: python3 scripts/og.py <аватар.jpg>
Нужны Pillow и шрифт Inter (статические начертания, путь ниже)."""
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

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
    av = circle(avatar, 72 * S)
    im.paste(av, (x, 48 * S), av)
    f = font('Bold', 32)
    tx, ty = x + 90 * S, 48 * S + 36 * S
    d.text((tx, ty), 'streamingverse', font=f, fill=PLUM, anchor='lm')
    d.text((tx + d.textlength('streamingverse', font=f), ty), '/score', font=f, fill=ACCENT, anchor='lm')
    f = font('Bold', 100)
    d.text((x, 292 * S), title + ' ', font=f, fill=INK, anchor='ls')
    d.text((x + d.textlength(title + ' ', font=f), 292 * S), year, font=f, fill=ACCENT, anchor='ls')
    f = font('Regular', 42)
    assert d.textlength(sub, font=f) < W - 2 * x, f'подпись не влезает в строку: {sub}'
    d.text((x, 356 * S), sub, font=f, fill=MUTED, anchor='ls')

    # Верх таблицы рейтинга, размытый: видно, что внутри список с местами и баллами, но без настоящих названий —
    # картинка не устаревает, когда рейтинг меняется.
    top, left, right, row = 404 * S, x, W - x, 92 * S
    rows = Image.new('RGB', (W, H), '#FFFFFF')
    r = ImageDraw.Draw(rows)
    fnum, fscore = font('SemiBold', 34), font('SemiBold', 40)
    posters = ['#542A4D', '#5542C7', '#897EC9']
    widths = [(360, 190), (270, 240), (420, 150)]
    marks = [(7, 5, 4, 2), (3, 5, 5, 2), (1, 4, 5, 3)]
    scores = ['188,0', '101,0', '89,6']
    for i in range(3):
        y = top + i * row
        if i:
            r.line((left, y, right, y), fill='#DCDFE6', width=2 * S)
        cy = y + row // 2
        r.text((left + 40 * S, cy), str(i + 1), font=fnum, fill=INK, anchor='mm')
        r.rounded_rectangle((left + 84 * S, cy - 34 * S, left + 130 * S, cy + 34 * S), radius=5 * S, fill=posters[i])
        tw, mw = widths[i]
        r.rounded_rectangle((left + 156 * S, cy - 22 * S, left + (156 + tw) * S, cy - 2 * S), radius=6 * S, fill=INK)
        r.rounded_rectangle((left + 156 * S, cy + 12 * S, left + (156 + mw) * S, cy + 24 * S), radius=5 * S, fill='#A9AFBA')
        # полоса голосов, как на сайте: закрашенная часть — издания, назвавшие тайтл
        bx, bw, bh = left + 560 * S, 300 * S, 18 * S
        r.rounded_rectangle((bx, cy - bh // 2, bx + bw, cy + bh // 2), radius=6 * S, fill='#E9EBF0')
        px = bx
        for (col, _), n in zip(SCALE, marks[i]):
            seg = int(bw * n / 20)
            r.rectangle((px, cy - bh // 2, px + seg - 2 * S, cy + bh // 2), fill=col)
            px += seg
        r.text((right - 36 * S, cy), scores[i], font=fscore, fill=INK, anchor='rm')
    rows = rows.filter(ImageFilter.GaussianBlur(4.5 * S))
    card = Image.new('L', (W, H), 0)
    ImageDraw.Draw(card).rounded_rectangle((left, top, right, H + 60 * S), radius=18 * S, fill=255)
    im.paste(rows, (0, 0), card)
    d.rounded_rectangle((left, top, right, H + 60 * S), radius=18 * S, outline='#DCDFE6', width=2 * S)
    # нижний край уходит в фон
    fade = Image.new('L', (1, H), 0)
    for yy in range(H):
        t = (yy - (H - 120 * S)) / (120 * S)
        fade.putpixel((0, yy), int(255 * max(0, min(1, t)) * 0.92))
    im.paste(Image.new('RGB', (W, H), BG), (0, 0), fade.resize((W, H)))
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
    og(avatar, 'og-anime-ru.png', 'Аниме года', '2026', 'Сводный рейтинг по спискам критиков')
    og(avatar, 'og-anime-en.png', 'Anime of', '2026', 'An aggregate of critics’ year-end lists')

main()
