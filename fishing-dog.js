// --- FISHING: THE DOG ---
// The golden retriever that keeps you company (fishing.js): one skinned mesh,
// so its coat bends with it, posed by hand every frame. It sits and watches
// the float, lies down and dozes off when nothing bites, is on its feet at a
// bite and has a good sniff at what you land.
// Model space: +z ahead, +y up, on the ground at y = 0; about 4 units a meter.
import * as THREE from 'three';
import {Builder} from './rail-models.js';

const COAT = [0xd99b52, 0xdea35c, 0xd2934b];
const CREAM = [0xeecb95, 0xf2d5a4, 0xe8c28a];
const EAR = [0xbd7c38, 0xc4843f, 0xb47432];
const DARK = 0x241d18;
const COLLAR = 0xc4513d;
const BRASS = 0xd6aa4b;
const TONGUE = 0xe0797c;
const SHINE = 0xffffff;

// How long the bones are, and where they join (in their parent's space)
const BACK = 0.5; // hips to the middle of the back
const SHOULDER = [0.2, -0.1, 0.4];
const NECK = [0, 0.1, 0.5];
const NECK_LONG = 0.3;
const HEAD = 1.14; // (a bit of a big head)
const HIP = [0.19, -0.02, 0];
const TAIL = [0, 0.1, -0.2];
const TAIL_LONG = 0.27;
const ARM = 0.5;
const FORE = 0.54;
const THIGH = 0.42;
const SHIN = 0.45;
const PAW_HIGH = 0.09; // the wrist, off the ground
const NECK_REST = 0.45; // the neck's rise from the back, as modelled

const BONES = [
  ...['hips', 'chest', 'neck', 'head', 'jaw', 'tongue', 'eyes', 'earL', 'earR'],
  ...['tail0', 'tail1', 'tail2'],
  ...['L', 'R'].flatMap((s) =>
    ['arm', 'fore', 'paw', 'thigh', 'shin', 'foot'].map((name) => name + s)
  ),
];
const INDEX = Object.fromEntries(BONES.map((name, i) => [name, i]));

// --- The model ---

// A tone of the coat for each facet, the same every time
const tone = (tones, i, k) => tones[(i * 7 + k * 5 + ((i * k) % 4)) % 3];

/** Closed rings [z, half width, half height, middle's height, middle's x]
 * along z. `color(i, k, up)` gets the facet's rise, from -1 below to 1. */
function tube(b, rings, sides, color, middle = 0) {
  const at = ([z, w, h, y = 0, x = 0], k) => {
    const a = ((k + 0.5) / sides) * Math.PI * 2;
    return [x + Math.sin(a) * w, y + middle - Math.cos(a) * h, z];
  };
  const last = rings.length - 1;
  for (let i = 1; i <= last; i++) {
    const [p, q] = [rings[i - 1], rings[i]];
    const from = [0, 1, 2].map(
      (n) =>
        ([p[4] ?? 0, (p[3] ?? 0) + middle, p[0]][n] +
          [q[4] ?? 0, (q[3] ?? 0) + middle, q[0]][n]) /
        2
    );
    for (let k = 0; k < sides; k++) {
      const up = -Math.cos(((k + 1) / sides) * Math.PI * 2);
      const hex = typeof color === 'function' ? color(i, k, up) : color;
      b.quad(at(p, k), at(p, k + 1), at(q, k + 1), at(q, k), hex, from);
    }
  }
  for (const [ring, inner] of [
    [rings[0], rings[1]],
    [rings[last], rings[last - 1]],
  ]) {
    if (ring[1] < 0.02) continue;
    const c = [ring[4] ?? 0, (ring[3] ?? 0) + middle, ring[0]];
    const from = [c[0], c[1], inner[0]];
    const up = 0;
    const hex =
      typeof color === 'function'
        ? color(ring === rings[0] ? 1 : last, 0, up)
        : color;
    for (let k = 0; k < sides; k++)
      b.tri(c, at(ring, k), at(ring, k + 1), hex, from);
  }
}

const coat = (i, k) => tone(COAT, i, k);
const cream = (i, k) => tone(CREAM, i, k);
// Golden above, cream below
const twoTone = (edge) => (i, k, up) => tone(up < edge ? CREAM : COAT, i, k);

const step = (t) => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};

