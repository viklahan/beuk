import { describe, expect, it } from 'vitest';
import { read, type Flag, type Input } from '../src/houseEditor/rules';

/* Dedicated tests for the 7 Part 1 follow-up patterns (at least 3 raised/offered and 3 silent per pattern).
   All sentences are freshly invented for this test. */

const STOP = new Set(
  'the a an and of to in on at for with from by as is was were he she it they his her that this not had out over into about'.split(' '),
);

const PEOPLE = [
  { id: 'c1', name: 'Nora Vale', names: ['Nora Vale', 'Nora'] },
  { id: 'c2', name: 'Bram Holt', names: ['Bram Holt', 'Bram'] },
  { id: 'c3', name: 'Sera Lin', names: ['Sera Lin', 'Sera'] },
];

const find = (chapters: string[], more: Partial<Input> = {}): Flag[] =>
  read({
    sections: chapters.map((content, i) => ({ id: 's' + (i + 1), label: 'Chapter ' + (i + 1), content })),
    lang: 'en',
    people: PEOPLE,
    names: PEOPLE.flatMap((p) => p.names),
    secrets: [],
    stop: STOP,
    ...more,
  }).flags;

const cutOf = (sentence: string): string | null => find([sentence]).find((f) => f.cut)?.cut?.replacement ?? null;

const GONE: Partial<Input> = { gone: [{ id: 'g1', who: 'c2', name: 'Bram Holt', from: { sec: 's1' }, until: null }] };
const HURT_HAND: Partial<Input> = { injuries: [{ id: 'i1', who: 'c1', name: 'Nora Vale', part: 'hand', from: { sec: 's1' }, until: null }] };
const HURT_FOOT: Partial<Input> = { injuries: [{ id: 'i2', who: 'c1', name: 'Nora Vale', part: 'foot', from: { sec: 's1' }, until: null }] };
const LOCKET: Partial<Input> = {
  objects: [{ id: 'o1', name: 'the silver locket', words: ['locket'], who: 'c2', whoName: 'Bram Holt', from: { sec: 's1' }, until: null }],
};
const CH1 = 'Nora brewed tea.';
const MET_CH1 = 'Sera unlocked the boathouse. Bram helped her pull the skiff inside.';
const BRK = '\n\n***\n\n';

describe('1. filter cut inverted safety rule', () => {
  it.each([
    ['Nora saw that the cellar was cold and damp.', 'The cellar was cold and damp.'],
    ['Bram noticed that the desk held a ledger and a key.', 'The desk held a ledger and a key.'],
    ['Sera realised that the hinge, which rusted fast, had snapped.', 'The hinge, which rusted fast, had snapped.'],
    ['He saw that the lantern burned low.', 'The lantern burned low.'],
  ])('offers cut when safe: %s', (before, after) => {
    expect(cutOf(before)).toBe(after);
  });

  it.each([
    // Unknown verb after "and" (cannot rely on a fixed verb list)
    'Nora saw that the gate stood wide and bolted for the lane.',
    'Bram noticed that the bell tolled and scowled at the clerk.',
    // "then" without "and"
    'Sera saw that the lock gave way, then stepped inside.',
    'Nora noticed that the lamp flickered then ducked behind the wall.',
    // Bare comma in a list of actions
    'Bram realised that the cord frayed, grabbed the rail, braced himself.',
    // "-ing" phrase after comma, before, after, or while
    'Nora saw that the boat listed, clutching the rail.',
    'Bram noticed that the clerk paused before leaving the counter.',
    'Sera realised that the latch slipped after closing the shutter.',
    'He saw that the dog barked while crossing the bridge.',
    // Standalone/pronominal "that"
    'Nora saw that from the upper stair.',
    'Bram noticed that as the ferry pulled away.',
    'Sera realised that when the clock struck nine.',
    'He saw that and cursed under his breath.',
    'She noticed that but kept walking.',
    'Nora saw that the moment he spoke.',
    // Second clause after "and" with new subject and verb
    'Nora saw that he opened the gate and a hound barked loudly.',
    // Point 10: first verb only after joining word ("and", "when", "&") or demonstrative "that"
    'Nora saw that man and smiled.',
    'Bram noticed that box when he entered the hall.',
    'Sera saw that coat & walked away.',
    'He saw that it was late & sat down.',
    'She realised that lamp before dusk fell.',
    // Point 7: bare common noun directly after "that" (pointing at a thing)
    'He saw that coat he had lost.',
    'Nora noticed that man who stood by the gate.',
    'Bram saw that door was shut.',
    'She realised that glass was cracked.',
  ])('offers nothing when unsafe: %s', (sentence) => {
    expect(cutOf(sentence)).toBeNull();
  });
});

