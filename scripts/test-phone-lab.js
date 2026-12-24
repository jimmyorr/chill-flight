#!/usr/bin/env node
/**
 * scripts/test-phone-lab.js
 *
 * The phone lab's server (lab/src/index.js) on a database in memory: runs go
 * out one at a time, results come back once, and a crashing page is given up.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import lab, {runUrl} from '../lab/src/index.js';
import {summarizeFlight} from '../perf-test-logic.js';

const db = new DatabaseSync(':memory:');
db.exec(
  fs.readFileSync(new URL('../lab/schema.sql', import.meta.url), 'utf-8')
);
db.exec("INSERT INTO settings VALUES ('key', 'secret')");

// The part of Cloudflare's D1 interface the lab uses
const DB = {
  prepare(sql) {
    const statement = db.prepare(sql);
    let values = [];
    return {
      bind(...given) {
        values = given;
        return this;
      },
      first: async () => statement.get(...values) ?? null,
      run: async () => statement.run(...values),
    };
  },
};

async function post(path, data) {
  const request = new Request(`https://lab.test${path}`, {
    method: 'POST',
    body: typeof data === 'string' ? data : JSON.stringify(data),
  });
  const reply = await lab.fetch(request, {DB});
  return {status: reply.status, ...(await reply.json())};
}
const next = () => post('/next', {key: 'secret', phone: 'iPhone'});
const tokenOf = (run) => new URL(run.url).searchParams.get('lab');
const row = (id) => db.prepare('SELECT * FROM runs WHERE id = ?').get(id);
const queue = (name, url) =>
  db.prepare('INSERT INTO runs (name, url) VALUES (?, ?)').run(name, url);

// Only the link's key gets runs, and only our builds are opened
assert.equal((await post('/next', {key: 'wrong'})).status, 403);
assert.equal((await post('/next', 'null')).status, 403);
assert.equal((await post('/next', '{')).status, 400);
assert.equal((await post('/toString', {})).status, 404);
assert.equal((await next()).url, undefined, 'nothing queued');
for (const url of [
  'https://example.com/',
  'http://lab.chill-flight.pages.dev/',
  'https://chill-flight.pages.dev.example.com/',
]) {
  assert.equal(runUrl(url, 'x'), null, url);
}

// A run goes out and comes back, once
const game = 'https://lab.chill-flight.pages.dev/?perf=fly';
queue('first', game);
queue('second', game);
let run = await next();
assert.equal(run.name, 'first');
const token = tokenOf(run);
assert.equal((await post('/start', {token})).go, true);
assert.equal((await post('/start', {token: 'made up'})).go, false);
assert.equal((await post('/finish', {token, result: {fps: 60}})).saved, true);
assert.equal((await post('/finish', {token, result: {fps: 1}})).saved, false);
assert.equal(row(1).state, 'done');
assert.equal(JSON.parse(row(1).result).fps, 60);

// A page that comes back without a result gets three loads
for (let i = 0; i < 3; i++) {
  run = await next();
  assert.equal(run.name, 'second');
  assert.equal((await post('/start', {token: tokenOf(run)})).go, true);
}
assert.equal((await next()).url, undefined);
assert.equal(row(2).state, 'failed');

// Reloading by itself (a crash) is stopped too
queue('third', game);
run = await next();
for (let i = 0; i < 3; i++) await post('/start', {token: tokenOf(run)});
assert.equal((await post('/start', {token: tokenOf(run)})).go, false);
console.log('ok - runs go out one at a time and come back once');

// Two phones work side by side, each on its own runs
const ask = (phone) => post('/next', {key: 'secret', phone});
const queueFor = (phone, name) =>
  db
    .prepare('INSERT INTO runs (phone, name, url) VALUES (?, ?, ?)')
    .run(phone, name, game);
db.exec("UPDATE runs SET state = 'done'");
queueFor('android', 'for android');
queueFor('iphone', 'for iphone');
const iphoneRun = await ask('iPhone');
assert.equal(iphoneRun.name, 'for iphone');
assert.equal((await ask('Linux; Android 10')).name, 'for android');
assert.equal((await post('/start', {token: tokenOf(iphoneRun)})).go, true);
assert.equal((await ask('Linux; Android 10')).name, 'for android');
assert.equal(
  (await post('/finish', {token: tokenOf(iphoneRun), result: {}})).saved,
  true
);
assert.equal((await ask('iPhone')).url, undefined, 'leaves the other its run');
queueFor('mac', 'for mac');
assert.equal((await ask('iPhone')).url, undefined, "leaves the Mac's run");
assert.equal((await ask('Macintosh; Intel Mac OS X')).name, 'for mac');
console.log('ok - two phones work side by side');

const steady = summarizeFlight(new Array(1300).fill(1000 / 60));
assert.equal(steady.fps, 60);
assert.equal(steady.every10s.length, 2);
assert.equal(steady.slow, 0);
const hitch = summarizeFlight([...new Array(99).fill(16), 90]);
assert.deepEqual([hitch.slow, hitch.longest, hitch.median], [1, 90, 16]);
assert.equal(summarizeFlight([]).fps, 0);
console.log('ok - flights are summed up');
