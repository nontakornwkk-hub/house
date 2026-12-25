// แปลงผลจาก export_web.py เป็นไฟล์พร้อมใช้บนเว็บ:  node tools/pack_assets.mjs <exportDir> <lightDir>
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const [src, light] = process.argv.slice(2);
const out = path.resolve('public/house');
await fs.mkdir(`${out}/tex`, { recursive: true });
await fs.mkdir(`${out}/light`, { recursive: true });
await MeshoptEncoder.ready;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
async function pack(name, keep, opts) {
  const doc = await io.read(`${src}/house.glb`);
  for (const n of doc.getRoot().listNodes()) if (n.getMesh() && !keep(n.getName())) { n.getMesh().dispose(); n.dispose(); }
  if (opts.veg) for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) for (const a of ['NORMAL', 'TEXCOORD_0', 'TEXCOORD_1']) p.setAttribute(a, null); // normal ของใบไม้คำนวณใหม่บนเว็บ
  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR] }), prune({ keepAttributes: true, keepLeaves: true }), weld(), reorder({ encoder: MeshoptEncoder }), quantize(opts.quant));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`${out}/${name}`, doc);
}
const isVeg = (n) => n.startsWith('veg_');
// ตัวบ้าน: ไม่ quantize POSITION เพื่อรักษาจุดหมุนของบานประตู, UV ของ lightmap ต้องละเอียด 16 บิต
await pack('house.glb', (n) => !isVeg(n), { quant: { pattern: /^(NORMAL|TEXCOORD_1)$/, quantizeNormal: 10, quantizeTexcoord: 16 } });
await pack('veg.glb', isVeg, { veg: true, quant: { pattern: /^POSITION$/, quantizePosition: 13 } });

const tex = JSON.parse(await fs.readFile(`${src}/textures.json`, 'utf8'));
const flatNormal = new Set(['art', 'stone']);
const sameNormal = { slat: 'oak', walnut: 'oak', walv: 'oakv' };
const big = new Set(['f3', 'f2', 'f4', 'w2', 'fwood', 'fmarble', 'brick', 'siding', 'soffit', 'grass', 'pave']);
for (const k of Object.keys(tex)) {
  const s = big.has(k) ? 1024 : 512;
  if (k !== 'plaster') await sharp(`${src}/${k}_c.png`).resize(s, s).webp({ quality: 82, smartSubsample: true }).toFile(`${out}/tex/${k}_c.webp`);
  if (!flatNormal.has(k) && !sameNormal[k]) await sharp(`${src}/${k}_n.png`).resize(s, s).webp({ quality: 88, smartSubsample: true }).toFile(`${out}/tex/${k}_n.webp`);
  if (tex[k].rough) await sharp(`${src}/${k}_r.png`).resize(512, 512).webp({ quality: 85 }).toFile(`${out}/tex/${k}_r.webp`);
  tex[k].normal = flatNormal.has(k) ? null : sameNormal[k] ?? k;
}
const scene = JSON.parse(await fs.readFile(`${src}/scene.json`, 'utf8'));
scene.tex = tex;
scene.light = {};
for (const f of await fs.readdir(light)) if (/^light.*\.json$/.test(f)) Object.assign(scene.light, JSON.parse(await fs.readFile(`${light}/${f}`, 'utf8')));
await fs.writeFile(`${out}/scene.json`, JSON.stringify(scene));
for (const f of await fs.readdir(light)) if (f.endsWith('.webp')) await fs.copyFile(`${light}/${f}`, `${out}/light/${f}`);

let total = 0;
for (const d of ['', 'tex/', 'light/']) for (const f of await fs.readdir(`${out}/${d}`)) { const s = await fs.stat(`${out}/${d}${f}`); if (s.isFile()) { total += s.size; if (!d) console.log(f, (s.size / 1e6).toFixed(2), 'MB'); } }
console.log('total', (total / 1e6).toFixed(2), 'MB');