/** The mesh as modelled, each corner tied to one or two bones. */
function dogGeometry(rest) {
  const all = new Builder();
  const index = [];
  const weight = [];
  // `shape` is built in the bone's own space; `share(x, y, z)`, if given,
  // says how much of a corner goes with bone `other` instead
  const part = (bone, shape, other, share) => {
    const b = new Builder();
    shape(b);
    for (let i = 0; i < b.pos.length; i += 3) {
      const w = other ? share(b.pos[i], b.pos[i + 1], b.pos[i + 2]) : 0;
      index.push(INDEX[bone], INDEX[other ?? bone], 0, 0);
      weight.push(1 - w, w, 0, 0);
    }
    all.model(b.geometry(false), rest[INDEX[bone]]);
  };

  // Rump to chest in one, bending in the middle
  part(
    'hips',
    (b) =>
      tube(
        b,
        [
          [-0.28, 0.12, 0.13, 0.04],
          [-0.19, 0.27, 0.27, 0],
          [0.02, 0.36, 0.35, -0.03],
          [0.26, 0.35, 0.34, -0.03],
          [0.5, 0.35, 0.36, -0.04],
          [0.74, 0.38, 0.42, -0.07],
          [0.94, 0.37, 0.42, -0.06],
          [1.08, 0.28, 0.32, -0.02],
          [1.14, 0.12, 0.14, 0.02],
        ],
        10,
        (i, k, up) =>
          tone(up < -0.6 || (i > 6 && up < 0.2) ? CREAM : COAT, i, k)
      ),
    'chest',
    (x, y, z) => step((z - 0.22) / 0.56)
  );
  // The neck, with a cream ruff in front
  part(
    'neck',
    (b) => {
      tube(
        b,
        [
          [-0.2, 0.26, 0.26, -0.05],
          [-0.04, 0.33, 0.36, -0.06],
          [0.12, 0.28, 0.29, -0.02],
          [0.32, 0.22, 0.22, 0.01],
          [0.42, 0.1, 0.1, 0.02],
        ],
        9,
        twoTone(-0.3)
      );
      // Collar and tag
      tube(
        b,
        [
          [0.14, 0.285, 0.295, -0.015],
          [0.21, 0.27, 0.275, -0.005],
        ],
        9,
        COLLAR
      );
      tube(
        b,
        [
          [0.1, 0.045, 0.02, -0.325],
          [0.14, 0.055, 0.025, -0.325],
          [0.18, 0.03, 0.02, -0.32],
        ],
        6,
        BRASS
      );
    },
    'chest',
    (x, y, z) => step((0.12 - z) / 0.3) * 0.8
  );

  part('head', (b) => {
    // Skull, brow, stop and muzzle
    tube(
      b,
      [
        [-0.25, 0.13, 0.13, 0.13],
        [-0.14, 0.255, 0.23, 0.13],
        [0.04, 0.29, 0.26, 0.145],
        [0.19, 0.26, 0.235, 0.135],
        [0.28, 0.205, 0.175, 0.09],
        [0.38, 0.165, 0.13, 0.06],
        [0.51, 0.155, 0.12, 0.055],
        [0.59, 0.105, 0.085, 0.06],
      ],
      10,
      (i, k, up) => {
        // A pale muzzle and cheeks
        if (i >= 6) return tone(CREAM, i, k);
        if (i >= 5 && up < 0.6) return tone(CREAM, i, k);
        if (i === 4 && up < -0.1) return tone(CREAM, i, k);
        return tone(up < -0.75 ? CREAM : COAT, i, k);
      }
    );
    // Nose
    tube(
      b,
      [
        [0.53, 0.05, 0.035, 0.14],
        [0.59, 0.08, 0.062, 0.125],
        [0.65, 0.05, 0.04, 0.12],
      ],
      7,
      DARK
    );
    // Brows, which give it its worried look
    for (const s of [-1, 1]) {
      tube(
        b,
        [
          [0.16, 0.02, 0.015, 0.33, s * 0.1],
          [0.2, 0.05, 0.03, 0.325, s * 0.11],
          [0.25, 0.025, 0.018, 0.3, s * 0.115],
        ],
        6,
        cream
      );
    }
  });
  part('eyes', (b) => {
    for (const s of [-1, 1]) {
      const x = s * 0.155;
      tube(
        b,
        [
          [-0.03, 0.05, 0.05, 0, x],
          [0.025, 0.058, 0.064, 0, x + s * 0.004],
          [0.05, 0.025, 0.03, 0, x + s * 0.006],
        ],
        7,
        DARK
      );
      tube(
        b,
        [
          [0.03, 0.014, 0.014, 0.024, x + s * 0.016],
          [0.056, 0.008, 0.008, 0.024, x + s * 0.016],
        ],
        4,
        SHINE
      );
    }
  });
  part('jaw', (b) => {
    tube(
      b,
      [
        [-0.06, 0.12, 0.05, -0.01],
        [0.1, 0.115, 0.045, -0.02],
        [0.24, 0.085, 0.035, -0.015],
        [0.29, 0.045, 0.02, -0.01],
      ],
      8,
      cream
    );
  });
  part('tongue', (b) =>
    tube(
      b,
      [
        [0.02, 0.07, 0.012, 0.03],
        [0.2, 0.065, 0.014, 0.026],
        [0.29, 0.06, 0.013, 0.014],
        [0.35, 0.035, 0.01, -0.012],
      ],
      6,
      TONGUE
    )
  );
  // Ears: soft flaps, hung from the top of the head (down is the bone's +z)
  for (const [name, s] of [
    ['earL', 1],
    ['earR', -1],
  ]) {
    part(name, (b) =>
      tube(
        b,
        [
          [-0.05, 0.04, 0.07],
          [0.03, 0.055, 0.12, 0, s * 0.02],
          [0.17, 0.05, 0.145, 0.01, s * 0.03],
          [0.31, 0.04, 0.115, 0.03, s * 0.015],
          [0.4, 0.02, 0.05, 0.045, 0],
        ],
        7,
        (i, k) => tone(EAR, i, k)
      )
    );
  }

  // The tail in one feathery sweep over three bones
  const tail = [
    [-0.06, 0.07, 0.07],
    [0.1, 0.085, 0.09, -0.01],
    [0.27, 0.115, 0.15, -0.045],
    [0.46, 0.13, 0.19, -0.075],
    [0.62, 0.11, 0.16, -0.07],
    [0.76, 0.05, 0.07, -0.02],
    [0.84, 0.012, 0.015, 0],
  ];
  const b = new Builder();
  tube(b, tail, 7, (i, k, up) => tone(up < -0.5 || i > 4 ? CREAM : COAT, i, k));
  for (let i = 0; i < b.pos.length; i += 3) {
    // Along the tail in bones: half way through one it's all that bone's
    const t = Math.min(2, Math.max(0, b.pos[i + 2] / TAIL_LONG - 0.5));
    const n = Math.min(1, Math.floor(t));
    index.push(INDEX.tail0 + n, INDEX.tail0 + n + 1, 0, 0);
    weight.push(1 - step(t - n), step(t - n), 0, 0);
  }
  all.model(b.geometry(false), rest[INDEX.tail0]);

  for (const side of ['L', 'R']) {
    // (each blends into the next at the joint; +y is a leg's front)
    const knee = (long) => (x, y, z) => step((z - long + 0.12) / 0.24) * 0.6;
    part(
      'arm' + side,
      (b) =>
        tube(
          b,
          [
            [-0.12, 0.1, 0.13],
            [0.04, 0.135, 0.19],
            [0.24, 0.12, 0.15],
            [0.42, 0.11, 0.13],
            [0.53, 0.07, 0.08],
          ],
          8,
          coat
        ),
      'fore' + side,
      knee(ARM)
    );
    part('fore' + side, (b) =>
      tube(
        b,
        [
          [-0.05, 0.08, 0.095, -0.01],
          [0.1, 0.1, 0.13, -0.03],
          [0.3, 0.085, 0.105, -0.02],
          [0.5, 0.075, 0.075],
          [0.57, 0.065, 0.065],
        ],
        8,
        // Feathers down the back of the leg
        (i, k, up) => tone(up < -0.5 ? CREAM : COAT, i, k)
      )
    );
    part(
      'thigh' + side,
      (b) =>
        tube(
          b,
          [
            [-0.16, 0.08, 0.13],
            [-0.02, 0.135, 0.23],
            [0.16, 0.145, 0.235],
            [0.32, 0.115, 0.17],
            [0.44, 0.08, 0.1],
          ],
          8,
          coat
        ),
      'shin' + side,
      knee(THIGH)
    );
    part('shin' + side, (b) =>
      tube(
        b,
        [
          [-0.05, 0.085, 0.1],
          [0.12, 0.085, 0.11, -0.01],
          [0.3, 0.075, 0.09, -0.01],
          [0.47, 0.06, 0.065],
        ],
        8,
        coat
      )
    );
    const paw = (b) => {
      tube(
        b,
        [
          [-0.08, 0.055, 0.05, -0.03],
          [0, 0.105, 0.075, -0.015],
          [0.12, 0.12, 0.065, -0.025],
          [0.19, 0.075, 0.04, -0.045],
        ],
        8,
        cream
      );
    };
    part('paw' + side, paw);
    part('foot' + side, (b) =>
      tube(
        b,
        [
          [-0.05, 0.05, 0.05],
          [0.1, 0.065, 0.06],
          [0.24, 0.095, 0.065, -0.005],
          [0.37, 0.095, 0.055, -0.015],
          [0.43, 0.065, 0.035, -0.02],
        ],
        8,
        cream
      )
    );
  }

  const geo = all.geometry();
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
  return geo;
}

