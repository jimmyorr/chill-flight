// map-worker.js
// Renders map tiles and bands off the main thread (see map-render.js), for
// the in-game map (map-tiles.js) and the map export page.
import './src/polyfills.js';
import {ChillFlightLogic} from './chill-flight-logic.js';
import {renderMapRows} from './map-render.js';

self.onmessage = function (e) {
  // A custom heightmap (?map= or a dropped image), for the jobs after it
  if (e.data.type === 'customMap') {
    ChillFlightLogic.customMap = e.data.customMap;
    return;
  }
  // The coast railway's line, found on the main thread
  if (e.data.type === 'rail') {
    ChillFlightLogic.giveRailLine(e.data.rail);
    return;
  }
  const {id, rowStart, rowEnd} = e.data;
  const pixels = renderMapRows(e.data);
  self.postMessage({id, rowStart, rowEnd, pixels}, [pixels.buffer]);
};