describe('2. looking-back openers silence gone and injury', () => {
  it.each([
    ['gone', [CH1, 'Bram unlatched the cellar door.'], GONE],
    ['gone', [CH1, 'Bram pushed the skiff into the tide.'], GONE],
    ['injury', [CH1, 'Nora hauled the anchor line with both hands.'], HURT_HAND],
    ['injury', [CH1, 'Nora sprinted across the stone quay.'], HURT_FOOT],
  ] as const)('raises in story present (%s): %j', (kind, chs, more) => {
    expect(find([...chs], more).some((f) => f.kind === kind)).toBe(true);
  });

  it.each([
    ['gone', [CH1, 'Ten years ago, Bram built the stone wall along the creek.'], GONE],
    ['gone', [CH1, 'As a boy, Bram climbed every cedar on the ridge.'], GONE],
    ['gone', [CH1, 'Before the fire, Bram kept the ledger in the tin box.'], GONE],
    ['gone', [CH1, 'In the faded photograph, Bram leaned against the boathouse rail.'], GONE],
    ['gone', [CH1, 'On tape, Bram read the harbour tallies aloud.'], GONE],
    ['gone', [CH1, 'In 1987, Bram painted the hull dark green.'], GONE],
    ['gone', [CH1, 'When he was alive, Bram painted the harbour skiffs.'], GONE],
    ['gone', [CH1, 'While he lived, Bram kept the ledger in the loft.'], GONE],
    ['gone', [CH1, 'While Bram was alive, he built cedar skiffs.'], GONE],
    ['gone', [CH1, 'Once, Bram carried salt up from the cove.'], GONE],
    ['injury', [CH1, 'In her childhood, Nora ran along the seawall every summer.'], HURT_FOOT],
    ['injury', [CH1, 'Before her accident, Nora lifted iron kettles with both hands.'], HURT_HAND],
    ['injury', [CH1, 'In the autumn of 2012, Nora climbed the lighthouse stair.'], HURT_FOOT],
    ['injury', [CH1, 'In the old film, Nora jumped over the creek bed.'], HURT_FOOT],
  ] as const)('stays silent on looking-back opener (%s): %j', (kind, chs, more) => {
    expect(find([...chs], more).some((f) => f.kind === kind)).toBe(false);
  });
});

describe('3. short no-comma time/place openers and bare and-clauses', () => {
  it.each([
    ['gone', [CH1, 'At dusk Bram unlatched the boathouse door.'], GONE],
    ['gone', [CH1, 'An hour later, Bram unlatched the boathouse door.'], GONE],
    ['gone', [CH1, 'Two hours later Bram stepped onto the pier.'], GONE],
    ['gone', [CH1, 'The gate swung shut and Bram stepped onto the pier.'], GONE],
    ['injury', [CH1, 'In the yard Nora ran toward the barn.'], HURT_FOOT],
    ['injury', [CH1, 'The bell rang and Nora lifted the crate with both hands.'], HURT_HAND],
    ['object', [CH1, 'Downstairs Bram pocketed the locket.'], LOCKET],
    ['object', [CH1, 'The lantern flickered and Bram drew the locket from his coat.'], LOCKET],
  ] as const)('raises after plain opener or bare and-clause (%s): %j', (kind, chs, more) => {
    expect(find([...chs], more).some((f) => f.kind === kind)).toBe(true);
  });

  it.each([
    ['gone', [CH1, 'She kept the brass compass that Bram gave her.'], GONE],
    ['gone', [CH1, 'The bench which Bram carved stood beside the elm.'], GONE],
    ['gone', [CH1, 'It had been cold since Bram left the coast.'], GONE],
    ['injury', [CH1, 'The race that Nora ran stayed in local memory.'], HURT_FOOT],
    ['injury', [CH1, 'Sera recalled when Nora climbed the cliffs.'], HURT_FOOT],
    ['object', [CH1, 'The case that Bram carried sat empty in the attic.'], LOCKET],
    ['object', [CH1, 'Nothing remained of the locket which Bram wore in youth.'], LOCKET],
  ] as const)('stays silent after that, which, when, since (%s): %j', (kind, chs, more) => {
    expect(find([...chs], more).some((f) => f.kind === kind)).toBe(false);
  });
});

