/**
 * Phase 4 — Writer-requested scaffolds (zero AI, zero generated prose, never raised unprompted).
 *
 * Scaffolds are blank forms, checklists, and concrete sensory cue cards the writer fills in
 * when they ask for them. Nothing enters the manuscript until the writer places it there.
 */

import { countWords } from './text.ts';
import {
  type CovenantCharacter,
  type MetaHouseEditor,
  type SectionInput,
} from './store.ts';
import { buildParsedSections } from './continuity.ts';

export interface SceneBlueprintForm {
  sectionId?: string;
  sectionTitle?: string;
  fields: {
    goal: string;
    conflict: string;
    outcome: string;
    reaction: string;
    dilemma: string;
    decision: string;
  };
  canonChecklist: {
    characters: Array<{ id: string; name: string; notes: string }>;
    activeInjuries: Array<{ whoName: string; part: string; fromSec: string }>;
    activeObjects: Array<{ name: string; whoName: string; fromSec: string }>;
    activeSecrets: Array<{ name: string; knowers: string[] }>;
    activeSetups: Array<{ name: string; plantedSec: string }>;
  };
}

/**
 * Builds a blank Scene Blueprint form (Goal/Conflict/Outcome + Reaction/Dilemma/Decision)
 * pre-attached to the writer's own Covenant notes, injuries, props, secrets, and setups.
 */
export function buildSceneBlueprint(input: {
  sectionId?: string;
  sectionTitle?: string;
  characters: CovenantCharacter[];
  meta?: MetaHouseEditor;
}): SceneBlueprintForm {
  const meta = input.meta;
  return {
    sectionId: input.sectionId,
    sectionTitle: input.sectionTitle,
    fields: {
      goal: '',
      conflict: '',
      outcome: '',
      reaction: '',
      dilemma: '',
      decision: '',
    },
    canonChecklist: {
      characters: (input.characters ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        notes: c.notes ?? c.description ?? '',
      })),
      activeInjuries: (meta?.injuries ?? [])
        .filter((i) => !i.until)
        .map((i) => ({ whoName: i.name, part: i.part, fromSec: i.from.sec })),
      activeObjects: (meta?.objects ?? [])
        .filter((o) => !o.until)
        .map((o) => ({ name: o.name, whoName: o.whoName, fromSec: o.from.sec })),
      activeSecrets: (meta?.secrets ?? []).map((s) => ({
        name: s.name,
        knowers: (s.knowers ?? []).map((k) => k.name),
      })),
      activeSetups: (meta?.setups ?? [])
        .filter((s) => !s.resolvedAt)
        .map((s) => ({ name: s.name, plantedSec: s.plantedAt.sec })),
    },
  };
}

export type SettingKey =
  | 'harbour'
  | 'city-street'
  | 'interior-study'
  | 'train-station'
  | 'forest'
  | 'coast'
  | 'mountain'
  | 'tavern';

export interface SurroundingsQuery {
  setting: SettingKey;
  era?: 'historical' | 'mid-century' | 'contemporary';
  season?: 'spring' | 'summer' | 'autumn' | 'winter';
  timeOfDay?: 'dawn' | 'day' | 'dusk' | 'night';
  weather?: 'clear' | 'rain' | 'fog' | 'snow' | 'wind';
}

export interface SurroundingsPaletteCard {
  query: SurroundingsQuery;
  cues: {
    sight: string[];
    sound: string[];
    smell: string[];
    touch: string[];
    objects: string[];
  };
  note: string;
}

