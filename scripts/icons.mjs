/**
 * Generates the extension icons (a node graph on a blue disc) as PNG files,
 * so the repository does not need to carry binary assets.
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BLUE = [37, 99, 235];
const WHITE = [255, 255, 255];

// Three nodes of the little graph, in 0..1 coordinates, and the two links between them.
const NODES = [
  [0.5, 0.25],
  [0.25, 0.72],
  [0.75, 0.72],
];
const LINKS = [
  [NODES[0], NODES[1]],
  [NODES[0], NODES[2]],
];

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** RGBA colour of the icon at (u, v), both in 0..1. */
function pixel(u, v) {
  if (NODES.some(([x, y]) => Math.hypot(u - x, v - y) < 0.12)) return [...WHITE, 255];
  if (LINKS.some(([a, b]) => distanceToSegment(u, v, a, b) < 0.035)) return [...WHITE, 255];
  const insideDisc = Math.hypot(u - 0.5, v - 0.5) < 0.5;
  return [...BLUE, insideDisc ? 255 : 0];
}

// ---- minimal PNG encoder -------------------------------------------------

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);

  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size) {
  const rowLength = size * 4 + 1; // each row starts with a filter byte (0 = none)
  const raw = Buffer.alloc(rowLength * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const rgba = pixel(x / size, y / size);
      raw.set(rgba, y * rowLength + 1 + x * 4);
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); // width
  header.writeUInt32BE(size, 4); // height
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: RGBA

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), // PNG signature
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function writeIcons(outDir) {
  for (const size of [16, 48, 128]) {
    writeFileSync(`${outDir}/icon${size}.png`, encodePng(size));
  }
}
