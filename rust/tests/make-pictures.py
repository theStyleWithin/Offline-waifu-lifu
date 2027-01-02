"""Plain test pictures for the screenshot tests. usage: make-pictures.py folder"""
import sys
from PIL import Image, ImageDraw
for i, (name, color) in enumerate([("ada", (210, 90, 140)), ("bea", (80, 150, 220)), ("cy", (90, 180, 110))]):
    im = Image.new("RGB", (600, 900), color)
    d = ImageDraw.Draw(im)
    d.ellipse((150, 150, 450, 450), fill=(245, 225, 205))
    d.polygon([(300, 420), (100, 880), (500, 880)], fill=(40 + 60 * i, 40, 70))
    im.save(f"{sys.argv[1]}/{name}." + ["png", "jpg", "webp"][i])
