// Разбор GIF: кадры нужны, чтобы большую гифку сжать в ленту из нескольких картинок

// Сжатые данные кадра (LZW) в номера цветов
function unpack(data, minSize, count) {
  const out = new Uint8Array(count);
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  const clear = 1 << minSize;
  for (let i = 0; i < clear; i += 1) suffix[i] = i;
  let size = minSize + 1;
  let next = clear + 2;
  let previous = -1;
  let first = 0;
  let bits = 0;
  let buffer = 0;
  let at = 0;
  for (const byte of data) {
    buffer |= byte << bits;
    bits += 8;
    while (bits >= size) {
      const code = buffer & ((1 << size) - 1);
      buffer >>>= size;
      bits -= size;
      if (code === clear) {
        size = minSize + 1;
        next = clear + 2;
        previous = -1;
        continue;
      }
      if (code === clear + 1 || code > next || (code === next && previous < 0)) return out;
      let depth = 0;
      let current = code;
      if (code === next) {
        stack[depth++] = first;
        current = previous;
      }
      while (current > clear) {
        stack[depth++] = suffix[current];
        current = prefix[current];
      }
      first = suffix[current];
      stack[depth++] = first;
      while (depth && at < count) out[at++] = stack[--depth];
      if (at >= count) return out;
      if (previous >= 0 && next < 4096) {
        prefix[next] = previous;
        suffix[next] = first;
        next += 1;
        if (next === 1 << size && size < 12) size += 1;
      }
      previous = code;
    }
  }
  return out;
}

// Возвращает { width, height, frames }: у кадра место, задержка в мс и ещё не распакованные данные
export function readGif(bytes) {
  const word = (at) => bytes[at] | (bytes[at + 1] << 8);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GIF8') throw new Error('gif');
  const gif = { width: word(6), height: word(8), frames: [] };
  let at = 13;
  const colors = (flags) => {
    if (!(flags & 0x80)) return undefined;
    const size = 3 * (2 << (flags & 7));
    at += size;
    return bytes.subarray(at - size, at);
  };
  const blocks = () => {
    const parts = [];
    while (at < bytes.length && bytes[at]) {
      parts.push(bytes.subarray(at + 1, at + 1 + bytes[at]));
      at += bytes[at] + 1;
    }
    at += 1;
    return parts;
  };
  const common = colors(bytes[10]);
  let control = {};
  while (at < bytes.length && bytes[at] !== 0x3b) {
    const kind = bytes[at];
    if (kind === 0x21) {
      const label = bytes[at + 1];
      at += 2;
      const [block] = blocks();
      if (label === 0xf9 && block?.length >= 4) {
        const delay = (block[1] | (block[2] << 8)) * 10;
        control = { dispose: (block[0] >> 2) & 7, delay, clear: block[0] & 1 ? block[3] : -1 };
      }
    } else if (kind === 0x2c) {
      const [x, y, width, height] = [1, 3, 5, 7].map((shift) => word(at + shift));
      const flags = bytes[at + 9];
      at += 10;
      const palette = colors(flags) ?? common;
      const minSize = bytes[at];
      at += 1;
      const parts = blocks();
      if (palette && minSize >= 2 && minSize <= 8) {
        // слишком короткую задержку браузеры тоже считают за 100 мс
        const delay = control.delay >= 20 ? control.delay : 100;
        gif.frames.push({ x, y, width, height, palette, minSize, parts, dispose: control.dispose ?? 0, clear: control.clear ?? -1, delay, woven: Boolean(flags & 0x40) });
      }
      control = {};
    } else break;
  }
  if (!gif.frames.length || !gif.width || !gif.height) throw new Error('gif');
  return gif;
}

// Рисует кадры по порядку и отдаёт готовую картинку RGBA каждого; массив один и тот же
export function* drawGif({ width, height, frames }) {
  const screen = new Uint8ClampedArray(width * height * 4);
  for (const frame of frames) {
    const before = frame.dispose === 3 ? screen.slice() : undefined;
    const data = new Uint8Array(frame.parts.reduce((sum, x) => sum + x.length, 0));
    let end = 0;
    for (const part of frame.parts) { data.set(part, end); end += part.length; }
    const pixels = unpack(data, frame.minSize, frame.width * frame.height);
    // строки чересстрочного кадра идут в четыре прохода
    const rows = frame.woven
      ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([from, step]) => {
        const list = [];
        for (let y = from; y < frame.height; y += step) list.push(y);
        return list;
      }) : undefined;
    const each = (paint) => {
      for (let row = 0; row < frame.height; row += 1) {
        const y = frame.y + (rows ? rows[row] : row);
        if (y >= height) continue;
        for (let column = 0; column < frame.width && frame.x + column < width; column += 1) {
          paint((y * width + frame.x + column) * 4, row * frame.width + column);
        }
      }
    };
    each((to, from) => {
      const color = pixels[from];
      if (color === frame.clear) return;
      screen.set(frame.palette.subarray(color * 3, color * 3 + 3), to);
      screen[to + 3] = 255;
    });
    yield screen;
    if (before) screen.set(before);
    else if (frame.dispose === 2) each((to) => screen.fill(0, to, to + 4));
  }
}

// Какие кадры показать в равные промежутки времени: не больше count штук
export function pickFrames(frames, count) {
  const ends = [];
  let total = 0;
  for (const { delay } of frames) ends.push(total += delay);
  const amount = Math.min(count, frames.length);
  return { total, picked: Array.from({ length: amount }, (_, i) => ends.findIndex((end) => end > (i * total) / amount)) };
}