describe('4. object direct-object boundaries, depictions, and other owners', () => {
  it.each([
    [CH1, 'Bram held the locket up to the window.'],
    [CH1, 'Bram carried the heavy silver locket down the stairs.'],
    [CH1, 'Bram gripped the clasp of the locket.'],
    [CH1, 'Bram wore the locket beneath his collar.'],
  ])('raises when object is what the person holds: %s', (c1, c2) => {
    expect(find([c1, c2], LOCKET).some((f) => f.kind === 'object')).toBe(true);
  });

  it.each([
    [CH1, 'Bram held his breath as the locket slid off the table.'],
    [CH1, 'Bram raised his voice so the locket stayed hidden in the drawer.'],
    [CH1, 'Bram carried the tray past the locket on the mantel.'],
    [CH1, 'Bram drew the curtain near the locket.'],
    [CH1, 'Bram held the lantern and the locket gleamed on the bench.'],
    [CH1, 'Bram carried a drawing of the locket in his folio.'],
    [CH1, 'Bram held a photograph of the locket.'],
    [CH1, "Bram carried Sera's locket back to the house."],
    [CH1, "Bram held his sister's locket for a moment."],
  ])('stays silent outside direct object, on depictions, or on another owner: %s', (c1, c2) => {
    expect(find([c1, c2], LOCKET).some((f) => f.kind === 'object')).toBe(false);
  });
});

describe('5. injury verbs with two meanings and active use of both hands', () => {
  it.each([
    [[CH1, 'Nora ran down the gravel lane.'], HURT_FOOT],
    [[CH1, 'Nora jumped over the low stone wall.'], HURT_FOOT],
    [[CH1, 'Nora jumped onto the wooden pier.'], HURT_FOOT],
    [[CH1, 'Nora jumped out of the skiff into the shallows.'], HURT_FOOT],
    [[CH1, 'Nora jumped cleanly off the stone ledge.'], HURT_FOOT],
    [[CH1, 'Nora jumped lightly onto the dry dock.'], HURT_FOOT],
    [[CH1, 'Nora braced the heavy shutter with both hands.'], HURT_HAND],
    [[CH1, 'Nora swung the two-handed mallet at the wedge.'], HURT_HAND],
  ] as const)('raises when on feet or actively using both hands: %j', (chs, more) => {
    expect(find([...chs], more).some((f) => f.kind === 'injury')).toBe(true);
  });

  it.each([
    [[CH1, 'Nora ran the harbour ferry office for six winters.'], HURT_FOOT],
    [[CH1, 'Nora ran her finger along the carved cornice.'], HURT_FOOT],
    [[CH1, 'Nora ran out of lamp oil before dusk.'], HURT_FOOT],
    [[CH1, 'Nora ran into Bram at the fish market.'], HURT_FOOT],
    [[CH1, 'Nora ran into an old friend by the harbour.'], HURT_FOOT],
    [[CH1, 'Nora ran into trouble at the customs gate.'], HURT_FOOT],
    [[CH1, 'Nora climbed into bed and blew out the lamp.'], HURT_FOOT],
    [[CH1, 'Nora climbed between the sheets and closed her eyes.'], HURT_FOOT],
    [[CH1, 'Nora jumped into bed before the chill set in.'], HURT_FOOT],
    [[CH1, 'Nora kicked herself for leaving the tally sheet behind.'], HURT_FOOT],
    [[CH1, 'Nora jumped at the sharp knock on the pane.'], HURT_FOOT],
    [[CH1, 'Nora jumped in surprise when the kettle whistled.'], HURT_FOOT],
    [[CH1, 'Nora stared at the station clock, both hands pointing straight up.'], HURT_HAND],
    [[CH1, 'Nora sat quietly with both hands resting in her lap.'], HURT_HAND],
    [[CH1, 'Nora stood by the table, both hands bound with twine.'], HURT_HAND],
    [[CH1, 'Nora looked at the old two-handed sword above the hearth.'], HURT_HAND],
  ] as const)('stays silent on non-foot senses or passive mention of hands: %j', (chs, more) => {
    expect(find([...chs], more).some((f) => f.kind === 'injury')).toBe(false);
  });
});

