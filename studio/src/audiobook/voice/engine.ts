/* The voice engine, behind one interface: words, a voice and a seed in; mono sound and its sample rate out. Everything
   that knows which engine it is lives in the folder beside this file (./first/); the rest of the audiobook maker imports
   this file only, so another engine can take its place (studio/test/audiobook-voice.test.ts holds the rule). */
import { firstEngine } from './first/index';

export type VoiceSex = 'woman' | 'man' | 'girl' | 'boy';
export type VoiceAge = 'child' | 'young' | 'adult' | 'old';
export type Voice = {
  id: string;
  /** A made-up first name the writer sees in the cast's menu: not a person's. */
  name: string;
  sex: VoiceSex;
  age: VoiceAge;
  /** Where it stands among the others, measured (docs/ENGINEERING.md): pitch, then colour. Far apart: easy to tell. */
  place: readonly number[];
  /** Fit to read a whole book. */
  narrator: boolean;
};

export type SpeakJob = { text: string; voice: string; seed: number; /** the finer, slower sound */ fine?: boolean };
/** `thin`: after every try there is still less voice in it than its words need, so some may be missing: the writer is asked to listen. */
export type Sound = { pcm: Float32Array; rate: number; thin?: boolean };

/** One worker with the engine in it. It speaks one job at a time. */
export interface Speaker {
  speak(job: SpeakJob): Promise<Sound>;
  close(): void;
}

export type EngineFile = { url: string; size: number; sha256: string };
/** Whose the voices are, and where their licence (with its use restrictions) and the notice are served. */
export type EngineNotice = { credit: string; licenceUrl: string; noticeUrl: string; /** what the voices may not be used for, in the licence's own words */ rules: readonly string[] };

export interface VoiceEngine {
  /** Names this engine, its files and how finely it works, in the key of every recorded line: a new engine, new files or
   *  the other sound record again, so one book never holds both. */
  version(fine: boolean): string;
  /** How much longer the finer sound takes to make (measured, docs/ENGINEERING.md): until this device was timed on it. */
  readonly fineCost: number;
  readonly languages: readonly string[];
  readonly voices: readonly Voice[];
  readonly files: readonly EngineFile[];
  /** Where the files are kept on the device (a Cache API bucket). */
  readonly cacheName: string;
  /** What one worker needs, in bytes of memory (measured): how many can run side by side. */
  readonly memoryPerSpeaker: number;
  readonly notice: EngineNotice;
  /** How long its voices take to say one letter, pauses between lines apart (measured): the book's length before a line is recorded. */
  readonly secondsPerLetter: number;
  /** Longest piece of text for one job, in characters. */
  readonly maxChars: number;
  /** Start one worker. Its files must be on the device already (../files.ts). */
  start(): Promise<Speaker>;
}

export const voiceEngine: VoiceEngine = firstEngine;