// --- Posing ---

/** How the dog holds itself. Heights and places in units, angles in radians
 * (up is positive, and to its left). */
export const DOG_POSES = {
  sit: {
    ...{hipY: 0.36, hipZ: -0.42, back: 0.95, bend: 0.15, neck: 1.2},
    ...{pawZ: 0.24, pawX: 0.17, elbowOut: 0},
    ...{hockY: 0.1, hockZ: -0.44, toeZ: -0.06, footX: 0.33, kneeOut: 0.45},
    ...{tail0: -0.55, tail1: -0.12, tail2: 0.1, curl: 0.42},
  },
  lie: {
    ...{hipY: 0.4, hipZ: -0.62, back: 0.02, bend: 0.14, neck: 0.95},
    ...{pawZ: 0.86, pawX: 0.2, elbowOut: 1},
    ...{hockY: 0.09, hockZ: -0.6, toeZ: -0.2, footX: 0.4, kneeOut: 0.8},
    ...{tail0: -0.5, tail1: -0.15, tail2: 0.08, curl: 0.5},
  },
  // Chin on its paws
  doze: {
    ...{hipY: 0.38, hipZ: -0.62, back: 0, bend: 0.02, neck: -0.42},
    ...{pawZ: 0.86, pawX: 0.2, elbowOut: 1},
    ...{hockY: 0.09, hockZ: -0.6, toeZ: -0.2, footX: 0.4, kneeOut: 0.8},
    ...{tail0: -0.5, tail1: -0.18, tail2: 0, curl: 0.6},
  },
  stand: {
    ...{hipY: 1, hipZ: -0.74, back: 0.1, bend: 0.06, neck: 0.95},
    ...{pawZ: 0.24, pawX: 0.18, elbowOut: 0},
    ...{hockY: 0.32, hockZ: -0.92, toeZ: -0.72, footX: 0.21, kneeOut: 0.1},
    ...{tail0: 0.35, tail1: 0.7, tail2: 0.95, curl: 0},
  },
};
const POSE_KEYS = Object.keys(DOG_POSES.sit);

