// ?perfShaders=1: how long the device takes to set up each shader, one at a
// time, which makes the whole load longer. With ?perf=fly, and ?cold=1 to keep
// the device from taking them from its cache. A shader's hash is that of its
// code, to match it to the same one elsewhere
const DRAWS = [
  'drawArrays',
  'drawElements',
  'drawArraysInstanced',
  'drawElementsInstanced',
];

const shaders = []; // {hash, size, link, draws, drawn} in the order linked

function hashOf(code) {
  let hash = 0;
  for (let i = 0; i < code.length; i++)
    hash = (Math.imul(hash, 31) + code.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

export function timeShaders(gl) {
  const sources = new WeakMap(); // Of shaders
  const attached = new WeakMap(); // Shaders of programs
  const timings = new WeakMap(); // Of programs
  const {shaderSource, attachShader, linkProgram, useProgram} = gl;
  let drawing = null;
  gl.shaderSource = (shader, code) => {
    sources.set(shader, code);
    shaderSource.call(gl, shader, code);
  };
  gl.attachShader = (program, shader) => {
    attached.set(program, [...(attached.get(program) ?? []), shader]);
    attachShader.call(gl, program, shader);
  };
  gl.linkProgram = (program) => {
    const code = (attached.get(program) ?? []).map((s) => sources.get(s) ?? '');
    const from = performance.now();
    linkProgram.call(gl, program);
    // Asking waits for the answer
    gl.getProgramParameter(program, gl.LINK_STATUS);
    const timing = {
      hash: hashOf(code.join('')),
      link: performance.now() - from,
      drawn: 0,
      draws: 0,
    };
    timings.set(program, timing);
    shaders.push(timing);
  };
  gl.useProgram = (program) => {
    drawing = program && timings.get(program);
    useProgram.call(gl, program);
  };
  // Some of the work waits for the first drawing
  for (const name of DRAWS) {
    const draw = gl[name];
    gl[name] = (...args) => {
      const from = performance.now();
      draw.apply(gl, args);
      const ms = performance.now() - from;
      if (!drawing || ms < 2) return;
      drawing.drawn += ms;
      drawing.draws++;
    };
  }
}

// "hash link drawn draws", times in ms
export const shaderTimes = () =>
  shaders.map(({hash, link, drawn, draws}) =>
    [hash, Math.round(link), Math.round(drawn), draws].join(' ')
  );