const SETTING_CUES: Record<SettingKey, { sight: string[]; sound: string[]; smell: string[]; touch: string[]; objects: string[] }> = {
  harbour: {
    sight: ['tarred pilings', 'oil sheen on black water', 'stacked salt barrels', 'rigging against low cloud'],
    sound: ['creaking hawsers', 'gulls wheeling', 'hull knocking against fenders', 'distant foghorn'],
    smell: ['brine', 'wet hemp rope', 'diesel or coal smoke', 'kelp at low tide'],
    touch: ['slick timber planking', 'salt crust on railings', 'damp spray'],
    objects: ['bollard', 'customs ledger', 'brass lantern', 'gangplank', 'mooring cleat'],
  },
  'city-street': {
    sight: ['wet cobbles or asphalt', 'lit shop windows', 'chimney plumes', 'long kerb shadows'],
    sound: ['iron shutters', 'distant tram or traffic', 'heels on stone', 'voices behind curtains'],
    smell: ['wet stone', 'coal or exhaust', 'baking bread', 'damp wool'],
    touch: ['gritty parapet', 'cold iron railings', 'drafts down side alleys'],
    objects: ['streetlamp', 'pillar box', 'awning', 'coal grate', 'billboard'],
  },
  'interior-study': {
    sight: ['dust motes in a slant of light', 'ink stains on blotter', 'uneven spines on shelves', 'curled paper corners'],
    sound: ['mantel clock ticking', 'settling floorboards', 'pen nib on paper', 'rain on glass'],
    smell: ['old paper', 'beeswax polish', 'cold ash in the grate', 'cedar pencil shavings'],
    touch: ['worn leather armrest', 'cool brass lamp pull', 'dry parchment'],
    objects: ['blotting pad', 'letter opener', 'desk drawer key', 'wax seal', 'magnifying glass'],
  },
  'train-station': {
    sight: ['departure board slats', 'steam drifting under iron arches', 'luggage barrows', 'ticket punch confetti'],
    sound: ['hiss of brakes', 'whistle blast', 'echoing footsteps on concourse', 'coupling clank'],
    smell: ['hot iron', 'coal soot or ozone', 'damp newspapers', 'stale coffee'],
    touch: ['vibrating platform edge', 'cold bench slats', 'stiff card ticket'],
    objects: ['brass whistle', 'platform clock', 'luggage tag', 'timetable', 'signal lamp'],
  },
  forest: {
    sight: ['broken canopy light', 'moss on north bark', 'exposed roots', 'fallen needles'],
    sound: ['dry twigs underfoot', 'wind high in the crowns', 'jay alarm call', 'distant water'],
    smell: ['wet humus', 'crushed pine resin', 'decaying leaf litter', 'cold mushrooms'],
    touch: ['rough bark', 'damp fern fronds', 'springy moss'],
    objects: ['blazed trunk', 'fallen branch', 'stone boundary marker', 'game trail'],
  },
  coast: {
    sight: ['white foam line', 'chalk or basalt headland', 'tide wrack', 'horizon haze'],
    sound: ['shingle dragging back on the undertow', 'wind flattening grass', 'surf booming in caves'],
    smell: ['iodine', 'wet shingle', 'wild thyme on the cliff'],
    touch: ['windburn', 'fine sand in cuffs', 'cold sea mist'],
    objects: ['driftwood', 'tide table', 'cairn', 'beached skiff'],
  },
  mountain: {
    sight: ['scree slopes', 'thin blue shadow in gullies', 'cloud catching a ridge', 'lichen on granite'],
    sound: ['loose stone clattering', 'thin wind through grass', 'hawk cry', 'silence between gusts'],
    smell: ['cold stone', 'crushed heather', 'snow melt'],
    touch: ['thin dry air', 'sharp granite edge', 'numb fingertips'],
    objects: ['cairn', 'switchback track', 'shepherd hut', 'rope coil'],
  },
  tavern: {
    sight: ['low beams', 'rings on scrubbed tables', 'smoke hanging near lamps', 'pewter or glass catching firelight'],
    sound: ['clink of glasses', 'low murmur at corner tables', 'hearth spitting', 'door latch lifting'],
    smell: ['malt and spilled ale', 'woodsmoke', 'wet coats drying', 'mutton or stew'],
    touch: ['sticky tabletop', 'hearth heat on one side and draft on the other', 'heavy mug handle'],
    objects: ['chalk slate', 'tallow stub', 'pewter tankard', 'hearth poker'],
  },
};

const WEATHER_CUES: Record<NonNullable<SurroundingsQuery['weather']>, string[]> = {
  clear: ['crisp shadow edges', 'distant details sharp', 'wide sky'],
  rain: ['streaked panes', 'overflowing gutters', 'darkened wool shoulders', 'puddle ripples'],
  fog: ['muffled footsteps', 'halos round lamps', 'shapes appearing two paces away'],
  snow: ['squeak underfoot', 'hushed street noise', 'breath hanging white', 'heavy eaves'],
  wind: ['slammed shutters', 'bent reeds', 'eyes watering', 'coats snapping at the knees'],
};

const TIME_CUES: Record<NonNullable<SurroundingsQuery['timeOfDay']>, string[]> = {
  dawn: ['pale eastern band', 'cold dew', 'first milk or delivery carts', 'long grey shadows'],
  day: ['flat overhead light', 'full street noise', 'sharp contrast under eaves'],
  dusk: ['amber windows lighting one by one', 'cooling air', 'hard-to-read faces'],
  night: ['narrow pools of lamplight', 'amplified distant sounds', 'black window reflections'],
};

const SEASON_CUES: Record<NonNullable<SurroundingsQuery['season']>, string[]> = {
  spring: ['muddy verges', 'buds on wet twigs', 'changeable gusts'],
  summer: ['warm brick after sundown', 'dust on dry leaves', 'insects near lamps'],
  autumn: ['wet leaves plastered to stone', 'woodsmoke at dusk', 'early dark'],
  winter: ['rime on iron', 'frozen ruts', 'short pale afternoon'],
};

