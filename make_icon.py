# -*- coding: utf-8 -*-
"""生成竞赛雷达图标（多尺寸，小尺寸单独简化）+ Windows .ico"""
from PIL import Image, ImageDraw
import math, struct, io, os

BLUE = (79, 140, 255, 255)
CYAN = (34, 211, 238, 255)
WHITE = (255, 255, 255, 255)


def render(size, simple=False):
    """按目标像素尺寸单独渲染，避免缩小时糊成一团"""
    S = 8 if size <= 64 else 2
    N = size * S
    c = N / 2

    # 背景渐变
    g = Image.new('RGB', (2, 2))
    g.putpixel((0, 0), (18, 30, 50))
    g.putpixel((1, 0), (14, 22, 38))
    g.putpixel((0, 1), (11, 17, 28))
    g.putpixel((1, 1), (6, 9, 15))
    g = g.resize((N, N), Image.BICUBIC)

    mask = Image.new('L', (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, N - 1, N - 1], radius=int(N * 0.225), fill=255)

    img = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    img.paste(g, (0, 0), mask)
    d = ImageDraw.Draw(img)

    if simple:
        # 小尺寸：只留环 + 圆心，笔画更粗，留白更小
        R = N * 0.325
        d.arc([c - R, c - R, c + R, c + R], 0, 360, fill=BLUE, width=int(N * 0.135))
        r0 = N * 0.098
        d.ellipse([c - r0, c - r0, c + r0, c + r0], fill=WHITE)
    else:
        R = N * 0.292
        d.arc([c - R, c - R, c + R, c + R], 0, 360, fill=BLUE, width=int(N * 0.098))

        ang = math.radians(-42)
        x2, y2 = c + math.cos(ang) * R, c + math.sin(ang) * R
        w = int(N * 0.082)
        d.line([(c, c), (x2, y2)], fill=CYAN, width=w)
        d.ellipse([x2 - w / 2, y2 - w / 2, x2 + w / 2, y2 + w / 2], fill=CYAN)

        r0 = N * 0.075
        d.ellipse([c - r0, c - r0, c + r0, c + r0], fill=WHITE)

    return img.resize((size, size), Image.LANCZOS)


SIZES = [256, 128, 64, 48, 32, 24, 16]
images = []
for s in SIZES:
    images.append((s, render(s, simple=(s <= 24))))

# 预览大图
render(512).save('icon_preview.png')

# ---- 手工组装 ICO ----
# 256 用 PNG 压缩；小于 256 用传统 BMP(DIB) 条目，兼容性最好（旧版资源管理器/任务栏）
def dib_entry(im):
    s = im.width
    px = im.convert('RGBA').tobytes()          # RGBA, top-down
    # 转 BGRA 且 bottom-up
    rows = []
    for y in range(s - 1, -1, -1):
        row = bytearray()
        for x in range(s):
            i = (y * s + x) * 4
            r, g, b, a = px[i], px[i + 1], px[i + 2], px[i + 3]
            row += bytes((b, g, r, a))
        rows.append(bytes(row))
    bmp = b''.join(rows)
    # AND 掩码：1bpp，每行 4 字节对齐，全 0（透明度交给 alpha 通道）
    mask_row = ((s + 31) // 32) * 4
    mask = bytes(mask_row * s)
    info = struct.pack('<IiiHHIIiiII', 40, s, s * 2, 1, 32, 0, 0, 0, 0, 0, 0)
    return info + bmp + mask


def ico_bytes(items):
    count = len(items)
    header = struct.pack('<HHH', 0, 1, count)
    dirs, blobs, offset = b'', [], 6 + 16 * count
    for s, im in items:
        if s >= 256:
            buf = io.BytesIO()
            im.save(buf, format='PNG')
            data = buf.getvalue()
        else:
            data = dib_entry(im)
        b = 0 if s >= 256 else s
        dirs += struct.pack('<BBBBHHII', b, b, 0, 0, 1, 32, len(data), offset)
        blobs.append(data)
        offset += len(data)
    return header + dirs + b''.join(blobs)

open('radar.ico', 'wb').write(ico_bytes(images))

# ---- 尺寸检查条 ----
strip = Image.new('RGB', (16 * 12 + 24 * 9 + 32 * 7 + 48 * 5 + 100, 260), (245, 246, 248))
x = 20
for s, scale in [(16, 12), (24, 9), (32, 7), (48, 5)]:
    im = dict(images)[s].resize((s * scale, s * scale), Image.NEAREST)
    strip.paste(im, (x, (260 - s * scale) // 2), im)
    x += s * scale + 20
strip.save('icon_sizes.png')

print('ico:', os.path.getsize('radar.ico'), 'bytes, sizes:', [s for s, _ in images])
