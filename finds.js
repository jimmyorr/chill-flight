// --- FINDS ---
// The hidden things out in the world that you find by taking their photo:
// a beached seaplane, a hermit's cabin, a ring of standing stones. Each
// day's world hides one each of DAILY of these kinds, picked by its seed
// (finds-logic.js picks the kinds and the spots), discoveries.js draws them and notices when you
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

// How a rumour starts: one of these goes in front of its first line, never
// the same one twice in a row. `partner` lines name the teller's partner
// in people.js ({partner}), picked PARTNER_SHARE of the time when they have
// one; the rest are anyone's. A person's own `segues` in people.js replace
// `plain` for them. Don't say "told me" here: many rumours already do.
export const RUMOUR_SEGUES = {
  plain: [
    'Did you hear?',
    'Oh, by the way.',
    'Before you go, listen to this.',
    'Guess what I heard.',
    'Want to hear something strange?',
    "Here's one for you.",
    'Oh! I almost forgot.',
    'You like exploring, right?',
  ],
  partner: [
    "{partner} heard something you'll like.",
    '{partner} asked me to pass this on.',
    '{partner} keeps talking about this one.',
    "This one's from {partner}.",
    '{partner} called me about this earlier.',
  ],
  PARTNER_SHARE: 0.4,
};

