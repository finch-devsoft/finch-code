#!/usr/bin/env python3
"""Generate brandkits (icons, favicons, logos, social cards, brand.json, zips)
for every Finch IDE in products/*.json.

Uses the master Finch bird silhouette (assets/logo-mark.png) so every IDE brandkit
shares Finch DNA with its own color identity.
"""
import json
import math
import os
import shutil
import zipfile
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRODUCTS_DIR = os.path.join(ROOT, 'products')
OUT_ROOT = os.path.join(ROOT, 'brandkits')
ZIPS_DIR = os.path.join(OUT_ROOT, 'zips')
BIRD_PATH = os.path.join(ROOT, 'assets', 'logo-mark.png')

FONT_BOLD = '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf'
if not os.path.exists(FONT_BOLD):
    FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
FONT_REG = '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'
if not os.path.exists(FONT_REG):
    FONT_REG = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'


def hex_rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def lum(rgb):
    vals = []
    for c in rgb:
        x = c / 255.0
        vals.append(x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4)
    return 0.2126 * vals[0] + 0.7152 * vals[1] + 0.0722 * vals[2]


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def load_bird(color):
    im = Image.open(BIRD_PATH).convert('RGBA')
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    alpha = im.getchannel('A')
    out = Image.new('RGBA', im.size, color + (0,))
    out.putalpha(alpha)
    return out


def rounded_mask(size, radius):
    m = Image.new('L', size, 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius=radius, fill=255)
    return m


def gradient(size, c1, c2, radius=0, dark_tint=0.12):
    w, h = size
    base = Image.new('RGBA', size)
    px = base.load()
    # precompute rows for speed
    dark = hex_rgb('#0b0f14')
    c1t = lerp(c1, dark, dark_tint)
    c2t = lerp(c2, dark, max(dark_tint, 0.18))
    denom = (w + h) or 1
    for y in range(h):
        row_c = [lerp(c1t, c2t, (x + y) / denom) for x in range(w)]
        for x in range(w):
            r, g, b = row_c[x]
            px[x, y] = (r, g, b, 255)
    if radius > 0:
        m = rounded_mask(size, radius)
        base.putalpha(m)
    return base


def draw_coffee(draw, cx, cy, scale, color):
    # stylized coffee cup (vector-drawn so no emoji font needed)
    s = scale
    x0, y0 = cx - int(0.42 * s), cy - int(0.28 * s)
    x1, y1 = cx + int(0.32 * s), cy + int(0.32 * s)
    draw.rounded_rectangle((x0, y0, x1, y1), radius=int(0.12 * s), fill=color)
    # handle
    draw.ellipse((x1 - int(0.06 * s), y0 + int(0.06 * s), x1 + int(0.22 * s), y1 - int(0.06 * s)), outline=color, width=max(4, int(0.07 * s)))
    # saucer
    draw.rounded_rectangle((x0 - int(0.14 * s), y1 + int(0.08 * s), x1 + int(0.14 * s), y1 + int(0.18 * s)), radius=int(0.05 * s), fill=color)
    # steam lines
    for off in (-0.18, 0.02, 0.22):
        sx = cx + int(off * s)
        draw.arc((sx - int(0.05 * s), y0 - int(0.34 * s), sx + int(0.09 * s), y0 - int(0.04 * s)), 60, 260, fill=color, width=max(3, int(0.04 * s)))


def fit_font(text, max_w, start_size):
    size = start_size
    while size > 16:
        f = ImageFont.truetype(FONT_BOLD, size)
        bbox = f.getbbox(text)
        w = bbox[2] - bbox[0]
        if w <= max_w:
            return f
        size -= 4
    return ImageFont.truetype(FONT_BOLD, 16)


