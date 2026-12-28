import type { Voice } from '../engine';

/** A voice as the engine makes it: a mix of its published voices (each a list of numbers; half of one and half of
 *  another is a third person), a change of size (`shift` above 1: a smaller person, higher) and a pace. */
export type VoiceDef = Voice & { mix: readonly (readonly [string, number])[]; shift: number; pace: number };

/* Chosen from 74 tries by measurement, not by ear: each spoke three sentences (50 words), a speech checker wrote them
   down (the ones kept lost at most two words more than none), and `place` is where each came out: its pitch, then the two
   directions in which the voices' colour differs most. The names are made up. The first is the narrator unless the
   writer chooses another. */
export const VOICE_DEFS: readonly VoiceDef[] = [
  { id: 'arthur', name: 'Arthur', sex: 'man', age: 'adult', narrator: true, mix: [['M2', 1]], shift: 1, pace: 1, place: [-1.4, -0.17, 0.21] }, // 88 Hz
  { id: 'clara', name: 'Clara', sex: 'woman', age: 'adult', narrator: true, mix: [['F1', 1]], shift: 1, pace: 1, place: [1.19, -0.89, -0.01] }, // 181 Hz
  { id: 'harriet', name: 'Harriet', sex: 'woman', age: 'adult', narrator: true, mix: [['F3', 1]], shift: 1, pace: 1, place: [0.86, -1.09, -0.46] }, // 165 Hz
  { id: 'edmund', name: 'Edmund', sex: 'man', age: 'adult', narrator: true, mix: [['M1', 1]], shift: 1, pace: 1, place: [0.0, -0.35, -0.05] }, // 130 Hz
  { id: 'walter', name: 'Walter', sex: 'man', age: 'adult', narrator: true, mix: [['M4', 1]], shift: 1, pace: 1, place: [-0.44, -0.26, -1.1] }, // 115 Hz
  { id: 'conrad', name: 'Conrad', sex: 'man', age: 'adult', narrator: false, mix: [['M3', 1]], shift: 1, pace: 1, place: [-1.09, 0.3, -0.8] }, // 96 Hz
  { id: 'magnus', name: 'Magnus', sex: 'man', age: 'adult', narrator: false, mix: [['M5', 1]], shift: 1, pace: 1, place: [-1.4, -1.09, 0.69] }, // 88 Hz
  { id: 'felix', name: 'Felix', sex: 'man', age: 'adult', narrator: false, mix: [['M4', 0.5], ['M5', 0.5]], shift: 1, pace: 1, place: [-0.8, -0.61, -0.3] }, // 104 Hz
  { id: 'toby', name: 'Toby', sex: 'man', age: 'young', narrator: false, mix: [['M1', 1]], shift: 1.12, pace: 1, place: [0.39, 0.34, 0.29] }, // 145 Hz
  { id: 'ambrose', name: 'Ambrose', sex: 'man', age: 'old', narrator: false, mix: [['M5', 1]], shift: 0.92, pace: 0.9, place: [-1.84, -1.05, 0.9] }, // 78 Hz
  { id: 'silas', name: 'Silas', sex: 'man', age: 'old', narrator: false, mix: [['M1', 0.5], ['M4', 0.5]], shift: 0.9, pace: 0.88, place: [-0.63, -0.52, -0.5] }, // 109 Hz
  { id: 'louisa', name: 'Louisa', sex: 'woman', age: 'adult', narrator: false, mix: [['F2', 1]], shift: 1, pace: 1, place: [1.37, 1.27, -0.4] }, // 190 Hz
  { id: 'beatrice', name: 'Beatrice', sex: 'woman', age: 'adult', narrator: false, mix: [['F4', 1]], shift: 1, pace: 1, place: [1.37, 1.08, -0.89] }, // 190 Hz
  { id: 'nell', name: 'Nell', sex: 'woman', age: 'adult', narrator: false, mix: [['F5', 1]], shift: 1, pace: 1, place: [0.86, -1.44, 0.93] }, // 165 Hz
  { id: 'marian', name: 'Marian', sex: 'woman', age: 'adult', narrator: false, mix: [['F2', 0.5], ['F3', 0.5]], shift: 1, pace: 1, place: [1.31, -0.02, -0.76] }, // 187 Hz
  { id: 'odette', name: 'Odette', sex: 'woman', age: 'adult', narrator: false, mix: [['F2', 0.5], ['F5', 0.5]], shift: 1, pace: 1, place: [0.9, -0.25, -0.2] }, // 167 Hz
  { id: 'ivy', name: 'Ivy', sex: 'woman', age: 'young', narrator: false, mix: [['F4', 1]], shift: 1.12, pace: 1, place: [1.76, 1.63, -0.16] }, // 212 Hz
  { id: 'winifred', name: 'Winifred', sex: 'woman', age: 'old', narrator: false, mix: [['F5', 1]], shift: 0.88, pace: 0.86, place: [0.34, -1.74, 0.63] }, // 143 Hz
  { id: 'agnes', name: 'Agnes', sex: 'woman', age: 'old', narrator: false, mix: [['F1', 0.5], ['F5', 0.5]], shift: 0.9, pace: 0.88, place: [0.59, -1.65, 0.25] }, // 153 Hz
  { id: 'poppy', name: 'Poppy', sex: 'girl', age: 'child', narrator: false, mix: [['F2', 1]], shift: 1.3, pace: 1, place: [2.37, 2.38, 0.85] }, // 251 Hz
  { id: 'daisy', name: 'Daisy', sex: 'girl', age: 'child', narrator: false, mix: [['F4', 1]], shift: 1.3, pace: 1, place: [2.37, 1.97, 0.99] }, // 251 Hz
  { id: 'robin', name: 'Robin', sex: 'boy', age: 'child', narrator: false, mix: [['F3', 1]], shift: 1.3, pace: 1, place: [1.83, 0.15, 0.61] }, // 216 Hz
  { id: 'alfie', name: 'Alfie', sex: 'boy', age: 'child', narrator: false, mix: [['F5', 1]], shift: 1.3, pace: 1, place: [1.76, -1.07, 1.31] }, // 212 Hz
];
