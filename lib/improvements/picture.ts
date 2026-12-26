// What a file that came in as a picture is, read from its own first bytes: a
// name or a header can claim anything. Pure. Only kinds that hold no script.
import type { PictureType } from "@/lib/schemas/improvement";

export type Found = { type: PictureType; w: number; h: number };

/** No screen is this wide. */
const MAX_SIDE = 8000;

const text = (b: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...b.subarray(at, at + length));
const starts = (b: Uint8Array, bytes: number[]) =>
  bytes.every((x, i) => b[i] === x);

function png(b: Uint8Array, v: DataView): Found | null {
  if (!starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return null;
  if (text(b, 12, 4) !== "IHDR") return null;
  return { type: "image/png", w: v.getUint32(16), h: v.getUint32(20) };
}

function gif(b: Uint8Array, v: DataView): Found | null {
  if (!/^GIF8[79]a$/.test(text(b, 0, 6))) return null;
  return {
    type: "image/gif",
    w: v.getUint16(6, true),
    h: v.getUint16(8, true),
  };
}

function webp(b: Uint8Array, v: DataView): Found | null {
  if (text(b, 0, 4) !== "RIFF" || text(b, 8, 4) !== "WEBP") return null;
  const type = "image/webp" as const;
  const kind = text(b, 12, 4);
  if (kind === "VP8X") {
    // Three bytes each, one less than the size.
    const at = (o: number) => 1 + b[o] + (b[o + 1] << 8) + (b[o + 2] << 16);
    return { type, w: at(24), h: at(27) };
  }
  if (kind === "VP8L" && b[20] === 0x2f) {
    // Fourteen bits each, one less than the size.
    const bits = v.getUint32(21, true);
    return { type, w: 1 + (bits & 0x3fff), h: 1 + ((bits >>> 14) & 0x3fff) };
  }
  if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return {
      type,
      w: v.getUint16(26, true) & 0x3fff,
      h: v.getUint16(28, true) & 0x3fff,
    };
  }
  return null;
}

function jpeg(b: Uint8Array, v: DataView): Found | null {
  if (!starts(b, [0xff, 0xd8, 0xff])) return null;
  let at = 2;
  while (b[at] === 0xff) {
    const mark = b[at + 1];
    // Any number of these may come before a mark.
    if (mark === 0xff) {
      at += 1;
      continue;
    }
    const isFrame =
      mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark);
    if (isFrame) {
      return {
        type: "image/jpeg",
        w: v.getUint16(at + 7),
        h: v.getUint16(at + 5),
      };
    }
    const length = v.getUint16(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

/** The kind and size of a picture, or null for anything else. */
export function pictureIn(bytes: Uint8Array): Found | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const found =
      png(bytes, v) ?? gif(bytes, v) ?? webp(bytes, v) ?? jpeg(bytes, v);
    if (!found) return null;
    const { w, h } = found;
    return w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE ? found : null;
  } catch {
    // It ends before it says its size.
    return null;
  }
}
