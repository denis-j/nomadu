#!/usr/bin/env node
/**
 * Build a country's badge coin from one grayscale relief image, with no 3D work
 * by hand. The coin is the same for every country; the front's relief and the
 * name on the back differ.
 *
 *   node scripts/generate-badge.mjs <relief.png> <out.glb> --name PORTUGAL [--color r,g,b]
 *
 * In the relief image white is high and the flat field a mid gray, inside one
 * circle in the middle of the image. The relief is in the normal map, so it
 * reacts to light at any angle, and in the mesh, so the outline moves a little
 * when the coin turns. The back is drawn here.
 *
 * Plain glTF with no compression extensions, see optimize-glb.mjs for why.
 */

import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const [input, output, ...rest] = process.argv.slice(2);
const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
const name = option('--name');
if (!input || !output || !name) {
  console.error('Usage: node scripts/generate-badge.mjs <relief.png> <out.glb> --name PORTUGAL [--color r,g,b]');
  process.exit(1);
}
const METAL = option('--color')?.split(',').map(Number) ?? [226, 176, 86];

const TEX = 768;
const BACK_TEX = 512;
const RINGS = 48;
const SEGMENTS = 120;
const THICKNESS = 0.06; // half of it, same as the existing coins
const RELIEF = 0.05;
const NORMAL_STRENGTH = 2.2;
const CIRCLE_SHARE = 0.96; // of the image's short side
const FIELD_RADIUS = 0.93; // the relief fades out here
const RIM_INNER = 0.93;
const RIM_HEIGHT = 0.05;
const STRIPES_BELOW = 0.05; // fine detail under this share of the tallest spot is noise

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A repeated box blur in floats: 8 bits would leave steps that read as stripes. */
function blurred(source, size, radius, passes = 2) {
  const out = Float32Array.from(source);
  const scratch = new Float32Array(size * size);
  for (let pass = 0; pass < passes; pass++) {
    for (const [step, line] of [[1, size], [size, 1]]) {
      for (let start = 0; start < size; start++) {
        const at = (i) => out[start * line + Math.min(size - 1, Math.max(0, i)) * step];
        let sum = 0;
        for (let k = -radius; k <= radius; k++) sum += at(k);
        for (let i = 0; i < size; i++) {
          scratch[start * line + i * step] = sum / (radius * 2 + 1);
          sum += at(i + radius + 1) - at(i - radius);
        }
      }
      out.set(scratch);
    }
  }
  return out;
}

const rimAt = (r) => smoothstep(RIM_INNER - 0.02, RIM_INNER + 0.015, r) * (RIM_HEIGHT / RELIEF);
const radiusAt = (x, y, size) => Math.hypot((x / (size - 1)) * 2 - 1, (y / (size - 1)) * 2 - 1);

// ─── The front's height, from the relief image ────────────────────────────────

async function frontHeights() {
  const meta = await sharp(input).metadata();
  const side = Math.round(Math.min(meta.width, meta.height) * CIRCLE_SHARE);
  const raw = await sharp(input)
    .extract({
      left: Math.round((meta.width - side) / 2),
      top: Math.round((meta.height - side) / 2),
      width: side,
      height: side,
    })
    .resize(TEX, TEX)
    .grayscale()
    .raw()
    .toBuffer();

  // The flat field is the most common value inside the circle, and the tallest
  // spot (ignoring a stray 1%) sets the scale, so every country comes out as deep.
  const histogram = new Array(256).fill(0);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      if (radiusAt(x, y, TEX) < FIELD_RADIUS) histogram[raw[y * TEX + x]]++;
    }
  }
  const field = histogram.indexOf(Math.max(...histogram));
  const inside = histogram.reduce((sum, n) => sum + n, 0);
  let seen = 0;
  let top = 255;
  while (top > field + 1 && seen + histogram[top] < inside * 0.01) seen += histogram[top--];
  const scale = 1 / (top - field);

  // Keep the edges and flatten what is left. The image's soft lighting and fine
  // lines are not shape, and the normal map would amplify them into stripes.
  const fine = blurred(raw, TEX, 1);
  const broad = blurred(raw, TEX, 9);
  const heights = new Float32Array(TEX * TEX);
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < TEX; x++) {
      const i = y * TEX + x;
      const r = radiusAt(x, y, TEX);
      const detail = (fine[i] - broad[i]) * scale;
      const kept = detail * smoothstep(STRIPES_BELOW * 0.4, STRIPES_BELOW, Math.abs(detail));
      const form = (broad[i] - field) * scale;
      const quiet = Math.sign(form) * Math.max(0, Math.abs(form) - 0.06);
      heights[i] = (quiet + kept) * (1 - smoothstep(FIELD_RADIUS - 0.03, FIELD_RADIUS, r)) + rimAt(r);
    }
  }
  return heights;
}

