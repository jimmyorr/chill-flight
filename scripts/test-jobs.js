#!/usr/bin/env node
/**
 * scripts/test-jobs.js
 *
 * Checks people.js (every person and job is filled in and points at real
 * airports, and everyone has a talking face of their own in faces.js) and
 * the job rules (jobs-logic.js): someone offers a job when you land at their
 * airport with nothing on, turning it down leaves nothing on,
 * one-way jobs end where they send you, sightseeing jobs pass a landmark,
 * only the destination moves a job on, the person you've helped least asks
 * first, dropping a job cancels it, saved progress is checked before it's
 * used, a retrieval job goes out to a package and back, and a visit to an airport greets you once and ends when you leave.
 */
import {ChillFlightLogic} from '../chill-flight-logic.js';
import {PEOPLE} from '../people.js';
import {FACES, checkFaces, outfitOf} from '../faces.js';
import {checkFacesSvg} from './export-faces.js';
import {
  accept,
  cancel,
  cargoLabel,
  checkPeople,
  decline,
  destination,
  doneFor,
  fromCoffeeRun,
  land,
  newProgress,
  passSight,
  pickUp,
  reachesPackage,
  directionTo,
  spotAhead,
  sightAhead,
  sightRadius,
  validProgress,
  visit,
  LEAVE_MARGIN,
} from '../jobs-logic.js';

console.log('Testing people and jobs...');

let failed = false;
function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  ✓ ${name}`);
  } else {
    console.error(`  ✗ ${name}${detail ? `: ${detail}` : ''}`);
    failed = true;
  }
}

// A seeded random, so failures repeat
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const AIRPORTS = ChillFlightLogic.AIRPORTS.map((a) => a.name);
// The landmarks sightseeing jobs can send you past (landmarks.js)
const SIGHTS = [
  'Volcano',
  'Lighthouse',
  'Rock Arch',
  'Falls',
  'Canyon',
  'Pyramids',
  'Skeleton',
];
const unfilled = (dialog) => dialog?.some((line) => line.includes('{'));

const problems = checkPeople(PEOPLE, AIRPORTS, SIGHTS);
check('people.js is all filled in', !problems.length, problems.join('; '));
const faceProblems = checkFaces(PEOPLE.map((p) => p.name));
check(
  'everyone has one face of their own',
  !faceProblems.length,
  faceProblems.join('; ')
);
const badOutfits = PEOPLE.flatMap((p) =>
  p.jobs
    .filter((j) => j.outfit && !FACES[p.name]?.outfits?.[j.outfit])
    .map((j) => `${p.name}'s ${j.id}: no ${j.outfit} outfit`)
);
check(
  "every job's outfit is in faces.js",
  !badOutfits.length,
  badOutfits.join('; ')
);
check(
  'an outfit, or the usual face without one',
  outfitOf(FACES.Erin, 'tennis') === FACES.Erin.outfits.tennis &&
    outfitOf(FACES.Erin, null) === FACES.Erin &&
    outfitOf(FACES.Ray, 'tennis') === FACES.Ray
);
const svgProblems = checkFacesSvg();
check(
  'face SVGs in assets/faces/ match faces.js',
  !svgProblems.length,
  svgProblems.join('; ')
);

// Two made-up people sharing an airport, for the rules
const line = ['Hi.'];
const TEST_PEOPLE = [
  {
    name: 'Ann',
    airport: 'Meadow Field',
    intro: ['Hi, I am {name}.'],
    hello: line,
    accept: line,
    decline: line,
    jobs: [
      {
        id: 'fetch',
        kind: 'one way',
        to: ['Lagoon Field', 'Mesa Field'],
        cargo: 'Mail',
        offer: ['Fly the mail over to {to}?'],
        thanks: ['Thanks! {done} now.'],
      },
    ],
  },
  {
    name: 'Bo',
    airport: 'Meadow Field',
    intro: line,
    hello: line,
    accept: line,
    decline: line,
    jobs: [
      {
        id: 'drop',
        kind: 'one way',
        to: ['Spruce Field'],
        cargo: 'Pie',
        offer: ['Take this pie to {to}?'],
        thanks: ['They loved it.'],
        outfit: 'apron',
      },
    ],
  },
];
check(
  'the made-up people check out',
  !checkPeople(TEST_PEOPLE, AIRPORTS).length
);
check(
  'a broken person is caught',
  checkPeople(
    [
      {
        ...TEST_PEOPLE[0],
        airport: 'Nowhere',
        jobs: [{id: 'x', kind: 'teleport'}],
      },
    ],
    AIRPORTS
  ).length >= 3
);

