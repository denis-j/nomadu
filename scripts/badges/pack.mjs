#!/usr/bin/env node
/**
 * The last step for a badge out of Blender: about half the size, no visible loss.
 *
 *   node scripts/badges/pack.mjs <badge.glb> [...]
 *
 * `npm run glb:optimize` runs it on every badge in `assets/glb/`, those that
 * are packed already stay as they are.
 *
 * Positions, normals and UVs go from floats to short integers
 * (KHR_mesh_quantization, which Filament reads by itself, unlike Draco), and
 * the soft roughness map does not need the full resolution.
 */
import { statSync } from 'node:fs';

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, weld } from '@gltf-transform/functions';
import sharp from 'sharp';

const TEXTURES = { color: [1024, 80], normal: [1024, 80], surface: [512, 78] };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

for (const path of process.argv.slice(2)) {
  const before = statSync(path).size;
  const doc = await io.read(path);
  if (doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'KHR_mesh_quantization')) {
    console.log(path, 'is packed already');
    continue;
  }
  for (const texture of doc.getRoot().listTextures()) {
    const [size, quality] = TEXTURES[texture.getName()];
    texture.setImage(await sharp(texture.getImage()).resize(size).jpeg({ quality, mozjpeg: true }).toBuffer());
  }
  await doc.transform(dedup(), weld(), quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }), prune());
  await io.write(path, doc);
  console.log(path, `${Math.round(before / 1024)} KB -> ${Math.round(statSync(path).size / 1024)} KB`);
}
