// --- OTHER PLANES' MODELS ---
// The game's plane models as other planes wear them, in any livery: the
// traffic flying around (traffic.js) and the planes parked at the airports
// (airports.js).
import * as THREE from 'three';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {createMaterial} from './constants.js';
import {createBiplaneModel} from './biplane.js';
import {createTwinModel} from './twin.js';
import {createJetModel} from './jet.js';
import {createSeaplaneModel} from './airplane.js';
import {createBuggyModel} from './buggy-model.js';
import {softenAnimeLight} from './art-style.js';

// The seaplane flies without the player's pontoons, so it has no landing
// gear; the buggy is for friends driving one (multiplayer.js)
export const PLANE_BUILDERS = {
  seaplane: (opts) => createSeaplaneModel({...opts, pontoons: false}),
  biplane: createBiplaneModel,
  twin: createTwinModel,
  jet: createJetModel,
  buggy: createBuggyModel,
};

// One set of materials per livery, shared by every plane wearing it
const liveryMats = new Map();
function materialsFor(livery) {
  if (!liveryMats.has(livery)) {
    const entry =
      ChillFlightLogic.PLANE_LIVERIES[livery] ||
      ChillFlightLogic.PLANE_LIVERIES[0];
    const jetColors = ChillFlightLogic.getJetColors(entry.paint);
    const carColors = ChillFlightLogic.getCarColors(entry.paint);
    liveryMats.set(livery, {
      planeMat: createMaterial({color: entry.accent, flatShading: true}),
      planeWhiteMat: createMaterial({color: entry.body, flatShading: true}),
      planePinstripeMat: createMaterial({
        color: entry.pinstripe,
        flatShading: true,
        roughness: 0.48,
      }),
      jetUpperMat: createMaterial({
        color: jetColors.upper,
        flatShading: true,
        roughness: 0.44,
        metalness: 0.14,
      }),
      jetLowerMat: createMaterial({
        color: jetColors.lower,
        flatShading: true,
        roughness: 0.45,
        metalness: 0.12,
      }),
      jetAccentMat: createMaterial({
        color: jetColors.accent,
        flatShading: true,
        roughness: 0.38,
        metalness: 0.1,
      }),
      carBodyMat: createMaterial({
        color: carColors.body,
        flatShading: true,
        roughness: 0.55,
      }),
      carAccentMat: createMaterial({
        color: carColors.accent,
        flatShading: true,
        roughness: 0.52,
      }),
    });
  }
  return liveryMats.get(livery);
}

// The raiders in Waves: near-black planes, their trim lit up so they can
// still be seen at night, white, or red for an ace
const raiderMats = new Map();
export function raiderMaterials(kind) {
  if (!raiderMats.has(kind)) {
    const paint = (color, more) =>
      createMaterial({color, flatShading: true, roughness: 0.6, ...more});
    const trim =
      kind === 'ace'
        ? paint(0xe0271c, {emissive: 0xd01a10, emissiveIntensity: 0.6})
        : paint(0xf4f6f8, {emissive: 0xdfe8f2, emissiveIntensity: 0.6});
    const body = paint(0x2f333b);
    raiderMats.set(kind, {
      planeMat: trim,
      planeWhiteMat: body,
      planePinstripeMat: trim,
      jetUpperMat: body,
      jetLowerMat: paint(0x23262d),
      jetAccentMat: trim,
    });
  }
  return raiderMats.get(kind);
}

// A plane of the given type (a PLANE_BUILDERS key) in livery number `livery`
// (ChillFlightLogic.PLANE_LIVERIES), or its police pursuit variant when `police`
// is true, or a raider's when `raider` is 'raider' or 'ace', casting shadows
export function buildPlaneModel(
  type,
  livery,
  {police = false, raider = null} = {}
) {
  const mats = police
    ? null
    : raider
      ? raiderMaterials(raider)
      : materialsFor(livery);
  const model = PLANE_BUILDERS[type]({
    planeColor: ChillFlightLogic.PLANE_COLORS[livery],
    ...(mats || {}),
    police,
  });
  model.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = false;
    }
  });
  softenAnimeLight(model);
  return model;
}

// Whether a material is one of the shared livery materials (not to be
// disposed with a plane)
export function isLiveryMaterial(material) {
  for (const m of liveryMats.values()) {
    if (
      m.planeMat === material ||
      m.planeWhiteMat === material ||
      m.planePinstripeMat === material ||
      m.jetUpperMat === material ||
      m.jetLowerMat === material ||
      m.jetAccentMat === material ||
      m.carBodyMat === material ||
      m.carAccentMat === material
    ) {
      return true;
    }
  }
  return false;
}

const _tipBox = new THREE.Box3();
const _v = new THREE.Vector3();

// The middle of each wingtip's outer end, [left, right], in the model's
// parent's space: the vertices within a unit of the plane's widest point,
// averaged. Traffic hangs its navigation lights there.
export function wingtipPoints(model) {
  model.updateMatrixWorld(true);
  _tipBox.setFromObject(model);
  const tips = [
    {x: _tipBox.min.x, sum: new THREE.Vector3(), n: 0},
    {x: _tipBox.max.x, sum: new THREE.Vector3(), n: 0},
  ];
  model.traverse((child) => {
    const pos = child.isMesh && child.geometry.attributes.position;
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
      for (const tip of tips) {
        if (Math.abs(_v.x - tip.x) < 1) {
          tip.sum.add(_v);
          tip.n++;
        }
      }
    }
  });
  return tips.map((tip) => tip.sum.divideScalar(tip.n).setX(tip.x));
}