// Someone with no jobs (Purrple Cat) just says hello whenever you land
// there, job or no job, and lowercase lines stay lowercase
{
  const cat = {
    name: 'Cat',
    airport: 'Coral Field',
    intro: ['meow...'],
    hello: [['purr...']],
    jobs: [],
  };
  const people = [...TEST_PEOPLE, cat];
  const first = land(newProgress(), 'Coral Field', () => 0, people);
  const again = land(first.progress, 'Coral Field', () => 0, people);
  const offered = land(newProgress(), 'Meadow Field', () => 0, people);
  const busy = accept(again.progress, offered.offer, () => 0, people).progress;
  const onJob = land(busy, 'Coral Field', () => 0, people);
  check(
    'someone with no jobs just says hello',
    !checkPeople([cat], AIRPORTS).length &&
      first.person?.name === 'Cat' &&
      !first.offer &&
      first.dialog?.join() === 'meow...' &&
      first.progress.met.Cat &&
      again.dialog?.join() === 'purr...' &&
      onJob.dialog?.join() === 'purr...' &&
      onJob.progress.job?.id === busy.job.id,
    JSON.stringify([first.dialog, again.dialog, onJob.dialog])
  );
  // Talk about finds (discoveries.js) comes only after a hello or thanks:
  // never with an intro or a job offer
  const talk = () => ['rumour'];
  const tFirst = land(
    newProgress(),
    'Coral Field',
    () => 0,
    people,
    null,
    null,
    talk
  );
  const tAgain = land(
    tFirst.progress,
    'Coral Field',
    () => 0,
    people,
    null,
    null,
    talk
  );
  const tOffer = land(
    newProgress(),
    'Meadow Field',
    () => 0,
    people,
    null,
    null,
    talk
  );
  check(
    'talk of finds waits for a hello, never with an intro or a job offer',
    !tFirst.dialog.includes('rumour') &&
      tAgain.dialog.at(-1) === 'rumour' &&
      !!tOffer.offer &&
      !tOffer.dialog.includes('rumour'),
    JSON.stringify([tFirst.dialog, tAgain.dialog, tOffer.dialog])
  );
}

// Bo wears an apron for the pie job: offering it and thanking you, not
// at the pickup
{
  const bo = {...newProgress(), done: {Ann: 1}};
  const offered = land(bo, 'Meadow Field', () => 0, TEST_PEOPLE);
  const taken = accept(bo, offered.offer, () => 0, TEST_PEOPLE).progress;
  const thanked = land(taken, 'Spruce Field', () => 0, TEST_PEOPLE);
  const fetchOffer = land(newProgress(), 'Meadow Field', () => 0, TEST_PEOPLE);
  check(
    "a job's outfit is worn for it",
    offered.person?.name === 'Bo' &&
      offered.outfit === 'apron' &&
      thanked.outfit === 'apron' &&
      fetchOffer.person?.name === 'Ann' &&
      fetchOffer.outfit === null,
    JSON.stringify([offered.outfit, thanked.outfit, fetchOffer.outfit])
  );
}

