"""Compares two folders of screenshots and writes side by side pictures of each pair."""
import os
import sys
from PIL import Image, ImageChops, ImageDraw
a, b, out = sys.argv[1:]
os.makedirs(out, exist_ok=True)
for name in sorted(os.listdir(a)):
    one = Image.open(f"{a}/{name}").convert("RGB")
    if not os.path.exists(f"{b}/{name}"):
        print(f"{name}: missing")
        continue
    two = Image.open(f"{b}/{name}").convert("RGB")
    d = ImageChops.difference(one, two).convert("L")
    off = sum(d.point(lambda v: 255 if v > 48 else 0).histogram()[255:]) / (d.width * d.height)
    print(f"{name}: {off * 100:.2f}% of pixels differ clearly")
    sheet = Image.new("RGB", (one.width * 2 + 8, one.height), (255, 0, 0))
    sheet.paste(one, (0, 0))
    sheet.paste(two, (one.width + 8, 0))
    sheet.resize((sheet.width // 2, sheet.height // 2)).save(f"{out}/{name[:-4]}.png")
