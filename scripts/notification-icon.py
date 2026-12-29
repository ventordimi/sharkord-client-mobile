#!/usr/bin/env python3
"""Makes ic_notify from Sharkord's logo: all white, with the eye, the mouth and the gills left open.

Android only takes the shape of such an icon. Needs Pillow, numpy and scipy.
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).parent.parent
SIZES = {'mdpi': 24, 'hdpi': 36, 'xhdpi': 48, 'xxhdpi': 72, 'xxxhdpi': 96}
SIDE = 1316
# a point in each: the eye, the mouth, three of the four gills, which would run together
OPEN = [(441, 398, 13), (340, 575, 1), (672, 440, 9), (755, 450, 9), (812, 460, 9)]

logo = np.array(Image.open(ROOT / 'desktop/ui/public/logo.webp').convert('RGBA'))
shape = logo[..., 3] > 128
black = shape & (logo[..., :3].mean(axis=2) < 45)
inside = ndimage.binary_erosion(shape, iterations=30)
parts, _ = ndimage.label(black & inside)

for x, y, width in OPEN:
    near = parts[y - 25 : y + 25, x - 25 : x + 25]
    part = np.bincount(near[near > 0]).argmax()
    hole = parts == part
    shape &= ~ndimage.binary_dilation(hole, iterations=width)

image = Image.fromarray((shape * 255).astype('uint8'))
left, top, right, bottom = image.getbbox()
side = int(max(right - left, bottom - top) * 24 / 23)
mask = Image.new('L', (side, side))
mask.paste(image.crop((left, top, right, bottom)), ((side - right + left) // 2, (side - bottom + top) // 2))

for density, size in SIZES.items():
    folder = ROOT / f'app/src/main/res/drawable-{density}'
    folder.mkdir(exist_ok=True)
    icon = Image.new('RGBA', (size, size), 'white')
    icon.putalpha(mask.resize((size, size), Image.LANCZOS))
    icon.save(folder / 'ic_notify.png')
