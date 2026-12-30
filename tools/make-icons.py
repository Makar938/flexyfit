# Рисует иконки приложения без сторонних библиотек: python tools/make-icons.py
import struct, zlib
from pathlib import Path

BG, FG = (16, 18, 20), (74, 222, 128)
# прямоугольники в долях стороны: x0, y0, x1, y1
SHAPES = [
    (0.30, 0.46, 0.70, 0.54),  # гриф
    (0.29, 0.32, 0.37, 0.68), (0.63, 0.32, 0.71, 0.68),  # большие блины
    (0.21, 0.39, 0.27, 0.61), (0.73, 0.39, 0.79, 0.61),  # малые блины
]

def png(size):
    rows = bytearray()
    for y in range(size):
        rows.append(0)
        for x in range(size):
            u, v = (x + 0.5) / size, (y + 0.5) / size
            inside = any(a <= u < c and b <= v < d for a, b, c, d in SHAPES)
            rows += bytes(FG if inside else BG)
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    head = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', head) + chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + chunk(b'IEND', b'')

folder = Path(__file__).resolve().parent.parent / 'icons'
for size in (192, 512):
    (folder / f'icon-{size}.png').write_bytes(png(size))