/** A pose to fill in: the stance (above) and what goes on top of it. */
export const newDogPose = (stance = 'sit') => ({
  ...DOG_POSES[stance],
  ...{headYaw: 0, headPitch: 0, headRoll: 0},
  ...{perk: 0, earSwing: 0, jaw: 0, blink: 0, breath: 0},
  // Sideways bend of the tail, and how far through its swing each bone is
  ...{wag: 0, wagPhase: 0, reach: 0, lift: 0, steps: 0, stepPhase: 0},
});

const _v = Array.from({length: 8}, () => new THREE.Vector3());
const _side = new THREE.Vector3(1, 0, 0);
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

// A bone at p, its +z along `dir`, its x as near `side` as that lets it
function along(out, p, dir, side = _side) {
  _z.copy(dir).normalize();
  _y.crossVectors(_z, side).normalize();
  _x.crossVectors(_y, _z);
  return out.makeBasis(_x, _y, _z).setPosition(p);
}

// Turned by yaw, pitch (up) and roll in `parent`'s space, at x, y, z there
function turned(out, parent, [x, y, z], yaw, up, roll = 0) {
  out.makeRotationFromEuler(_e.set(-up, yaw, roll)).setPosition(x, y, z);
  return parent ? out.premultiply(parent) : out;
}

