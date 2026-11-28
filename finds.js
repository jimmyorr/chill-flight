// --- FINDS ---
// The hidden things out in the world that you discover by flying (or
// driving) close to them: a beached seaplane, a hermit's cabin, a ring of
// standing stones. Each day's world places its own (finds-logic.js picks
// the spots from the seed), discoveries.js draws them and notices when you
// find one, and the Logbook (logbook-screen.js) keeps today's finds and
// every kind you've ever found. People at the airports pass on rumours
// about finds near them (a direction, no waypoint) and react when you come
// back having found one.
//
// Each kind of find:
//   id        A short name, unique (saved with the logbook).
//   name      What it's called, on the toast, the map and the Logbook.
//   emoji     Its mark on the toast, the map and the Logbook.
//   where     Where it can lie (WHERE in finds-logic.js):
//             'shore'   dry land at the water's edge, just above the sea
//             'water'   in shallow water, close to land
//             'meadow'  flat, low ground
//             'hills'   fairly level ground up in the hills
//             'peaks'   fairly level ground high in the mountains
//   count     How many of them each day's world hides (fewer if it can't
//             find enough good spots).
//   range     How close (world units, in a straight line) counts as
//             finding it. Optional: RANGE in finds-logic.js without it.
//   clear     How far round it trees and other props are kept off.
//   model     How it looks: a builder in find-models.js.
//   notes     A line about it, one picked for each find, for the Logbook.
//   rumours   What someone at an airport says about one near them (a list
//             of lines, or a list of choices like people.js). {dir} is the
//             way it lies from their airport ("north", "southeast").
//   reactions What they say when you come back having found it.
//
// Someone in people.js can have their own lines for a kind instead:
// `rumours: {'hermit-cabin': [...]}` and `reactions: {...}` on the person.
// Every line also needs a translation in each table in locales/.

export const FIND_KINDS = [
  {
    id: 'seaplane-wreck',
    name: 'Beached seaplane',
    emoji: '🛩️',
    where: 'shore',
    count: 2,
    clear: 30,
    model: 'seaplaneWreck',
    notes: [
      'Its floats are full of sand, and someone has planted flowers in the cockpit.',
      "The logbook on the seat says 'Back by Tuesday.' No year.",
    ],
    rumours: [
      [
        "A fisherman told me there's an old seaplane washed up on a beach {dir} of here.",
      ],
      [
        'Someone saw a plane sitting on a beach {dir} of here. Not parked. Just sitting there.',
      ],
    ],
    reactions: [
      ['You found the seaplane? I hope whoever flew it got home okay.'],
      ["A whole seaplane on the beach! I'd love to know how it got there."],
    ],
  },
  {
    id: 'hermit-cabin',
    name: "Hermit's cabin",
    emoji: '🛖',
    where: 'hills',
    count: 2,
    clear: 30,
    model: 'hermitCabin',
    notes: [
      'Smoke from the chimney, a woodpile, and a goat that watches you go by.',
      "A sign on the door says 'Gone fishing. Goat in charge.'",
    ],
    rumours: [
      [
        'Folks have seen chimney smoke up in the hills {dir} of here. Nobody knows who lives there.',
      ],
      [
        "There's supposed to be a cabin hidden in the hills {dir} of here. Someone even saw a goat.",
      ],
    ],
    reactions: [
      ['A cabin with a goat! I knew it. Did the goat look friendly?'],
      ['So someone really does live out there. I hope they like visitors.'],
    ],
  },
  {
    id: 'standing-stones',
    name: 'Standing stones',
    emoji: '🪨',
    where: 'meadow',
    count: 2,
    clear: 32,
    model: 'standingStones',
    notes: [
      'Nine old stones in a ring. Nobody knows who put them there.',
      'The grass inside the ring is greener than the grass outside it.',
    ],
    rumours: [
      [
        'A hiker swears she found a ring of tall stones out in the fields {dir} of here.',
      ],
      [
        "There's an old story about a stone circle {dir} of here. I've never seen it myself.",
      ],
    ],
    reactions: [
      ['The stone circle is real? I always thought that was just a story!'],
      [
        "A ring of stones out in the fields. I'd love to see that from the air.",
      ],
    ],
  },
  {
    id: 'shipwreck',
    name: 'Shipwreck',
    emoji: '⚓',
    where: 'water',
    count: 2,
    clear: 0,
    model: 'shipwreck',
    notes: [
      'She ran aground long ago. Fish live in her hull now.',
      'The name on her bow has worn away, all but an S.',
    ],
    rumours: [
      [
        "Boaters say there's an old wreck in the water {dir} of here. Her mast still sticks up.",
      ],
      [
        "There's a shipwreck somewhere {dir} of here. Nobody remembers her name.",
      ],
    ],
    reactions: [
      ['You saw the wreck! Is the mast still standing?'],
      ['A real shipwreck. I bet there are stories in that old hull.'],
    ],
  },
  {
    id: 'fire-lookout',
    name: 'Old fire lookout',
    emoji: '🔭',
    where: 'hills',
    count: 2,
    clear: 20,
    model: 'fireLookout',
    notes: [
      'An empty tower on tall legs. The view from up there must be something.',
      'The windows are gone, but the old map on the wall still shows the trails.',
    ],
    rumours: [
      [
        "There's an old fire lookout tower on a hill {dir} of here. Nobody's kept watch from it in years.",
      ],
      ['Rangers used to keep watch from a tower in the hills {dir} of here.'],
    ],
    reactions: [
      ["The old lookout's still standing? Good. Someone should fix it up."],
      ['I bet you can see the whole valley from that tower.'],
    ],
  },
  {
    id: 'hot-spring',
    name: 'Hot spring',
    emoji: '♨️',
    where: 'peaks',
    count: 2,
    clear: 24,
    model: 'hotSpring',
    notes: [
      'Warm, steaming water high up in the cold. Perfect after a long flight.',
      'Someone left a towel folded on the rocks.',
    ],
    rumours: [
      [
        'A climber told me about a steaming pool high up in the mountains {dir} of here.',
      ],
      [
        "They say there's a hot spring up in the mountains {dir} of here. Warm water in the snow!",
      ],
    ],
    reactions: [
      ["A hot spring! Next time, take me with you. I'll bring towels."],
      ['Warm water up in the cold. That sounds like the best kind of secret.'],
    ],
  },
];