const badOffers = [];
const badJobs = [];
for (let seed = 1; seed <= 50; seed++) {
  const r = rng(seed);
  let p = newProgress();

  // With nothing on, only an airport with people has anything to say
  let ok = destination(p, TEST_PEOPLE) === null;
  if (land(p, 'Lagoon Field', r, TEST_PEOPLE).offer) ok = false;
  const first = land(p, 'Meadow Field', r, TEST_PEOPLE);
  if (!first.offer || unfilled(first.dialog) || first.progress !== p)
    ok = false;
  if (
    !first.dialog?.[0]?.startsWith('Hi, I am') &&
    first.person.name === 'Ann'
  ) {
    ok = false;
  }
  // Not right now: still nothing on, met, and asked again next time
  const no = decline(p, first.offer, r, TEST_PEOPLE);
  if (destination(no.progress, TEST_PEOPLE) !== null) ok = false;
  if (!no.progress.met[first.person.name]) ok = false;
  if (!land(no.progress, 'Meadow Field', r, TEST_PEOPLE).offer) ok = false;
  if (!ok) badOffers.push(seed);

  // Ten jobs: each taken, landing anywhere else changes nothing, and the
  // destination moves it on
  p = no.progress;
  for (let n = 0; n < 10 && ok; n++) {
    const {offer, person} = land(p, 'Meadow Field', r, TEST_PEOPLE);
    // The one you've helped least asks first
    const other = TEST_PEOPLE.find((q) => q.name !== person.name);
    if (doneFor(p, person.name) > doneFor(p, other.name)) ok = false;
    const yes = accept(p, offer, r, TEST_PEOPLE);
    p = yes.progress;
    if (destination(p, TEST_PEOPLE) !== offer.to) ok = false;
    const target = destination(p, TEST_PEOPLE);
    for (const a of AIRPORTS.filter((a) => a !== target)) {
      if (land(p, a, r, TEST_PEOPLE).progress !== p) ok = false;
    }
    const result = land(p, target, r, TEST_PEOPLE);
    if (unfilled(result.dialog) || result.offer || !result.toast) ok = false;
    p = result.progress;
    if (p.job !== null || unfilled(yes.dialog)) ok = false;
  }
  const total = doneFor(p, 'Ann') + doneFor(p, 'Bo');
  if (!ok || total !== 10 || Math.abs(doneFor(p, 'Ann') - 5) > 1) {
    badJobs.push(seed);
  }
}
check(
  'someone offers a job, and not right now leaves nothing on',
  !badOffers.length,
  `seeds ${badOffers}`
);
check(
  'ten jobs, shared fairly, moved on only at the destination',
  !badJobs.length,
  `seeds ${badJobs}`
);

// Meadow Field's jobs play through too (Ray offers the jobs)
{
  const r = rng(7);
  let p = newProgress();
  let done = 0;
  for (let n = 0; n < 6; n++) {
    const {offer} = land(p, 'Meadow Field', r);
    p = accept(p, offer, r).progress;
    for (let leg = 0; leg < 2 && p.job; leg++) {
      if (sightAhead(p)) p = passSight(p, sightAhead(p)).progress;
      else p = land(p, destination(p), r).progress;
    }
    if (!p.job) done++;
  }
  check(
    "Meadow Field's jobs play through",
    done === 6 && doneFor(p, 'Ray') === 6
  );
}