def make_icon(p, size=1024):
    c1 = hex_rgb(p['accent'])
    c2 = hex_rgb(p['accent2'])
    # use dark base for bright backgrounds to keep contrast, else accent->accent2
    is_bright = lum(c1) > 0.55
    if p['slug'] == 'finch-script':
        # Script brand: sleek dark slate with electric JS yellow accents + cyan bird tint accent
        bg = gradient((size, size), hex_rgb('#1e293b'), hex_rgb('#0f172a'), int(size * 0.22), 0)
        fg = hex_rgb(p['accent'])  # JS yellow
        sub_fg = hex_rgb('#e0f2fe')
    else:
        bg = gradient((size, size), c1, c2, int(size * 0.22), dark_tint=0.05)
        fg = hex_rgb('#0b0f14') if is_bright else (255, 255, 255)
        sub_fg = fg

    # top bird silhouette
    bird = load_bird(fg)
    bw = int(size * 0.62)
    bh = int(bird.height * bw / bird.width)
    bird = bird.resize((bw, bh), Image.LANCZOS)
    bx = (size - bw) // 2
    by = int(size * 0.16)
    bg.alpha_composite(bird, (bx, by))

    d = ImageDraw.Draw(bg)
    if p['slug'] == 'finch-cup-of-java':
        draw_coffee(d, size // 2, int(size * 0.73), int(size * 0.34), sub_fg)
    elif p['slug'] == 'finch-code':
        # Flagship keeps clean Finch mark + ALL pill
        pill_w, pill_h = int(size * 0.40), int(size * 0.16)
        px0 = (size - pill_w) // 2
        py0 = int(size * 0.68)
        d.rounded_rectangle((px0, py0, px0 + pill_w, py0 + pill_h), radius=pill_h // 2, fill=fg)
        f = ImageFont.truetype(FONT_BOLD, int(size * 0.095))
        txt = 'ALL'
        bb = d.textbbox((0, 0), txt, font=f)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        tcol = hex_rgb('#0b0f14') if lum((255, 255, 255)) < 0.5 else (255, 255, 255)
        # fg is white on flagship -> pill white, text dark
        d.text(((size - tw) / 2 - bb[0], py0 + (pill_h - th) / 2 - bb[1]), txt, font=f, fill=(15, 23, 42))
    else:
        mono = p['monogram']
        f = fit_font(mono, int(size * 0.78), int(size * 0.25))
        bb = d.textbbox((0, 0), mono, font=f)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        d.text(((size - tw) / 2 - bb[0], int(size * 0.70) + (int(size * 0.20) - th) / 2 - bb[1]), mono, font=f, fill=sub_fg)

    # subtle inner border highlight
    border = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    bd = ImageDraw.Draw(border)
    bd.rounded_rectangle((2, 2, size - 3, size - 3), radius=int(size * 0.22), outline=(255, 255, 255, 48), width=max(2, size // 256))
    bg.alpha_composite(border)
    return bg


def make_logo(p, icon_img):
    w, h = 1600, 420
    canvas = Image.new('RGBA', (w, h), (11, 15, 20, 255))
    # accent glow bar on left edge
    d = ImageDraw.Draw(canvas)
    icon = icon_img.resize((320, 320), Image.LANCZOS)
    canvas.alpha_composite(icon, (48, 50))
    f_name = fit_font(p['name'], 1160, 108)
    f_tag = fit_font(p['tagline'], 1160, 38)
    d.text((410, 118), p['name'], font=f_name, fill=(245, 247, 250))
    d.text((414, 252), p['tagline'], font=f_tag, fill=hex_rgb(p['accent']))
    return canvas


def make_social(p, icon_img):
    w, h = 1200, 630
    c1 = lerp(hex_rgb(p['accent']), hex_rgb('#0b0f14'), 0.72)
    c2 = lerp(hex_rgb(p['accent2']), hex_rgb('#0b0f14'), 0.86)
    bg = gradient((w, h), c1, c2, 0, 0)
    d = ImageDraw.Draw(bg)
    # accent ribbon top
    d.rectangle((0, 0, w, 10), fill=hex_rgb(p['accent']))
    icon = icon_img.resize((380, 380), Image.LANCZOS)
    bg.alpha_composite(icon, (w - 430, 125))
    f_name = fit_font(p['name'], 740, 84)
    f_sub = fit_font('A Finch Developer Software IDE', 740, 32)
    f_lang = fit_font(' / '.join(p['languages'][:3]) if p['slug'] != 'finch-code' else 'ALL LANGUAGES', 740, 28)
    d.text((60, 150), p['name'], font=f_name, fill=(245, 247, 250))
    d.text((64, 268), p['tagline'][:48], font=fit_font(p['tagline'][:48], 740, 30), fill=(203, 213, 225))
    d.text((64, 350), ' / '.join(p['languages'][:4])[:48] if p['slug'] != 'finch-code' else 'JavaScript · Python · Rust · Go · C++ · Java · +ALL', font=f_lang, fill=hex_rgb(p['accent']))
    d.text((64, 520), 'Free forever  •  finchcode.surge.sh  •  Built-in AI + Docker', font=f_sub, fill=(148, 163, 184))
    return bg.convert('RGB')


def write_icon_svg(p, path):
    # Self-contained SVG icon with embedded bird PNG for full brand fidelity
    bird = load_bird((255, 255, 255))
    import base64, io
    buf = io.BytesIO()
    bird.save(buf, format='PNG')
    b64 = base64.b64encode(buf.getvalue()).decode('ascii')
    mono = 'Jv' if p['slug'] == 'finch-cup-of-java' else p['monogram']
    text_color = '#eab308' if p['slug'] == 'finch-script' else ('#0b0f14' if lum(hex_rgb(p['accent'])) > 0.55 else '#ffffff')
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="{p['accent']}"/>
      <stop offset="100%" stop-color="{p['accent2']}"/>
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="1024" height="1024" rx="225" fill="url(#g)"/>
  <rect x="3" y="3" width="1018" height="1018" rx="222" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="4"/>
  <image x="194" y="170" width="636" height="{int(636 * bird.height / bird.width)}" href="data:image/png;base64,{b64}" style="filter: brightness(0) invert(1);"/>
  <text x="512" y="845" font-family="Inter, Segoe UI, DejaVu Sans, sans-serif" font-weight="800" font-size="230" text-anchor="middle" fill="{text_color}">{mono.replace('&','&amp;').replace('<','&lt;').replace('>','&gt;')}</text>
</svg>'''
    with open(path, 'w') as f:
        f.write(svg)


def main():
    os.makedirs(ZIPS_DIR, exist_ok=True)
    slugs = json.load(open(os.path.join(PRODUCTS_DIR, 'catalog.json')))['products']
    for slug in slugs:
        p = json.load(open(os.path.join(PRODUCTS_DIR, f'{slug}.json')))
        out = os.path.join(OUT_ROOT, slug)
        os.makedirs(out, exist_ok=True)
        icon = make_icon(p, 1024)
        icon.save(os.path.join(out, 'icon.png'))
        for s in (512, 256, 192, 128, 64, 48, 32, 16):
            icon.resize((s, s), Image.LANCZOS).save(os.path.join(out, f'icon-{s}.png'))
        icon.save(os.path.join(out, 'favicon.ico'), format='ICO', sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

        logo = make_logo(p, icon)
        logo.save(os.path.join(out, 'logo.png'))
        logo.convert('RGB').save(os.path.join(out, 'logo-dark-bg.png'))
        social = make_social(p, icon)
        social.save(os.path.join(out, 'brand-card.png'))

        write_icon_svg(p, os.path.join(out, 'icon.svg'))

        brand = {
            "brand": "Finch Developer Software — Finch IDE Family",
            "productName": p['name'],
            "shortName": p['shortName'],
            "slug": slug,
            "monogram": p['monogram'],
            "tagline": p['tagline'],
            "languages": p['languages'],
            "colors": {
                "primary": p['accent'],
                "secondary": p['accent2'],
                "backgroundDark": "#0b0f14",
                "surfaceDark": "#111822",
                "textPrimary": "#f5f7fa",
                "textMuted": "#94a3b8"
            },
            "typography": {
                "brandWordmark": "Noto Sans Bold / Inter Bold / Segoe UI Bold",
                "code": "JetBrains Mono, Fira Code, ui-monospace, monospace"
            },
            "usage": [
                "Keep the Finch bird mark intact — do not stretch or recolor outside brand gradient/monogram.",
                f"{p['name']} primary accent is {p['accent']}; pair with {p['accent2']} on dark backgrounds (#0b0f14).",
                "Use icon.svg / icon.png for app icons and favicon.ico for browser tabs.",
                "All Finch IDEs are free forever for personal, educational, and commercial use."
            ],
            "files": {
                "icon": "icon.png (1024px)",
                "iconSvg": "icon.svg",
                "favicon": "favicon.ico",
                "logo": "logo.png",
                "socialCard": "brand-card.png"
            },
            "website": "https://finchcode.surge.sh",
            "downloads": f"https://finchcode.surge.sh/#downloads-{slug}",
            "brandKitZip": f"https://github.com/finch-devsoft/finch-code/releases/latest/download/{slug}-brandkit.zip"
        }
        with open(os.path.join(out, 'brand.json'), 'w') as f:
            json.dump(brand, f, indent=2)

        zip_path = os.path.join(ZIPS_DIR, f'{slug}-brandkit.zip')
        with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as zf:
            for name in sorted(os.listdir(out)):
                zf.write(os.path.join(out, name), arcname=f'{slug}-brandkit/{name}')

    # copy flagship brandkit icon to top-level assets if needed? No, keep assets untouched for safety.
    print('Generated brandkits for', len(slugs), 'IDEs in', OUT_ROOT)


if __name__ == '__main__':
    main()
