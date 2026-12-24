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
          result: {...result, errors, phone: navigator.userAgent},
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
