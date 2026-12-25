import * as THREE from 'three';
import { ROOMS } from './data.js';

/** uniform ที่ทุกวัสดุใช้ร่วมกัน: lightmap สองชุดสำหรับค่อย ๆ เปลี่ยนช่วงเวลา */
export const shared = { uMix: { value: 0 }, uGain: { value: new THREE.Vector2(1, 1) }, uCut: { value: 99 }, uTime: { value: 0 }, uWind: { value: 1 }, uHaze: { value: new THREE.Color() }, uLeaf: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uAmb: { value: new THREE.Color(0, 0, 0) } };
export const atlases = {};
export const atlas = (k) => (atlases[k] ??= { a: { value: null }, b: { value: null } });

const f = (v) => v.toFixed(3);
const boxes = [...ROOMS.filter((r) => r.box && r.id !== 'veranda' && r.id !== 'living' && r.id !== 'dining').map((r) => r.box), [4, 2, 8.9, 12]];
const N = boxes.length;
// ภาพสะท้อนในบ้านถ่ายจากกลางโถงรับแขก แล้วปรับมุมให้เข้ากับขนาดห้องจริงของแต่ละจุด
const BOX = /* glsl */ `
const vec4 RB[${N}] = vec4[${N}](${boxes.map(([x0, y0, x1, y1]) => `vec4(${f(x0)},${f(-y1)},${f(x1)},${f(-y0)})`).join(',')});
vec3 roomDir(vec3 p, vec3 d) {
  for (int i = 0; i < ${N}; i++) {
    vec4 b = RB[i];
    if (p.x > b.x - .06 && p.x < b.z + .06 && p.z > b.y - .06 && p.z < b.w + .06) {
      vec3 lo = vec3(b.x, .38, b.y), hi = vec3(b.z, 3.52, b.w), q = clamp(p, lo + .02, hi - .02), iv = 1. / (d + sign(d) * 1e-5 + 1e-6);
      vec3 t = max((hi - q) * iv, (lo - q) * iv); vec3 h = q + d * min(min(t.x, t.y), t.z);
      vec3 rel = (h - (lo + hi) * .5) / ((hi - lo) * .5);
      return normalize(vec3(6.45, 1.95, -7.) + rel * vec3(2.45, 1.57, 5.) - ENV_POS);
    }
  }
  return d;
}`;
export const ENV_POS = new THREE.Vector3(6.2, 1.7, -7.6);

export function patch(mat, { at, interior = false, cap = false, cut = true, grass = null, wind = 0, leaf = false, haze = false }) {
  const lm = at || grass;
  if (at) { mat.lightMap = dummy; }
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared);
    if (lm) { const A = atlas(at ?? grass.at); s.uniforms.uLmA = A.a; s.uniforms.uLmB = A.b; }
    if (grass) s.uniforms.uAff = { value: grass.aff };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform float uTime, uWind; ${grass ? 'uniform mat3 uAff; varying vec2 vG;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${wind ? `{ vec3 o = vec3(0.);
          #ifdef USE_INSTANCING
            o = instanceMatrix[3].xyz;
          #endif
          float h = max(position.y, 0.); float ph = uTime * 1.5 + o.x * 1.3 + o.z * .9 + position.x * .8 + position.z * .6;
          transformed.xz += uWind * ${f(wind)} * h * vec2(sin(ph) + .4 * sin(ph * 2.7), .7 * cos(ph * .8)); }` : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 w = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
            w = instanceMatrix * w;
          #endif
          vWp = (modelMatrix * w).xyz; }
        ${grass ? `vG = (uAff * vec3(instanceMatrix[3].x, instanceMatrix[3].z, 1.)).xy;` : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWp; uniform float uMix, uCut; uniform vec2 uGain; uniform vec3 uHaze, uLeaf, uSunDir, uAmb;
        ${lm ? 'uniform sampler2D uLmA, uLmB;' : ''} ${grass ? 'varying vec2 vG;' : ''}
        ${interior ? BOX.replace('ENV_POS', `vec3(${ENV_POS.toArray().map(f).join(',')})`) : ''}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${cut ? 'if (vWp.y > uCut) discard;' : ''}`)
      .replace('#include <lights_fragment_maps>', /* glsl */ `
        ${lm ? `vec2 lmUv = ${at ? 'vLightMapUv' : 'vG'};
          vec3 lmc = mix(texture2D(uLmA, lmUv).rgb * uGain.x, texture2D(uLmB, lmUv).rgb * uGain.y, uMix);
          irradiance += lmc * PI;` : `irradiance += getIBLIrradiance(geometryNormal);`}
        ${interior ? '' : 'irradiance += uAmb * (2.2 + transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix).y);'}
        { vec3 R = reflect(-geometryViewDir, geometryNormal); R = normalize(mix(R, geometryNormal, pow4(material.roughness)));
          R = transformDirectionByInverseViewMatrix(R, viewMatrix);
          ${interior ? 'R = roomDir(vWp, R);' : ''}
          vec3 sp = textureLod(envMap, envMapRotation * R, roughnessToMip(material.roughness)).rgb * envMapIntensity;
          ${lm ? 'sp *= clamp(dot(lmc, vec3(.3333)) * 2.4, 0., 1.);' : ''}
          ${leaf ? 'sp *= .3;' : ''}
          radiance += sp; }`)
      .replace('#include <opaque_fragment>', `
        ${leaf ? 'outgoingLight += diffuseColor.rgb * uLeaf * (.35 + .65 * pow(max(dot(normalize(cameraPosition - vWp), -uSunDir), 0.), 2.));' : ''}
        ${haze ? 'outgoingLight = mix(outgoingLight, uHaze, max(1. - exp(-pow(distance(cameraPosition, vWp) / 420., 1.5)), smoothstep(220., 470., distance(cameraPosition, vWp))));' : ''}
        #include <opaque_fragment>`)
      .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>\n${cap ? 'if (!gl_FrontFacing && uCut < 9.) gl_FragColor = vec4(.17, .205, .225, 1.);' : ''}`);
  };
  mat.customProgramCacheKey = () => [at ?? '', interior, cap, cut, grass ? 1 : 0, wind, leaf, haze].join('|');
  return mat;
}

const px = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); px.channel = 1; px.needsUpdate = true;
const dummy = px;

// AgX แบบเดียวกับที่ใช้ใน Blender (look: Medium High Contrast)
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', () => {
  const src = THREE.ShaderChunk.tonemapping_pars_fragment; const i = src.indexOf('vec3 AgXToneMapping'); const j = src.indexOf('vec3 NeutralToneMapping');
  return src.slice(i, src.lastIndexOf('}', j) + 1).replace('AgXToneMapping', 'CustomToneMapping').replace('// v = agxLook(v, look);', 'color = clamp( color, 0.0, 1.0 ); color = mix( color, color * color * ( 3.0 - 2.0 * color ), 0.42 ); { float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ); color = l + 1.14 * ( color - l ); }');
});
