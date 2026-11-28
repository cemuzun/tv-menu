#!/usr/bin/env python3
"""Draw simple Vitrin icons without an image library."""
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def write_png(path: Path, width: int, height: int, pixel) -> None:
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            raw.extend(pixel(x, y))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def tv(x: int, y: int, w: int, h: int):
    bg = (28, 22, 18, 255)
    screen = (194, 77, 44, 255)
    glass = (244, 239, 230, 255)
    sx0, sy0, sx1, sy1 = int(w * 0.18), int(h * 0.22), int(w * 0.82), int(h * 0.68)
    gx0, gy0, gx1, gy1 = sx0 + int(w * 0.04), sy0 + int(h * 0.06), sx1 - int(w * 0.04), sy1 - int(h * 0.06)
    if gx0 <= x < gx1 and gy0 <= y < gy1:
        return glass
    if sx0 <= x < sx1 and sy0 <= y < sy1:
        return screen
    stand_x0, stand_x1 = int(w * 0.42), int(w * 0.58)
    stand_y0, stand_y1 = sy1, sy1 + int(h * 0.08)
    if stand_x0 <= x < stand_x1 and stand_y0 <= y < stand_y1:
        return glass
    return bg


def banner(x: int, y: int, w: int, h: int):
    return tv(x, y, w, h)


write_png(ROOT / "tizen" / "icon.png", 117, 117, lambda x, y: tv(x, y, 117, 117))
write_png(ROOT / "android" / "app" / "src" / "main" / "res" / "drawable" / "banner.png", 320, 180, lambda x, y: banner(x, y, 320, 180))
print("icons written")