// Two bones from a to c, bent towards `pole`; the joint goes in `out`
function bent(a, c, first, second, pole, out) {
  _z.subVectors(c, a);
  const far = Math.min(_z.length(), (first + second) * 0.999);
  _z.normalize();
  const near = (first * first - second * second + far * far) / (2 * far);
  const off = Math.sqrt(Math.max(0, first * first - near * near));
  _y.copy(pole).addScaledVector(_z, -_z.dot(pole)).normalize();
  return out.copy(a).addScaledVector(_z, near).addScaledVector(_y, off);
}

/** Works out all the bones, in the dog's space, from a pose. */
export function poseDogBones(m, pose) {
  const at = (name) => m[INDEX[name]];
  const p = pose;
  const breath = p.breath * 0.012;
  const hips = turned(
    at('hips'),
    null,
    [0, p.hipY + p.lift, p.hipZ],
    0,
    p.back
  );
  const chest = turned(at('chest'), hips, [0, breath, BACK], 0, p.bend);
  // (its chest fills as it breathes)
  chest.scale(_v[0].set(1 + breath * 2.2, 1 + breath * 2.2, 1));

  // The neck takes some of the head's turning
  const neck = at('neck');
  _v[0].set(...NECK).applyMatrix4(chest);
  const neckYaw = p.headYaw * 0.45;
  const rise = p.neck + p.headPitch * 0.25;
  neck.makeRotationFromEuler(_e.set(-rise, neckYaw, p.headRoll * 0.3));
  neck.setPosition(_v[0]);
  _v[1].set(0, 0, NECK_LONG + p.reach).applyMatrix4(neck);
  const head = at('head');
  head.makeRotationFromEuler(_e.set(-p.headPitch, p.headYaw, p.headRoll));
  head.scale(_v[2].setScalar(HEAD)).setPosition(_v[1]);
  turned(at('jaw'), head, [0, -0.045, 0.27], 0, -p.jaw * 0.5);
  // (the tongue's only out when it pants)
  const out = Math.min(1, p.jaw * 2);
  turned(at('tongue'), at('jaw'), [0, 0, 0], 0, -0.12 * out);
  at('tongue').scale(_v[2].set(1, 1, 0.7 + 0.45 * out));
  turned(at('eyes'), head, [0, 0.205, 0.215], 0, 0.12);
  at('eyes').scale(_v[2].set(1, 1 - 0.9 * p.blink, 1 - 0.25 * p.blink));
  for (const [name, s] of [
    ['earL', 1],
    ['earR', -1],
  ]) {
    // Hanging down, a little out; pricked, they lift and come forward
    turned(at(name), head, [s * 0.235, 0.275 + p.perk * 0.02, 0], 0, 0);
    _m.makeRotationFromEuler(
      _e.set(
        Math.PI / 2 - 0.12 - p.earSwing - p.perk * 0.35,
        s * (0.2 + p.perk * 0.28 + Math.abs(p.earSwing) * 0.3),
        0,
        'ZXY'
      )
    );
    _e.order = 'YXZ';
    at(name).multiply(_m);
  }

  // The tail, bone by bone, never through the floor
  _v[0].set(...TAIL).applyMatrix4(hips);
  for (let i = 0; i < 3; i++) {
    const swing = Math.sin(p.wagPhase - i * 0.7) * p.wag * (0.55 + i * 0.35);
    const yaw = Math.PI + p.curl * (0.5 + i * 0.7) + swing;
    const up = p['tail' + i];
    _v[1].set(
      Math.sin(yaw) * Math.cos(up),
      Math.sin(up),
      Math.cos(yaw) * Math.cos(up)
    );
    const low = 0.17 - i * 0.02;
    _v[1].y = Math.max(_v[1].y, (low - _v[0].y) / TAIL_LONG);
    along(at('tail' + i), _v[0], _v[1], _x.set(-1, 0, 0).clone());
    _v[0].addScaledVector(_v[1].normalize(), TAIL_LONG);
  }

  for (const [side, s] of [
    ['L', 1],
    ['R', -1],
  ]) {
    // Stepping on the spot, opposite corners together
    const beat = p.stepPhase + (s > 0 ? 0 : Math.PI);
    const front = Math.max(0, Math.sin(beat)) * p.steps;
    const hind = Math.max(0, -Math.sin(beat)) * p.steps;

    const shoulder = _v[2].set(s * SHOULDER[0], SHOULDER[1], SHOULDER[2]);
    shoulder.applyMatrix4(chest);
    const wrist = _v[3].set(s * p.pawX, PAW_HIGH + front * 0.16, p.pawZ);
    const pole = _v[4].set(s * p.elbowOut * 0.7, 0.05, -1);
    const elbow = bent(shoulder, wrist, ARM, FORE, pole, _v[5]);
    elbow.y = Math.max(elbow.y, 0.1);
    along(at('arm' + side), shoulder, _v[6].subVectors(elbow, shoulder));
    along(at('fore' + side), elbow, _v[6].subVectors(wrist, elbow));
    turned(at('paw' + side), null, wrist.toArray(), s * 0.08, -front * 0.5);

    const hip = _v[2].set(s * HIP[0], HIP[1], HIP[2]).applyMatrix4(hips);
    const hock = _v[3].set(s * p.footX, p.hockY + hind * 0.14, p.hockZ);
    pole.set(s * p.kneeOut, 0.5, 1);
    const knee = bent(hip, hock, THIGH, SHIN, pole, _v[5]);
    along(at('thigh' + side), hip, _v[6].subVectors(knee, hip));
    along(at('shin' + side), knee, _v[6].subVectors(hock, knee));
    _v[6].set(s * 0.04, 0.05 + hind * 0.1 - hock.y, p.toeZ - p.hockZ);
    along(at('foot' + side), hock, _v[6]);
  }
  return m;
}