describe('6. meeting twice ignores possessives and mood/state modifiers', () => {
  it.each([
    [MET_CH1, 'Sera had never met Bram.'],
    [MET_CH1, 'Bram introduced himself to Sera at the quay.'],
    [MET_CH1, 'Sera and Bram shook hands for the first time.'],
  ])('raises on genuine meeting after sharing a scene: %s', (c1, c2) => {
    expect(find([c1, c2]).some((f) => f.kind === 'met')).toBe(true);
  });

  it.each([
    [MET_CH1, "Sera had never met Bram's brother before."],
    [MET_CH1, "Sera introduced herself to Bram's aunt in the parlour."],
    [MET_CH1, 'Sera had never met Bram in such a black temper.'],
    [MET_CH1, 'Sera had never met Bram so quiet before.'],
    [MET_CH1, 'Sera had never met Bram looking so pale.'],
    [MET_CH1, 'Sera had never met Bram like this.'],
  ])('stays silent on possessive relative or mood/state modifier: %s', (c1, c2) => {
    expect(find([c1, c2]).some((f) => f.kind === 'met')).toBe(false);
  });
});

describe('7. smaller fixes: opening, clock, leftover', () => {
  it.each([
    [['Fog drifted across the wharf.', 'The sky turned iron-grey.', 'It was a cold morning.'].join(BRK)],
    [['Rain beat against the roof.', 'Sunlight poured through the slats.', 'It was dark and windy.'].join(BRK)],
    [['Snow fell over the orchards.', 'Frost clung to the iron rail.', 'It was a grey evening.'].join(BRK)],
  ])('opening raises on weather/sky/light: %s', (ch) => {
    expect(find([ch]).some((f) => f.kind === 'opening')).toBe(true);
  });

  it.each([
    [['It was morning.', 'It was afternoon.', 'It was midnight.'].join(BRK)],
    [['It was evening in the square.', 'It was a quiet night.', 'It was noon at the dock.'].join(BRK)],
    [['It was late afternoon.', 'It was nearly morning.', 'It was a warm supper.'].join(BRK)],
  ])('opening stays silent on bare time of day: %s', (ch) => {
    expect(find([ch]).some((f) => f.kind === 'opening')).toBe(false);
  });

  it.each([
    ['Night fell over the ridge. Nora bolted the shutter.\n\nAt high noon Bram walked into the lane.'],
    ['Dusk had fallen across the quay. They waited in silence.\n\nBy noon the ferry tied up.'],
    ['It was past midnight in the hall. Nobody spoke.\n\nThe sun stood high over the courtyard.'],
  ])('clock raises on night-to-noon with no sign of a new day: %s', (ch) => {
    expect(find([ch]).some((f) => f.kind === 'clock')).toBe(true);
  });

  it.each([
    ['Night fell over the ridge.\n\nNora got up and laced her boots. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nAfter breakfast they packed the cart. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nAt first light the fog thinned. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nBirdsong filled the orchard. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nAt cock-crow the ferry bell rang. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nAfter two cock-crows the lane stirred. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nNora got dressed before the bell rang. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nNora rose, washed, and dressed. At noon Bram walked in.'],
    ['Night fell over the ridge.\n\nNora rose to wash and dress. At noon Bram walked in.'],
  ])('clock stays silent after getting up, breakfast, first light, or birdsong: %s', (ch) => {
    expect(find([ch]).some((f) => f.kind === 'clock')).toBe(false);
  });

  it.each([
    ['Nora Vale, 34 — harbour pilot, wears a wool cap.', {}],
    ['Bram Holt, 42 — dockhand, misses two fingers.', {}],
    ['Sera, 19 — apothecary apprentice.', {}],
    // Point 11: Covenant character takes priority over city list and prose clause after dash
    ['Florence, 29 — arrived late and closed the gate.', { people: [{ id: 'cf', name: 'Florence', names: ['Florence'] }], names: ['Florence'] }],
    ['Nora, 34 — the docks were shut when she left.', {}],
  ])('leftover raises on genuine cast-sheet lines: %s', (ch, more) => {
    expect(find([ch], more).some((f) => f.kind === 'leftover')).toBe(true);
  });

  it.each([
    ['London, 14 — fog on the river.', {}],
    ['Port Vesper, 9 — no ships in.', {}],
    ['Oakhaven, 12 — the frost broke.', {}],
    ['Kestrel Bay, 5 — rain since dawn.', {}],
    ['Alder, 8 — no word from the courier.', { places: ['Alder'] }],
  ])('leftover stays silent on place+number datelines: %s', (ch, more) => {
    expect(find([ch], more).some((f) => f.kind === 'leftover')).toBe(false);
  });
});
