// Put into the page of test builds only (vite.config.js, VITE_LAB), ahead of
// the game. In a run (?lab=<token>) it sends what ?perf=test or ?perf=fly
// finds, or why there's nothing, and goes back to the lab's page.
(() => {
  const LAB = 'https://chill-flight-lab.jimmyorr.workers.dev';
  const params = new URLSearchParams(location.search);
  const token = params.get('lab');
  const LIMIT_MS = 6 * 60 * 1000 + (+params.get('perfSeconds') || 0) * 1000;
  if (!token) return;
  const errors = [];
  let sent = false;
  const post = (path, data) =>
    fetch(LAB + path, {method: 'POST', body: JSON.stringify({token, ...data})});
  const back = () => location.replace(LAB + '/');

  async function send(result, picture = null) {
    if (sent) return;
    sent = true;
    for (let i = 0; i < 5; i++) {
      try {
        const reply = await post('/finish', {
          result: {
            ...result,
            ...(load && {load}),
            errors,
            phone: navigator.userAgent,
          },
          picture,
        });
        if (reply.ok) break;
      } catch {
        // No connection for a moment
      }
      await new Promise((done) => setTimeout(done, 3000 * (i + 1)));
    }
    back();
  }

  // ?perfLoad=1: what the page's own thread does until the loading screen goes
  // (needs the header these builds are served with, and Chrome)
  let load = null;
  async function watchLoad() {
    const profiler = new Profiler({sampleInterval: 10, maxBufferSize: 20000});
    while (document.getElementById('loading-overlay')?.style.display !== 'none')
      await new Promise((done) => setTimeout(done, 100));
    const {frames, stacks, samples} = await profiler.stop();
    const own = {}; // time in each function itself
    const all = {}; // and with what it calls: [ms, from, to]
    const seconds = []; // how busy each second was, of 100
    let last = 0;
    for (const {timestamp, stackId} of samples) {
      const ms = timestamp - last;
      last = timestamp;
      if (stackId === undefined) continue;
      const second = Math.floor(timestamp / 1000);
      seconds[second] = (seconds[second] ?? 0) + Math.round(ms / 10);
      const names = new Set();
      for (let id = stackId; id !== undefined; id = stacks[id].parentId) {
        const {name, line} = frames[stacks[id].frameId];
        const called = `${name || '?'}:${line ?? ''}`;
        if (!names.size) own[called] = (own[called] ?? 0) + ms;
        names.add(called);
      }
      for (const name of names) {
        all[name] ??= [0, Math.round(timestamp), 0];
        all[name][0] += ms;
        all[name][2] = Math.round(timestamp);
      }
    }
    const top = (list, time, count) =>
      Object.entries(list)
        .sort((a, b) => time(b[1]) - time(a[1]))
        .slice(0, count)
        .map(([name, value]) => `${name} ${[value].flat().map(Math.round)}`);
    load = {
      seconds,
      own: top(own, (ms) => ms, 50),
      all: top(all, ([ms]) => ms, 120),
    };
  }
  if (params.get('perfLoad') === '1' && typeof Profiler !== 'undefined')
    watchLoad().catch((e) => note(`load: ${e}`));

  const note = (message) => errors.length < 10 && errors.push(String(message));
  addEventListener('error', (e) => note(e.message || 'a file failed to load'));
  addEventListener('unhandledrejection', (e) => note(e.reason));
  setTimeout(() => send({failed: 'took too long'}), LIMIT_MS);
  // A page that crashes is loaded again by the browser: the lab counts
  post('/start')
    .then((reply) => reply.json())
    .then(({go}) => go || back())
    .catch(() => {});
  // Nobody touches the phone during a run: keep the screen on. (The lock is
  // lost whenever the page is out of sight.)
  const stayAwake = () =>
    document.visibilityState === 'visible' &&
    navigator.wakeLock?.request('screen').catch((e) => note(`awake: ${e}`));
  if (!navigator.wakeLock) note('awake: not supported');
  document.addEventListener('visibilitychange', stayAwake);
  addEventListener('click', stayAwake); // iPhones only allow it after a tap
  stayAwake();
  window.phoneLab = {send};
})();