// The bones as modelled: standing, neck part way up, legs and tail straight
function restBones() {
  const m = BONES.map(() => new THREE.Matrix4());
  const at = (name) => m[INDEX[name]];
  turned(at('hips'), null, [0, 1, 0], 0, 0);
  turned(at('chest'), at('hips'), [0, 0, BACK], 0, 0);
  turned(at('neck'), at('chest'), NECK, 0, NECK_REST);
  turned(at('head'), at('neck'), [0, 0, NECK_LONG], 0, -NECK_REST);
  turned(at('jaw'), at('head'), [0, -0.045, 0.27], 0, 0);
  turned(at('tongue'), at('jaw'), [0, 0, 0], 0, 0);
  turned(at('eyes'), at('head'), [0, 0.205, 0.215], 0, 0.12);
  for (const [name, s] of [
    ['earL', 1],
    ['earR', -1],
  ]) {
    turned(at(name), at('head'), [s * 0.235, 0.275, 0], 0, -Math.PI / 2);
  }
  for (let i = 0; i < 3; i++) {
    const [, y, z] = TAIL;
    turned(at('tail' + i), at('hips'), [0, y, z - i * TAIL_LONG], Math.PI, 0);
  }
  for (const [side, s] of [
    ['L', 1],
    ['R', -1],
  ]) {
    const down = (name, x, y, z) =>
      along(at(name + side), new THREE.Vector3(x, y, z), _v[7].set(0, -1, 0));
    down('arm', s * 0.2, 0.9, 0.9);
    down('fore', s * 0.2, 0.9 - ARM, 0.9);
    turned(at('paw' + side), null, [s * 0.2, PAW_HIGH, 0.9], 0, 0);
    down('thigh', s * 0.2, 0.98, 0);
    down('shin', s * 0.2, 0.98 - THIGH, 0);
    turned(at('foot' + side), null, [s * 0.2, 0.1, 0], 0, 0);
  }
  return m;
}

/** The dog: `mesh`, `apply(pose)` to put it in one, and `headAt(out)`, where
 * its head is in the mesh's parent. */
export function createDog(material) {
  const rest = restBones();
  const mesh = new THREE.SkinnedMesh(dogGeometry(rest), material);
  mesh.name = 'fishing-dog';
  const bones = rest.map((matrix, i) => {
    const bone = new THREE.Bone();
    bone.name = BONES[i];
    bone.matrixAutoUpdate = false;
    bone.matrix.copy(matrix);
    return bone;
  });
  mesh.add(...bones);
  mesh.bind(
    new THREE.Skeleton(
      bones,
      rest.map((matrix) => matrix.clone().invert())
    ),
    new THREE.Matrix4()
  );
  mesh.frustumCulled = false;
  const matrices = bones.map((bone) => bone.matrix);
  const apply = (pose) => {
    poseDogBones(matrices, pose);
    for (const bone of bones) bone.matrixWorldNeedsUpdate = true;
  };
  apply(newDogPose());
  const headAt = (out) =>
    out
      .setFromMatrixPosition(bones[INDEX.head].matrix)
      .applyMatrix4(mesh.matrix);
  return {mesh, bones, apply, headAt};
}

