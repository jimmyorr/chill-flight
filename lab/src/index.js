// --- PHONE LAB ---
// Runs speed tests on a phone that nobody has to touch: the phone keeps this
// Worker's page open, which asks for the next run, goes to a build of the game
// and comes back when that has sent its result. See ../README.md.
import {PAGE} from './page.js';

const MAX_LOADS = 3; // a run whose page keeps crashing is given up
const MAX_BODY = 1_000_000;

// The game is on another address, so its results need CORS
const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
};
const reply = (data, status = 200) =>
  Response.json(data, {status, headers: HEADERS});

/** Where the phone may be sent: only this game's own builds. */
export function runUrl(address, token) {
  const url = new URL(address);
  const ours =
    url.protocol === 'https:' &&
    /^([a-z0-9-]+\.)?chill-flight\.pages\.dev$/.test(url.host);
  if (!ours) return null;
  url.searchParams.set('lab', token);
  return url.href;
}

/** One device of each kind can be at work at a time. */
export const phoneKind = (browser) =>
  /iPhone|iPad/.test(browser)
    ? 'iphone'
    : /Macintosh/.test(browser)
      ? 'mac'
      : 'android';

async function next(db, {key, phone}) {
  const kind = phoneKind(String(phone));
  const saved = await db
    .prepare("SELECT value FROM settings WHERE name = 'key'")
    .first();
  if (!saved || key !== saved.value) return reply({error: 'key'}, 403);
  await db
    .prepare('INSERT OR REPLACE INTO settings VALUES (?, ?)')
    .bind(
      `seen ${kind}`,
      `${new Date().toISOString()} ${String(phone).slice(0, 300)}`
    )
    .run();
  // This phone is back on this page, so whatever was running has stopped
  await db
    .prepare(
      `UPDATE runs SET token = NULL,
         state = CASE WHEN loads >= ? THEN 'failed' ELSE 'queued' END
       WHERE state = 'running' AND phone = ?`
    )
    .bind(MAX_LOADS, kind)
    .run();
  const run = await db
    .prepare(
      `SELECT id, name, url, rest FROM runs
       WHERE state = 'queued' AND (phone IS NULL OR phone = ?) ORDER BY id`
    )
    .bind(kind)
    .first();
  if (!run) return reply({});
  const token = crypto.randomUUID();
  const url = runUrl(run.url, token);
  await db
    .prepare(
      `UPDATE runs SET state = ?, token = ?, phone = ?, started = CURRENT_TIMESTAMP
       WHERE id = ?`
    )
    .bind(url ? 'running' : 'failed', token, kind, run.id)
    .run();
  return reply(url ? {name: run.name, rest: run.rest, url} : {});
}

/** The game's page has loaded; false tells it to give up. */
async function start(db, {token}) {
  const run = await db
    .prepare(
      `UPDATE runs SET loads = loads + 1
       WHERE token = ? AND state = 'running' RETURNING loads`
    )
    .bind(String(token))
    .first();
  return reply({go: Boolean(run) && run.loads <= MAX_LOADS});
}

async function finish(db, {token, result, picture}) {
  const run = await db
    .prepare(
      `UPDATE runs SET state = ?, token = NULL, result = ?, picture = ?,
         finished = CURRENT_TIMESTAMP
       WHERE token = ? AND state = 'running' RETURNING id`
    )
    .bind(
      result?.failed ? 'failed' : 'done',
      JSON.stringify(result ?? null),
      picture ? String(picture) : null,
      String(token)
    )
    .first();
  return reply({saved: Boolean(run)});
}

const ACTIONS = {'/next': next, '/start': start, '/finish': finish};

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    if (request.method === 'GET' && pathname === '/') {
      return new Response(PAGE, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        },
      });
    }
    const action = Object.hasOwn(ACTIONS, pathname) && ACTIONS[pathname];
    if (request.method !== 'POST' || !action) {
      return reply({error: 'not found'}, 404);
    }
    const body = await request.text();
    if (body.length > MAX_BODY) return reply({error: 'too big'}, 413);
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return reply({error: 'not JSON'}, 400);
    }
    return action(env.DB, data ?? {});
  },
};
