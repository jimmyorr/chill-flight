// The page the phone stays on between runs. Nearly black and nearly idle, so
// the phone cools down, and the words move about so they don't burn in.
export const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Phone lab</title>
<style>
  body {margin: 0; height: 100vh; background: #000; color: #777;
    font: 16px/1.5 -apple-system, sans-serif; overflow: hidden}
  main {position: absolute; left: 24px; right: 24px; top: 20vh}
  h1 {font-size: 18px; font-weight: 600; color: #999; margin: 0 0 4px}
  p {margin: 0}
</style>
</head>
<body>
<main><h1 id="title">Phone lab</h1><p id="text">Connecting</p></main>
<script>
  const ASK_MS = 10000;
  const title = document.getElementById('title');
  const text = document.getElementById('text');
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const say = (a, b) => {title.textContent = a; text.textContent = b;};

  // The key comes in the link once and is kept for the way back
  let key = location.hash.slice(1);
  if (key) localStorage.setItem('key', key);
  else key = localStorage.getItem('key');

  // Needs a tap on some phones; Auto-Lock set to Never does without
  const stayAwake = () =>
    navigator.wakeLock?.request('screen').catch(() => {});
  stayAwake();
  addEventListener('click', stayAwake);
  addEventListener('visibilitychange', () => {
    if (!document.hidden) stayAwake();
  });
  setInterval(() => {
    document.querySelector('main').style.top = 10 + Math.random() * 60 + 'vh';
  }, 60000);

  async function ask() {
    const reply = await fetch('/next', {
      method: 'POST',
      body: JSON.stringify({key, phone: navigator.userAgent}),
    });
    if (reply.status === 403) return {locked: true};
    if (!reply.ok) throw new Error(reply.status);
    return reply.json();
  }

  (async () => {
    for (;;) {
      if (!document.hidden) {
        try {
          const run = await ask();
          if (run.locked) {
            say('Wrong link', 'Open the link from the chat again.');
            return;
          }
          if (run.url) {
            for (let left = run.rest; left > 0; left--) {
              say('Next: ' + run.name, 'Cooling down, ' + left + ' s');
              await wait(1000);
            }
            location.replace(run.url);
            return;
          }
          say('Ready', 'Waiting for a test. Leave this page open.');
        } catch {
          say('No connection', 'Trying again.');
        }
      }
      await wait(ASK_MS);
    }
  })();
</script>
</body>
</html>
`;