/**
 * Returns concrete sensory cues (NOT canned prose) for a writer-requested setting/time/weather.
 */
export function lookupSurroundingsPalette(query: SurroundingsQuery): SurroundingsPaletteCard {
  const base = SETTING_CUES[query.setting] ?? SETTING_CUES.harbour;
  const extraSight: string[] = [];
  const extraTouch: string[] = [];

  if (query.weather && WEATHER_CUES[query.weather]) {
    extraSight.push(...WEATHER_CUES[query.weather].slice(0, 2));
    extraTouch.push(...WEATHER_CUES[query.weather].slice(2));
  }
  if (query.timeOfDay && TIME_CUES[query.timeOfDay]) {
    extraSight.push(...TIME_CUES[query.timeOfDay]);
  }
  if (query.season && SEASON_CUES[query.season]) {
    extraTouch.push(...SEASON_CUES[query.season]);
  }

  return {
    query,
    cues: {
      sight: [...base.sight, ...extraSight],
      sound: [...base.sound],
      smell: [...base.smell],
      touch: [...base.touch, ...extraTouch],
      objects: [...base.objects],
    },
    note: 'Concrete cues only — no generated prose. Pick only what earns its place in the scene.',
  };
}

export interface CadenceBank {
  totalSentences: number;
  medianSentenceWords: number;
  shortShare: number; // <= 8 words
  mediumShare: number; // 9..20 words
  longShare: number; // >= 21 words
  beatPrompts: Array<{ beat: string; prompt: string }>;
}

/**
 * Builds a cadence bank from the writer's own manuscript sentence lengths alongside
 * blank craft beat prompts (never generates sentences).
 */
export function buildBeatCuesAndCadence(sections: SectionInput[]): CadenceBank {
  const parsed = buildParsedSections(sections);
  const lengths: number[] = [];
  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      const w = countWords(sent.clean);
      if (w > 0) lengths.push(w);
    }
  }
  lengths.sort((a, b) => a - b);

  const total = lengths.length;
  const median =
    total === 0
      ? 0
      : total % 2 === 1
        ? lengths[(total - 1) / 2]
        : Math.round(((lengths[total / 2 - 1] + lengths[total / 2]) / 2) * 10) / 10;

  const shortCount = lengths.filter((n) => n <= 8).length;
  const mediumCount = lengths.filter((n) => n >= 9 && n <= 20).length;
  const longCount = lengths.filter((n) => n >= 21).length;

  return {
    totalSentences: total,
    medianSentenceWords: median,
    shortShare: total > 0 ? Math.round((shortCount / total) * 1000) / 1000 : 0,
    mediumShare: total > 0 ? Math.round((mediumCount / total) * 1000) / 1000 : 0,
    longShare: total > 0 ? Math.round((longCount / total) * 1000) / 1000 : 0,
    beatPrompts: [
      { beat: 'Opening anchor', prompt: 'Where is the viewpoint character standing, and what concrete detail proves the time and place?' },
      { beat: 'Pressure', prompt: 'What does the character want in this scene, and what immediately resists them?' },
      { beat: 'Turn', prompt: 'What single fact, gesture, or line changes the balance of the scene?' },
      { beat: 'Cost', prompt: 'What has changed in body, knowledge, or position by the final paragraph?' },
    ],
  };
}

export interface ChapterChecklistItem {
  id: string;
  label: string;
  question: string;
  checked: boolean;
}

/**
 * Blank Chapter Checklist — questions for the writer to answer, never findings asserted by the engine.
 */
export function buildChapterChecklist(): ChapterChecklistItem[] {
  return [
    {
      id: 'open-loop',
      label: 'Open loop',
      question: 'Does the chapter open with a concrete question or pressure carried from the scene before?',
      checked: false,
    },
    {
      id: 'turn',
      label: 'Turn',
      question: 'Is there a clear point where the situation shifts rather than remaining flat?',
      checked: false,
    },
    {
      id: 'sensory-shift',
      label: 'Sensory shift',
      question: 'Does the physical atmosphere (light, sound, temperature, or place) move with the scene?',
      checked: false,
    },
    {
      id: 'handoff',
      label: 'Handoff state',
      question: 'Do wounds, carried objects, secrets, and time of day match the chapter before and after?',
      checked: false,
    },
    {
      id: 'exit-hook',
      label: 'Exit hook',
      question: 'Does the last beat leave a clear consequence or unanswered step for the next chapter?',
      checked: false,
    },
  ];
}
