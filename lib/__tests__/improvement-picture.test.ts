// A picture is told by its own bytes, whatever it is called.
import { describe, expect, it } from "vitest";
import { pictureIn } from "@/lib/improvements/picture";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    Buffer.concat(
      parts.map((p) =>
        typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.from(p),
      ),
    ),
  );
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const png = (w: number, h: number) =>
  bytes(PNG_HEAD, u32(13), "IHDR", u32(w), u32(h), [8, 6, 0, 0, 0]);
const jpeg = bytes(
  [0xff, 0xd8],
  // A first part of eighteen bytes, a comment, then the frame.
  [0xff, 0xe0, 0, 16],
  new Array<number>(14).fill(0),
  [0xff, 0xfe, 0, 4, 1, 2],
  [0xff, 0xff, 0xc2, 0, 17, 8, 2, 88, 3, 32],
  [3, 1, 0x22, 0],
);

describe("what is a picture", () => {
  it.each([
    ["png", png(1370, 150), "image/png", 1370, 150],
    ["gif", bytes("GIF89a", [32, 3, 194, 1, 0]), "image/gif", 800, 450],
    ["jpeg", jpeg, "image/jpeg", 800, 600],
    [
      "webp, extended",
      bytes("RIFF", u32(0), "WEBPVP8X", u32(0), u32(0), [31, 3, 0, 193, 1, 0]),
      "image/webp",
      800,
      450,
    ],
    [
      "webp, lossless",
      // 800 and 450, one less each, fourteen bits each.
      bytes("RIFF", u32(0), "WEBPVP8L", u32(0), [0x2f, 0x1f, 0x43, 0x70, 0]),
      "image/webp",
      800,
      450,
    ],
    [
      "webp, lossy",
      bytes(
        "RIFF",
        u32(0),
        "WEBPVP8 ",
        u32(0),
        [0, 0, 0, 0x9d, 0x01, 0x2a, 32, 3, 194, 1],
      ),
      "image/webp",
      800,
      450,
    ],
  ])("reads a %s and its size", (_name, file, type, w, h) => {
    expect(pictureIn(file)).toEqual({ type, w, h });
  });

  it("reads it from the middle of a larger buffer", () => {
    const wide = Buffer.concat([Buffer.from("junk"), png(12, 9)]);
    expect(pictureIn(wide.subarray(4))).toMatchObject({ w: 12, h: 9 });
  });
});

describe("what is not", () => {
  it.each([
    ["nothing", bytes()],
    ["a page", bytes("<!DOCTYPE html><script>alert(1)</script>")],
    ["a drawing that can run a script", bytes('<svg xmlns="x" onload="y"/>')],
    ["a pdf", bytes("%PDF-1.7 and the rest of it")],
    ["a png with no size", bytes(PNG_HEAD, u32(13))],
    ["a png of nothing", png(0, 10)],
    ["a png wider than any screen", png(60_000, 10)],
    ["a jpeg that ends early", jpeg.slice(0, 24)],
    ["a jpeg that goes in circles", bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])],
    ["a gif of a kind nobody made", bytes("GIF99a", [1, 0, 1, 0])],
    ["a sound in the same wrapping as webp", bytes("RIFF", u32(0), "WAVEfmt ")],
  ])("%s", (_name, file) => {
    expect(pictureIn(file)).toBeNull();
  });
});