export const FIND_KINDS = [
  {
    id: 'seaplane-wreck',
    name: 'Beached seaplane',
    emoji: '🛩️',
    where: 'shore',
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
  {
    id: 'whale-bones',
    name: 'Whale bones',
    emoji: '🐋',
    where: 'shore',
    clear: 34,
    model: 'whaleBones',
    notes: [
      'A whole whale, bleached white by the sun. Its ribs make a gate you could walk through.',
      'Gulls sit along its spine like it belongs to them.',
    ],
    rumours: [
      [
        'Somebody found a whale skeleton on a beach {dir} of here. The whole thing, ribs and all.',
      ],
      [
        'There are giant white bones on the shore {dir} of here. A whale, they say.',
      ],
    ],
    reactions: [
      ['A whole whale skeleton! I hope it was old and happy.'],
      ['Ribs taller than a person? I need to see that.'],
    ],
  },
  {
    id: 'pirate-chest',
    name: 'Pirate chest',
    emoji: '🏴‍☠️',
    where: 'shore',
    noSnow: true,
    clear: 24,
    model: 'pirateChest',
    notes: [
      'Someone dug it up and left the gold. Maybe they only wanted the map.',
      'An X of driftwood, a spade, and a chest with its lid wide open.',
    ],
    rumours: [
      [
        "Kids swear there's buried treasure on a beach {dir} of here. Someone already started digging.",
      ],
      ['An old sailor told me X marks a spot on the shore {dir} of here.'],
    ],
    reactions: [
      ['Treasure! Real treasure! Did you leave some for the rest of us?'],
      ['So the old sailor was right after all.'],
    ],
  },
  {
    id: 'houseboat',
    name: 'Houseboat',
    emoji: '🏠',
    where: 'water',
    noSnow: true,
    clear: 0,
    model: 'houseboat',
    notes: [
      'Smoke from the chimney and tomatoes on the deck. Someone lives the slow life here.',
      'A rowboat is tied alongside, so whoever lives here is probably home.',
    ],
    rumours: [
      [
        "There's a little houseboat moored in the water {dir} of here. Nobody knows who lives on it.",
      ],
      ['I keep seeing chimney smoke out on the water {dir} of here.'],
    ],
    reactions: [
      ['A house that floats! Did they wave at you?'],
      ['Living on the water. That sounds like a quiet life.'],
    ],
  },
  {
    id: 'sunken-spire',
    name: 'Sunken bell tower',
    emoji: '🔔',
    where: 'water',
    noSnow: true,
    clear: 0,
    model: 'sunkenSpire',
    notes: [
      'A whole village is down there under the water. Only the bell tower still shows.',
      "They say the bell still rings when there's a storm.",
    ],
    rumours: [
      [
        "There's a bell tower sticking out of the water {dir} of here. The village is underneath.",
      ],
      [
        'Fishermen say they hear a bell out on the water {dir} of here. On calm days you can see the spire.',
      ],
    ],
    reactions: [
      ['So the drowned village is real. Did you hear the bell?'],
      ['A whole town under the water. That gives me shivers.'],
    ],
  },
  {
    id: 'crop-circle',
    name: 'Crop circle',
    emoji: '🌾',
    where: 'meadow',
    noSnow: true,
    noDesert: true,
    flat: [40, 2.5],
    clear: 66,
    model: 'cropCircle',
    notes: [
      'Rings and circles pressed into the wheat. You can only really see it from up high.',
      "Not one broken stalk. Whoever made it was very careful. Or wasn't from here.",
    ],
    rumours: [
      [
        'A farmer {dir} of here woke up to strange circles in his wheat. He wants someone to look from the air.',
      ],
      [
        "They say there's a pattern in a wheat field {dir} of here. You can only see it from the sky.",
      ],
    ],
    reactions: [
      ['Circles in the wheat! So who made them? Do I want to know?'],
      ['Good thing you could see it from up there. The farmer will be glad.'],
    ],
  },
  {
    id: 'tethered-balloon',
    name: 'Hot air balloon',
    emoji: '🎈',
    where: 'meadow',
    clear: 24,
    model: 'tetheredBalloon',
    notes: [
      'Tied to a peg in the grass, nobody in the basket. Waiting for someone.',
      'It just hangs there, red and yellow, as if it forgot how to fly away.',
    ],
    rumours: [
      [
        "Somebody's hot air balloon is tied up in a field {dir} of here. It's been there for days.",
      ],
      ['I saw a red balloon over the fields {dir} of here. It never moves.'],
    ],
    reactions: [
      ['An empty balloon? I hope its pilot just went for a walk.'],
      ["A balloon tied to the ground. Maybe it's waiting for a passenger."],
    ],
  },
  {
    id: 'old-bus',
    name: 'Old bus',
    emoji: '🚌',
    where: 'meadow',
    noSnow: true,
    noDesert: true,
    clear: 26,
    model: 'oldBus',
    notes: [
      "Its last stop was this field, a long time ago. A tree's growing by the door.",
      'The sign over the windshield just says SPECIAL.',
    ],
    rumours: [
      [
        "There's an old bus sitting in a field {dir} of here. No road anywhere near it.",
      ],
      [
        'A yellow bus parked in the middle of nowhere, {dir} of here. Nobody knows how it got there.',
      ],
    ],
    reactions: [
      ['A bus with no road! Somebody took a very wrong turn.'],
      ['I wonder where that bus was going. Not there, I bet.'],
    ],
  },
  {
    id: 'radio-dish',
    name: 'Radio telescope',
    emoji: '📡',
    where: 'hills',
    clear: 34,
    model: 'radioDish',
    notes: [
      'A giant white dish pointed quietly at the sky. Nobody is in the little shed below.',
      'Listening for something far away, out where the radio stays clear.',
    ],
    rumours: [
      [
        'Somebody built a giant white dish up in the hills {dir} of here. Listening to the stars, they say.',
      ],
      [
        "There's an old radio telescope on a ridge {dir} of here, pointed straight at the sky.",
      ],
    ],
    reactions: [
      ['A radio telescope! Did it pick up anything from up there?'],
      [
        'Listening to the stars from a quiet hill. Not a bad way to spend the night.',
      ],
    ],
  },
  {
    id: 'old-mine',
    name: 'Old mine',
    emoji: '⛏️',
    where: 'hills',
    clear: 30,
    model: 'oldMine',
    notes: [
      'Rails lead out of the dark, and the cart is still half full of rocks.',
      "Somebody hung a lantern by the entrance. It's still lit.",
    ],
    rumours: [
      [
        'Miners used to dig in the hills {dir} of here. The tunnel should still be there.',
      ],
      [
        "There's an old mine entrance in the hills {dir} of here, with a cart still on the rails.",
      ],
    ],
    reactions: [
      ["The old mine! Don't go inside, promise me."],
      ["A lantern still lit? Then somebody's still digging."],
    ],
  },
  {
    id: 'mountain-shrine',
    name: 'Summit pavilion',
    emoji: '🚩',
    where: 'peaks',
    clear: 28,
    model: 'mountainShrine',
    notes: [
      'Colorful flags snap in the wind. Someone carried every stone up here.',
      'A little bell hangs under the roof. Ring it for a safe flight.',
    ],
    rumours: [
      [
        'Climbers leave flags at a little pavilion high in the mountains {dir} of here.',
      ],
      [
        "There's a summit pavilion somewhere up in the peaks {dir} of here. You can see its flags from far off.",
      ],
    ],
    reactions: [
      ['You found the pavilion! Did you ring the bell for me?'],
      ['All those colorful flags up in the snow. That must be beautiful.'],
    ],
  },
];