// ─── The back's height, drawn ─────────────────────────────────────────────────

async function backHeights() {
  const c = BACK_TEX / 2;
  const star = (length, width, rotate, gray) =>
    `<g transform="rotate(${rotate} ${c} ${c})" fill="${gray}">
      <path d="M${c} ${c - length} L${c + width} ${c} L${c} ${c + length} L${c - width} ${c} Z"/>
    </g>`;
  // Letter by letter: the renderer leaves text on a path out without a word.
  const arc = (text, radius, bottom) => {
    const step = Math.min(17, 150 / text.length);
    return [...text]
      .map((letter, i) => {
        const offset = (i - (text.length - 1) / 2) * step;
        const angle = bottom ? 180 - offset : offset;
        const turn = bottom ? angle + 180 : angle;
        const a = (angle * Math.PI) / 180;
        const x = c + Math.sin(a) * radius;
        const y = c - Math.cos(a) * radius;
        return `<text x="${x}" y="${y}" transform="rotate(${turn} ${x} ${y})" text-anchor="middle" dominant-baseline="middle"
          font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="32" fill="#fff">${letter}</text>`;
      })
      .join('');
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${BACK_TEX}" height="${BACK_TEX}">
    <rect width="100%" height="100%" fill="#000"/>
    <circle cx="${c}" cy="${c}" r="150" fill="none" stroke="#fff" stroke-width="3"/>
    <circle cx="${c}" cy="${c}" r="142" fill="none" stroke="#999" stroke-width="2"/>
    ${star(116, 15, 45, '#888')}${star(116, 15, 135, '#888')}
    ${star(132, 19, 0, '#fff')}${star(132, 19, 90, '#fff')}
    <circle cx="${c}" cy="${c}" r="12" fill="#fff"/>
    ${arc('NOMADU', 192, false)}
    ${arc(name.toUpperCase(), 192, true)}
  </svg>`;
  const raw = await sharp(Buffer.from(svg)).grayscale().raw().toBuffer();
  const soft = blurred(raw, BACK_TEX, 1);
  const heights = new Float32Array(BACK_TEX * BACK_TEX);
  for (let y = 0; y < BACK_TEX; y++) {
    for (let x = 0; x < BACK_TEX; x++) {
      const i = y * BACK_TEX + x;
      heights[i] = (soft[i] / 255) * 0.7 + rimAt(radiusAt(x, y, BACK_TEX));
    }
  }
  return heights;
}

// ─── From height to textures ──────────────────────────────────────────────────

/** Normal, color and surface: dark, dull hollows and polished high points, as on a handled coin. */
async function textures(heights, size, quality) {
  const at = (x, y) => heights[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))];
  const normalPx = Buffer.alloc(size * size * 3);
  const colorPx = Buffer.alloc(size * size * 3);
  const surfacePx = Buffer.alloc(size * size * 3);
  const around = blurred(heights, size, Math.round(size / 64));
  const k = NORMAL_STRENGTH * (size / 512);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (at(x + 1, y) - at(x - 1, y)) * k;
      const dy = (at(x, y + 1) - at(x, y - 1)) * k;
      const length = Math.hypot(dx, dy, 1);
      normalPx[i * 3] = ((-dx / length) * 0.5 + 0.5) * 255;
      // A row further down is lower on the coin, and up in the map is +Y.
      normalPx[i * 3 + 1] = ((dy / length) * 0.5 + 0.5) * 255;
      normalPx[i * 3 + 2] = ((1 / length) * 0.5 + 0.5) * 255;

      const below = around[i] - heights[i];
      const hollow = smoothstep(0.01, 0.14, below);
      const raised = smoothstep(0.01, 0.14, -below);
      const shade = 1 - hollow * 0.62;
      colorPx[i * 3] = METAL[0] * shade;
      colorPx[i * 3 + 1] = METAL[1] * shade;
      colorPx[i * 3 + 2] = METAL[2] * shade;
      surfacePx[i * 3] = 255;
      surfacePx[i * 3 + 1] = (0.42 + hollow * 0.3 - raised * 0.2) * 255;
      surfacePx[i * 3 + 2] = 255;
    }
  }
  const jpeg = (px, q) =>
    sharp(px, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: q, chromaSubsampling: '4:4:4' }).toBuffer();
  return Promise.all([jpeg(colorPx, quality - 8), jpeg(normalPx, quality), jpeg(surfacePx, quality - 20)]);
}

// ─── The coin ─────────────────────────────────────────────────────────────────

const front = await frontHeights();
const frontHeightAt = (x, y) => {
  const tx = Math.round(((x + 1) / 2) * (TEX - 1));
  const ty = Math.round(((1 - y) / 2) * (TEX - 1));
  return front[ty * TEX + tx] * RELIEF;
};

const positions = [];
const normals = [];
const uvs = [];
const frontIndices = [];
const backIndices = [];
const edgeIndices = [];

const vertex = (x, y, z, nx, ny, nz, u = (x + 1) / 2) => {
  positions.push(x, y, z);
  normals.push(nx, ny, nz);
  uvs.push(u, (1 - y) / 2);
  return positions.length / 3 - 1;
};
const circle = (make) => {
  const first = positions.length / 3;
  for (let s = 0; s < SEGMENTS; s++) {
    const a = (s / SEGMENTS) * Math.PI * 2;
    make(Math.cos(a), Math.sin(a));
  }
  return first;
};

// Front: a center and rings. The normals stay flat: the normal map carries the
// shading, and tilting them too would count the relief twice.
const center = vertex(0, 0, THICKNESS + frontHeightAt(0, 0), 0, 0, 1);
let previous = null;
for (let n = 1; n <= RINGS; n++) {
  const r = n / RINGS;
  const current = circle((cx, cy) => vertex(cx * r, cy * r, THICKNESS + frontHeightAt(cx * r, cy * r), 0, 0, 1));
  for (let s = 0; s < SEGMENTS; s++) {
    const a = current + s;
    const b = current + ((s + 1) % SEGMENTS);
    if (previous === null) {
      frontIndices.push(center, a, b);
    } else {
      const c = previous + s;
      const d = previous + ((s + 1) % SEGMENTS);
      frontIndices.push(c, a, b, c, b, d);
    }
  }
  previous = current;
}

// Back: flat, its map mirrored so the writing reads the right way round.
const backCenter = vertex(0, 0, -THICKNESS, 0, 0, -1, 0.5);
const backRing = circle((cx, cy) => vertex(cx, cy, -THICKNESS, 0, 0, -1, (1 - cx) / 2));

// Edge: plain metal.
const edgeFront = circle((cx, cy) => vertex(cx, cy, THICKNESS + frontHeightAt(cx * 0.99, cy * 0.99), cx, cy, 0));
const edgeBack = circle((cx, cy) => vertex(cx, cy, -THICKNESS, cx, cy, 0));
for (let s = 0; s < SEGMENTS; s++) {
  const next = (s + 1) % SEGMENTS;
  backIndices.push(backCenter, backRing + next, backRing + s);
  edgeIndices.push(edgeFront + s, edgeBack + s, edgeBack + next, edgeFront + s, edgeBack + next, edgeFront + next);
}

// ─── Write ────────────────────────────────────────────────────────────────────

const doc = new Document();
doc.createBuffer();
const texture = (label, image) => doc.createTexture(label).setImage(image).setMimeType('image/jpeg');
const relief = (label, [color, normal, surface]) =>
  doc
    .createMaterial(label)
    .setMetallicFactor(1)
    .setRoughnessFactor(1)
    .setBaseColorTexture(texture(`${label}-color`, color))
    .setNormalTexture(texture(`${label}-normal`, normal))
    .setMetallicRoughnessTexture(texture(`${label}-surface`, surface));

const frontMaterial = relief('front', await textures(front, TEX, 78));
const backMaterial = relief('back', await textures(await backHeights(), BACK_TEX, 78));
const edgeMaterial = doc
  .createMaterial('edge')
  .setMetallicFactor(1)
  .setRoughnessFactor(0.4)
  .setBaseColorFactor([...METAL.map((c) => (c / 255) ** 2.2), 1]);

const position = doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions));
const normal = doc.createAccessor().setType('VEC3').setArray(new Float32Array(normals));
const uv = doc.createAccessor().setType('VEC2').setArray(new Float32Array(uvs));
const primitive = (indices, material) =>
  doc
    .createPrimitive()
    .setAttribute('POSITION', position)
    .setAttribute('NORMAL', normal)
    .setAttribute('TEXCOORD_0', uv)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(indices)))
    .setMaterial(material);

const mesh = doc
  .createMesh('coin')
  .addPrimitive(primitive(frontIndices, frontMaterial))
  .addPrimitive(primitive(backIndices, backMaterial))
  .addPrimitive(primitive(edgeIndices, edgeMaterial));
doc.createScene().addChild(doc.createNode('coin').setMesh(mesh));
await new NodeIO().write(output, doc);

const triangles = (frontIndices.length + backIndices.length + edgeIndices.length) / 3;
console.log(`${output}: ${triangles} triangles`);