// Sightseeing: out past a sight (no landing), then home
{
  const tour = {
    name: 'Guide',
    airport: 'Meadow Field',
    intro: line,
    hello: line,
    accept: line,
    decline: line,
    jobs: [
      {
        id: 'look',
        kind: 'sightseeing',
        to: ['Falls', 'Skeleton'],
        cargo: 'Camera',
        offer: ['See {to}?'],
        thanks: ['Seen {to}.'],
      },
    ],
  };
  const people = [tour];
  const r = rng(11);
  check(
    'a sightseeing job checks out, but not with an unknown sight',
    !checkPeople(people, AIRPORTS, SIGHTS).length &&
      checkPeople(people, AIRPORTS, ['Falls']).length === 1
  );
  const offered = land(newProgress(), 'Meadow Field', r, people, ['Falls']);
  check(
    'it only sends you to sights this world has',
    offered.offer?.to === 'Falls'
  );
  check(
    "with none of its sights here, it isn't offered",
    !land(newProgress(), 'Meadow Field', r, people, ['Volcano']).offer
  );
  const p = accept(newProgress(), offered.offer, r, people).progress;
  check(
    'it heads for the sight with the cargo aboard',
    destination(p, people) === 'Falls' &&
      sightAhead(p, people) === 'Falls' &&
      cargoLabel(p, people) === 'Camera'
  );
  check(
    'landing back home before seeing it does nothing',
    land(p, 'Meadow Field', r, people).progress === p
  );
  check(
    'passing another sight does nothing',
    !passSight(p, 'Skeleton', people)
  );
  const seen = passSight(p, 'Falls', people);
  check(
    'passing it turns you for home, with a toast',
    seen?.progress.job.step === 'back' &&
      destination(seen.progress, people) === 'Meadow Field' &&
      !sightAhead(seen.progress, people) &&
      cargoLabel(seen.progress, people) === 'Camera' &&
      seen.toast?.title === 'Falls'
  );
  check(
    'passing it again does nothing',
    !passSight(seen.progress, 'Falls', people)
  );
  const home = land(seen.progress, 'Meadow Field', r, people);
  check(
    'landing home finishes it with thanks',
    !home.progress.job &&
      doneFor(home.progress, 'Guide') === 1 &&
      home.dialog?.[0] === 'Seen Falls.'
  );
  check(
    "a saved trip to a sight this world doesn't have is dropped",
    validProgress(p, people, ['Falls'])?.job &&
      validProgress(p, people, ['Volcano'])?.job === null
  );
  check(
    'every sight has a pass zone of at least 500 m',
    SIGHTS.every((s) => sightRadius(s) >= 500)
  );
}

// Retrieval: out to a package lying off the runways, picked up, then home
{
  const finder = {
    name: 'Finder',
    airport: 'Meadow Field',
    intro: line,
    hello: line,
    accept: line,
    decline: line,
    jobs: [
      {
        id: 'fetch',
        kind: 'retrieval',
        where: 'water',
        cargo: 'Parcel',
        offer: ['It fell {to} of here.'],
        thanks: ['Got it.'],
      },
    ],
  };
  const people = [finder];
  const r = rng(13);
  const wheres = [];
  // A package 3 km north-east of an airport at (0, 0)
  const findSpot = (field, where) => {
    wheres.push([field, where]);
    return {x: 2121, z: -2121, from: {x: 0, z: 0}};
  };
  check(
    'a retrieval job checks out, but not with a `to` or no cargo',
    !checkPeople(people, AIRPORTS).length &&
      checkPeople(
        [{...finder, jobs: [{...finder.jobs[0], to: ['Mesa Field']}]}],
        AIRPORTS
      ).length === 1 &&
      checkPeople(
        [{...finder, jobs: [{...finder.jobs[0], cargo: undefined}]}],
        AIRPORTS
      ).length === 1
  );
  check(
    "without a way to find a spot, it isn't offered",
    !land(newProgress(), 'Meadow Field', r, people).offer
  );
  check(
    "with nowhere for a package, it isn't offered",
    !land(newProgress(), 'Meadow Field', r, people, null, () => null).offer
  );
  const offered = land(
    newProgress(),
    'Meadow Field',
    r,
    people,
    null,
    findSpot
  );
  check(
    'it asks for a spot on its kind of ground, and says which way it lies',
    wheres[0]?.[0] === 'Meadow Field' &&
      wheres[0]?.[1] === 'water' &&
      offered.offer?.to === 'northeast' &&
      offered.offer?.spot?.x === 2121 &&
      offered.dialog?.includes('It fell northeast of here.')
  );
  check(
    'directions go clockwise from north (-z)',
    directionTo(0, -1) === 'north' &&
      directionTo(1, 0) === 'east' &&
      directionTo(0, 1) === 'south' &&
      directionTo(-1, -1) === 'northwest'
  );
  const p = accept(newProgress(), offered.offer, r, people).progress;
  check(
    'it heads for the flare with the hold empty',
    destination(p, people) === 'Flare' &&
      spotAhead(p)?.z === -2121 &&
      cargoLabel(p, people) === null
  );
  check(
    'landing back home before picking it up does nothing',
    land(p, 'Meadow Field', r, people).progress === p
  );
  check(
    'a low pass over it reaches it, a high or wide one does not',
    reachesPackage(spotAhead(p), 2121, -2100, 20, false) &&
      !reachesPackage(spotAhead(p), 2121, -2100, 80, false) &&
      !reachesPackage(spotAhead(p), 2121, -2050, 10, false)
  );
  check(
    'stopping beside it reaches it',
    reachesPackage(spotAhead(p), 2121, -2050, 2, true) &&
      !reachesPackage(spotAhead(p), 2121, -1900, 2, true)
  );
  const picked = pickUp(p, people);
  check(
    'picking it up turns you for home, with it aboard',
    picked?.progress.job.step === 'back' &&
      destination(picked.progress, people) === 'Meadow Field' &&
      !spotAhead(picked.progress) &&
      cargoLabel(picked.progress, people) === 'Parcel' &&
      picked.toast?.title === 'Parcel'
  );
  check('picking it up again does nothing', !pickUp(picked.progress, people));
  const home = land(picked.progress, 'Meadow Field', r, people);
  check(
    'landing home finishes it with thanks',
    !home.progress.job &&
      doneFor(home.progress, 'Finder') === 1 &&
      home.dialog?.[0] === 'Got it.'
  );
  check(
    'a saved retrieval comes back, and one with a broken spot is dropped',
    validProgress(p, people)?.job?.spot?.x === 2121 &&
      validProgress({...p, job: {...p.job, spot: {x: 'a'}}}, people)?.job ===
        null
  );
}

