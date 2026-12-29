// Finds shaders the loading screen misses: each one is set up the first time
// something drawn with it comes near, which stops a phone for 0.05 to 0.4
// seconds in flight. Opens an ordinary flight, warps round the world by day and
// night, and lists every shader that turns up after takeoff with what uses it.
// Fix one by adding it to hooks.warmUps, or better, by sharing a shader.
// Usage: npm run audit:shaders [-- <view or query> ...]   (dev server on 5173)
// env: PRESET=mid STYLE=anime START='golf=1' (extra parameters to start with)
import {launch, openGame, warpGame} from './dev-browser.js';
import {AUDIT_SEED, VIEWS} from './views.js';

const NIGHT = 'tod=0.95';
// The lighthouses, the volcano and the train are at none of the views
const PLACES = {
  ...VIEWS,
  volcano: 'x=-5000&y=1500&z=5000&heading=0&tod=0.5',
  coast: 'x=7500&y=300&z=3000&heading=0&tod=0.5',
  townNight: `${VIEWS.town}&${NIGHT}`,
  coastNight: `x=7500&y=300&z=3000&heading=0&${NIGHT}`,
  snowNight: `${VIEWS.snow}&${NIGHT}`,
};
delete PLACES.xmas; // needs a fresh page

const asked = process.argv.slice(2);
const places = asked.length ? asked : Object.keys(PLACES);
const preset = process.env.PRESET || 'mid';
const style = process.env.STYLE || 'anime';

const browser = await launch();
const page = await openGame(
  browser,
  `seed=${AUDIT_SEED}&timeSpeed=0&weather=none&adaptive=0&autopilot=1&preset=${preset}&style=${style}&${process.env.START ?? ''}`,
  {width: 160, height: 160, scale: 1}
);
await page.evaluate(async () => {
  const {renderer, camera} = await window.gameModule('sky.js');
  const {scene} = await window.gameModule('scene.js');
  const {state} = await window.gameModule('state.js');
  const known = new Set(renderer.info.programs.map((p) => p.cacheKey));
  // openGame returns a little after takeoff: what turned up in between is late
  let first = known.size - state.warmUpMs.shaders;
  window.lateShaders = () => {
    // All round, not only what's in view. (renderer.compile would also set up
    // things that are never drawn, such as the models that only cast shadows)
    const facing = camera.quaternion.clone();
    const {fov, aspect} = camera;
    Object.assign(camera, {fov: 100, aspect: 1});
    camera.updateProjectionMatrix();
    for (let quarter = 0; quarter < 4; quarter++) {
      camera.rotation.set(-0.15, (quarter * Math.PI) / 2, 0, 'YXZ');
      camera.updateMatrixWorld();
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    }
    camera.quaternion.copy(facing);
    Object.assign(camera, {fov, aspect});
    camera.updateProjectionMatrix();
    const fresh = renderer.info.programs
      .map((p) => p.cacheKey)
      .filter((key) => !known.has(key));
    const users = new Map(fresh.map((key) => [key, new Set()]));
    scene.traverse((o) => {
      for (const material of [o.material, o.customDepthMaterial].flat()) {
        if (!material) continue;
        const {programs, currentProgram} = renderer.properties.get(material);
        for (const [key, program] of programs ?? []) {
          if (program !== currentProgram || !users.has(key)) continue;
          const names = [];
          for (let at = o; at && names.length < 3; at = at.parent)
            names.push(at.name || at.type);
          const {position, color} = o.geometry.attributes;
          users
            .get(key)
            .add(
              `${names.join(' < ')}, ${position.count} corners${color ? ' with colors' : ''}${o.isInstancedMesh ? ', instanced' : ''}, ${material.type} #${material.color?.getHexString()}`
            );
        }
      }
    });
    const late = fresh.map((key) => {
      known.add(key);
      const by = [...users.get(key)].slice(0, 3);
      return by.length ? by : [`? ${key.replace(/\s+/g, ' ').slice(-160)}`];
    });
    if (first > 0) late.push([`${first} more just after takeoff`]);
    first = 0;
    return late;
  };
});

let total = 0;
const report = async (name) => {
  const late = await page.evaluate(() => window.lateShaders());
  total += late.length;
  console.log(`${name}: ${late.length || 'none'}`);
  for (const users of late) console.log(`  - ${users.join('\n    ')}`);
};
await report('start');
for (const place of places) {
  await warpGame(page, PLACES[place] ?? place, {timeoutMs: 25000});
  await report(place);
}
console.log(`${total} late shaders`);
if (page.errors.length) console.log(page.errors.slice(0, 5));
await browser.close();