// --- What it does ---

/** Seconds with nothing going on before it lies down, and drops off. */
export const DOG_REST = {LIE: 14, DOZE: 38};

const clamp = THREE.MathUtils.clamp;
// Closing in on `to` at `rate` a second, the same at any frame rate
const ease = (from, to, rate, dt) =>
  from + (to - from) * (1 - Math.exp(-rate * dt));

/** Its mind: `step(dt, now)` gives the pose to draw, and `facing`, how far
 * it has turned round. `now`: `phase` of the fishing, `phaseTime`, `petting`
 * and `alert` (seconds left), and the ways it could look, in its own space:
 * `float`, `fish` and `you`, each {yaw, up}. */
export function createDogMind(random = Math.random) {
  const pose = newDogPose();
  const mind = {pose, stance: 'sit', facing: 0, quiet: 0};
  let time = 0;
  let blinkIn = 2;
  let shut = 0;
  let glanceIn = 6;
  let glance = 0;
  let glanceYou = false;
  let yawn = 0;
  let flick = 0;
  let energy = 0;
  let swing = 0;
  let swingSpeed = 0;
  let turnSpeed = 0;
  let sleep = 0;
  let pant = 0;

  mind.step = (dt, now) => {
    time += dt;
    const {phase, phaseTime = 0, petting = 0, alert = 0} = now;
    const caught = phase === 'caught' || phase === 'landing';
    const fighting = phase === 'bite' || phase === 'reeling';
    const busy =
      petting > 0 || caught || phase === 'bite' || phase === 'charging';
    mind.quiet = busy
      ? 0
      : alert > 0
        ? Math.min(mind.quiet, 10)
        : mind.quiet + dt;

    // How it holds itself
    const before = mind.stance;
    mind.stance = 'sit';
    if (petting > 0) mind.stance = before === 'doze' ? 'lie' : 'sit';
    else if (phase === 'bite' || phase === 'landing') mind.stance = 'stand';
    else if (phase === 'reeling' || (caught && phaseTime < 2.4)) {
      // (on its feet until the line's quiet again)
      mind.stance = before === 'stand' || caught ? 'stand' : 'sit';
    } else if (mind.quiet > DOG_REST.DOZE) mind.stance = 'doze';
    else if (mind.quiet > DOG_REST.LIE) mind.stance = 'lie';
    if (mind.stance === 'lie' && before === 'sit') yawn = 1.9;
    const to = DOG_POSES[mind.stance];
    const rate =
      mind.stance === 'stand' ? 7 : mind.stance === 'doze' ? 1.6 : 3.2;
    for (const key of POSE_KEYS) pose[key] = ease(pose[key], to[key], rate, dt);

    // Round to the fish when you've landed one, and back again
    const face = caught ? clamp(now.fish?.yaw ?? 0, -1.1, 1.1) : 0;
    const off = face - mind.facing;
    turnSpeed = ease(turnSpeed, clamp(off * 3.4, -2.6, 2.6), 9, dt);
    mind.facing += turnSpeed * dt;
    const excited = phase === 'bite' || phase === 'landing';
    pose.steps = ease(
      pose.steps,
      Math.min(1, Math.abs(turnSpeed) * 1.2 + (phase === 'bite' ? 0.45 : 0)),
      8,
      dt
    );
    pose.stepPhase += dt * 13;
    pose.lift = pose.steps * 0.03 * Math.abs(Math.sin(pose.stepPhase));

    // Where it looks
    glanceIn -= dt;
    if (glanceIn < 0) {
      glanceIn = 3.5 + random() * 6;
      glanceYou = random() < 0.4;
      glance = glanceYou ? 0 : (random() - 0.5) * 1.5;
      if (random() < 0.5) flick = 1;
    }
    const awake = mind.stance !== 'doze';
    let yaw = awake ? glance : 0.12;
    let up = awake ? 0.02 : -0.12;
    let roll = 0;
    let headRate = 3.5;
    pose.reach = ease(pose.reach, 0, 4, dt);
    if (petting > 0) {
      // Leaning back into your hand
      yaw = clamp(now.you?.yaw ?? -1.6, -1.5, 1.5);
      up = 0.42;
      roll = Math.sin(time * 5) * 0.12 + 0.15;
      headRate = 5;
    } else if (caught) {
      const sniff = Math.max(0, Math.sin(time * 1.9));
      yaw = clamp((now.fish?.yaw ?? 0) - mind.facing, -1.2, 1.2);
      up =
        clamp(now.fish?.up ?? 0.5, -0.2, 0.85) +
        sniff * Math.sin(time * 21) * 0.04;
      roll = phaseTime > 2.4 ? Math.sin(time * 0.8) * 0.2 : 0;
      pose.reach = ease(pose.reach, sniff * 0.08, 10, dt);
      headRate = 6;
    } else if (awake && (fighting || alert > 0 || phase === 'casting')) {
      yaw = clamp(now.float?.yaw ?? 0, -0.9, 0.9);
      up = clamp(now.float?.up ?? -0.1, -0.35, 0.3);
      roll = alert > 0 && !fighting ? 0.24 : 0;
      headRate = 8;
    } else if (awake && glanceYou && glanceIn > 1.5) {
      // A look back at you over its shoulder
      yaw = clamp(now.you?.yaw ?? 0, -1.9, 1.9);
      up = 0.28;
      roll = 0.1;
    } else if (awake && phase === 'waiting' && glanceIn > 2.5) {
      yaw = clamp(now.float?.yaw ?? 0, -0.75, 0.75);
      up = clamp(now.float?.up ?? -0.1, -0.35, 0.3);
    }
    const [wasYaw, wasUp] = [pose.headYaw, pose.headPitch];
    pose.headYaw = ease(pose.headYaw, yaw, headRate, dt);
    pose.headPitch = ease(pose.headPitch, up, headRate, dt);
    pose.headRoll = ease(pose.headRoll, roll, headRate, dt);

    // Ears: up at a sound, trailing the head, and flicked now and then
    const heard = alert > 0 || excited || (caught && phaseTime < 3) ? 1 : 0;
    pose.perk = ease(pose.perk, petting > 0 ? -0.35 : heard, 9, dt);
    if (dt > 0) {
      const pull =
        (pose.headPitch - wasUp) / dt + Math.abs(pose.headYaw - wasYaw) / dt;
      swingSpeed +=
        (-swing * 90 - swingSpeed * 9 + pull * 5 + flick * 45) *
        Math.min(dt, 0.04);
      swing = clamp(swing + swingSpeed * Math.min(dt, 0.04), -0.5, 0.7);
      flick = ease(flick, 0, 12, dt);
    }
    pose.earSwing = swing;

    // Eyes and mouth
    sleep = ease(sleep, awake ? 0 : 1, awake ? 7 : 1.2, dt);
    blinkIn -= dt;
    if (blinkIn < 0) {
      blinkIn = 1.8 + random() * 3.6;
      shut = 0.15;
    }
    shut = Math.max(0, shut - dt);
    yawn = petting > 0 || heard ? 0 : Math.max(0, yawn - dt);
    const gape = yawn > 0 ? Math.sin((yawn / 1.9) * Math.PI) : 0;
    const happy = petting > 0 || fighting || caught ? 1 : 0;
    pant = ease(pant, happy, happy ? 4 : 1, dt);
    pose.jaw = Math.max(
      gape * 1.5,
      pant * (0.55 + 0.18 * Math.sin(time * 15)),
      0
    );
    pose.headPitch += gape * dt * 1.6;
    pose.blink = clamp(
      Math.max(sleep, shut > 0 ? 1 : 0, gape, petting > 0 ? 0.8 : 0),
      0,
      1
    );

    // Slow breaths, quick when it's panting
    pose.breath =
      Math.sin(time * (awake ? 2.2 : 1.4)) *
        (awake ? 0.8 : 1.5) *
        (1 - pant * 0.6) +
      Math.sin(time * 15) * pant * 0.5;

    // The tail: hard when it's happy, a thump when you look
    const wag = petting > 0 || excited ? 1 : caught ? 0.85 : fighting ? 0.6 : 0;
    const thump = awake && glanceYou && glanceIn > 1.5 ? 0.35 : 0;
    energy = ease(energy, Math.max(wag, thump), wag ? 5 : 2, dt);
    pose.wagPhase += dt * (7 + energy * 7);
    pose.wag = energy * 0.62;
    pose.curl *= 1 - energy * 0.12;
    return mind;
  };
  return mind;
}
