# Phone lab

Speed tests on a real phone that nobody has to touch. The phone keeps one page open (`https://chill-flight-lab.jimmyorr.workers.dev`), which asks this Cloudflare Worker for the next run every 10 seconds, opens a build of the game with `?perf=test` or `?perf=fly`, and comes back once that has sent its numbers and a small picture.

- **The phone:** open the link with its key (`/#<key>`, in the database's `settings` table), plug it in, set Auto-Lock to Never and turn Low Power Mode off. Testing stops while the phone is locked or shows another app, and goes on when the page is back. `seen iphone`, `seen android` and `seen mac` in `settings` are when each last asked. An iPhone and an Android phone can work side by side with the same link; two of the same kind can't. A Mac can join in with Safari, the tab in front and the Mac kept awake: its chip and browser are close to an iPhone's, so it's good for loading times and stutters, but it's too fast to stand in for frame rates.
- **The builds:** pushing to a `lab/…` branch deploys it to `https://lab.chill-flight.pages.dev` (`.github/workflows/lab.yml`), away from main and the preview. Each deploy also keeps an address of its own, `https://<id>.chill-flight.pages.dev`, so runs can go back and forth between two builds. Only these builds carry `in-game.js`, which sends the results, and only addresses under `chill-flight.pages.dev` are opened.
- **A run** is a row in the `runs` table of the D1 database `chill-flight-lab`; the oldest queued one goes first, on the `phone` it names (`iphone`, `android` or `mac`; any if left out), after `rest` seconds of cooling down. Compare builds in turns (A, B, B, A, …): a warm phone is slower. `result` holds the numbers (`commit` says which build really ran; `?perf=test` times are for the frame drawn `draws` times, except what `glass` saves, which is for one), `picture` the last frame. `loads` above 1 means the page crashed or was reloaded; after three it's given up as `failed`, and a run that takes over 6 minutes is too.

```sql
INSERT INTO runs (phone, name, url) VALUES
  ('android', 'main', 'https://lab.chill-flight.pages.dev/?perf=fly&start=1&hints=0&seed=20260928&x=0&y=413&z=0&heading=45&tod=0.614&timeSpeed=0&clouds=0.2&weather=clear');
SELECT id, phone, name, state, loads, result FROM runs ORDER BY id DESC LIMIT 10;
```

`?perfLoad=1` adds what the page's own thread did while loading (`load`: how busy each second was, and the functions that took longest).

Everything here is test data: rows can be deleted. The Worker is deployed on its own with `npx -y wrangler deploy` in this folder, and `npm run test:phone-lab` tests it.
