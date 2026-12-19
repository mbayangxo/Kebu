"""Original pink paper texture for Kebu (procedural; replaces reference-derived art)."""
import random, sys
from PIL import Image, ImageFilter, ImageChops, ImageDraw
W, H = 1600, 1176
random.seed(7)
base = Image.new("RGB", (W, H), (236, 4, 112))
# Large soft mottling: low-res noise upscaled.
mott = Image.effect_noise((W // 40, H // 40), 40).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(18))
# Fine grain.
grain = Image.effect_noise((W, H), 22).filter(ImageFilter.GaussianBlur(0.6))
# Paper fibres: short light strokes.
fib = Image.new("L", (W, H), 128); d = ImageDraw.Draw(fib)
for _ in range(2600):
    x, y = random.uniform(0, W), random.uniform(0, H)
    dx, dy = random.uniform(-14, 14), random.uniform(-14, 14)
    d.line([(x, y), (x + dx, y + dy)], fill=random.choice([150, 160, 170, 110]), width=1)
fib = fib.filter(ImageFilter.GaussianBlur(0.8))
def tint(gray, strength):
    g = gray.point(lambda v: 128 + (v - 128) * strength)
    return Image.merge("RGB", (g, g.point(lambda v: 128 + (v - 128) * 0.25), g.point(lambda v: 128 + (v - 128) * 0.7)))
out = ImageChops.overlay(base, tint(mott, 0.22))
out = ImageChops.overlay(out, tint(grain, 0.35))
out = ImageChops.overlay(out, tint(fib, 0.9))
# Light scuffs and scratches, like handled card stock.
scr = Image.new("RGBA", (W, H), (0, 0, 0, 0)); sd = ImageDraw.Draw(scr)
for _ in range(420):
    x, y = random.uniform(0, W), random.uniform(0, H)
    pts = [(x, y)]
    ang = random.uniform(0, 6.28); import math
    for _ in range(random.randint(2, 6)):
        ang += random.uniform(-0.35, 0.35); L = random.uniform(6, 38)
        x, y = x + math.cos(ang) * L, y + math.sin(ang) * L; pts.append((x, y))
    sd.line(pts, fill=(255, 225, 240, random.randint(28, 90)), width=random.choice([1, 1, 1, 2]))
for _ in range(60):
    x, y = random.uniform(0, W), random.uniform(0, H)
    sd.ellipse((x, y, x + random.uniform(20, 90), y + random.uniform(6, 30)), fill=(255, 200, 225, random.randint(8, 22)))
scr = scr.filter(ImageFilter.GaussianBlur(0.5))
out = out.convert("RGBA"); out.alpha_composite(scr); out = out.convert("RGB")
# Gentle vignette.
v = Image.new("L", (W, H), 0); ImageDraw.Draw(v).ellipse((-W * 0.2, -H * 0.25, W * 1.2, H * 1.25), fill=255)
v = v.filter(ImageFilter.GaussianBlur(160))
out = Image.composite(out, ImageChops.multiply(out, Image.new("RGB", (W, H), (215, 205, 210))), v)
out.save(sys.argv[1], quality=88)
print(out.resize((1, 1), Image.BOX).getpixel((0, 0)))