const r = rng(3);
const {offer} = land(newProgress(), 'Meadow Field', r, TEST_PEOPLE);
const onJob = accept(newProgress(), offer, r, TEST_PEOPLE).progress;
check(
  'the first job taken explains dropping it',
  accept(newProgress(), offer, r, TEST_PEOPLE).dialog.some((l) =>
    l.includes('waypoint')
  ) &&
    !accept(onJob, offer, r, TEST_PEOPLE).dialog.some((l) =>
      l.includes('waypoint')
    )
);
check(
  'cancelling drops the job',
  destination(cancel(onJob), TEST_PEOPLE) === null
);
check(
  'a saved job comes back',
  validProgress(onJob, TEST_PEOPLE)?.job !== null
);
check(
  'a saved job targeting legacy Pinewood Field migrates to Spruce Field',
  validProgress(
    {
      ...newProgress(),
      job: {person: 'Bo', id: 'drop', to: 'Pinewood Field', step: 'out'},
    },
    TEST_PEOPLE
  )?.job?.to === 'Spruce Field'
);
check(
  "a saved job that's gone from people.js is dropped",
  validProgress({...onJob, job: {...onJob.job, id: 'gone'}}, TEST_PEOPLE)
    ?.job === null
);
check('a broken save is ignored', validProgress({done: 5}) === null);
check('nothing saved is ignored', validProgress(null) === null);
check(
  "the coffee run's deliveries count for Ray",
  doneFor(fromCoffeeRun({delivered: 4, met: true}), 'Ray') === 4
);

// A visit: stop, taxi about and stop again, then drive or fly off
const field = ChillFlightLogic.AIRPORTS[0];
check(
  'stopping on a field starts a visit',
  visit(null, Infinity, field).arrived === field
);
check(
  'stopping again on the same visit says nothing',
  !visit(field, 0, field).arrived && visit(field, 0, field).visiting === field
);
check(
  'rolling just off the field is still the visit',
  !visit(field, LEAVE_MARGIN - 1, null).left
);
check(
  'going well past the field ends the visit',
  visit(field, LEAVE_MARGIN + 1, null).left === field &&
    visit(field, LEAVE_MARGIN + 1, null).visiting === null
);
check(
  'moving without stopping starts no visit',
  !visit(null, Infinity, null).arrived
);
check(
  'the middle of the field is on it, a few km off is away',
  ChillFlightLogic.airportDistance(field, field.x, field.z) === 0 &&
    ChillFlightLogic.airportDistance(field, field.x + 3000, field.z) >
      LEAVE_MARGIN
);

if (failed) {
  console.error('People and jobs tests failed.');
  process.exit(1);
}
console.log('People and jobs tests passed.');
