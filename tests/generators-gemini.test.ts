import assert from 'node:assert/strict';
import test from 'node:test';
import { GEMINI_TEXT_MODEL } from '../src/config.js';
import {
  GeminiGenerationError,
  generateWithGemini,
  testGeminiKey,
  type GeminiClientFactory,
  type GeminiTextClient,
} from '../src/generators/gemini.js';
import { CHAPTER_NAMES, EPIGRAPHS, FRAMES, IMAGE_PROMPTS, NAMES, PROMPTS } from '../src/generators/prompts.js';
import type { ChapterNameItem, EpigraphItem, FrameItem, ImagePromptItem, NameItem, PromptItem } from '../src/generators/types.js';

type GenerateCall = Parameters<GeminiTextClient['generateContent']>[0];

test('Gemini provider uses structured output schema, confirmed model id, and named prompt constants', async () => {
  const calls: GenerateCall[] = [];
  const factory: GeminiClientFactory = () => ({
    generateContent: async (params) => {
      calls.push(params);
      return {
        text: JSON.stringify({
          items: [
            {
              display: 'Maren Lindqvist',
              transliteration: null,
              gender: 'f',
              meaning: 'sea star by the linden branch',
            },
            {
              display: 'Torsten Almqvist',
              transliteration: null,
              gender: 'm',
              meaning: 'thunder stone by the elm twig',
            },
          ],
        }),
      };
    },
  });

  assert.ok(NAMES.includes('{count}'));
  assert.ok(CHAPTER_NAMES.includes('{chapterStyle}'));
  assert.ok(EPIGRAPHS.includes('{languageName}'));
  assert.ok(FRAMES.includes('{frameKind}'));
  assert.ok(PROMPTS.includes('{promptKind}'));
  assert.ok(IMAGE_PROMPTS.includes('{imageUse}') && IMAGE_PROMPTS.includes('{imageMedium}'));

  const items = (await generateWithGemini({
    apiKey: 'AIza-test-key-never-logged',
    model: GEMINI_TEXT_MODEL,
    request: { kind: 'names', count: 2, language: 'sv', nameKind: 'person', gender: 'any', seed: 'nord-1' },
    clientFactory: factory,
  })) as NameItem[];

  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.model, GEMINI_TEXT_MODEL);
  assert.equal(calls[0]!.config?.responseMimeType, 'application/json');
  assert.ok(calls[0]!.config?.responseSchema);
  assert.equal(items.length, 2);
  assert.match(items[0]!.id, /^person-[0-9a-f]{10}$/);
  assert.equal(items[0]!.display, 'Maren Lindqvist');
  assert.equal(items[0]!.seedRef, 'gemini:nord-1:0');
});

test('Gemini provider retries ONCE with validation error appended on invalid/real-figure output', async () => {
  const prompts: string[] = [];
  let attempt = 0;
  const factory: GeminiClientFactory = () => ({
    generateContent: async (params) => {
      attempt += 1;
      prompts.push(params.contents);
      if (attempt === 1) {
        return {
          text: JSON.stringify({
            items: [
              {
                text: 'All storms spend themselves before the harbour wall.',
                attributedTo: 'William Shakespeare',
              },
            ],
          }),
        };
      }
      return {
        text: JSON.stringify({
          items: [
            {
              text: 'All storms spend themselves before the harbour wall.',
              attributedTo: 'Henrik Solberg',
            },
          ],
        }),
      };
    },
  });

  const items = (await generateWithGemini({
    apiKey: 'AIza-test-key-never-logged',
    model: GEMINI_TEXT_MODEL,
    request: { kind: 'epigraphs', count: 1, language: 'en', seed: 'storm-1' },
    clientFactory: factory,
  })) as EpigraphItem[];

  assert.equal(attempt, 2);
  assert.ok(prompts[1]!.includes('Previous output failed validation:'));
  assert.ok(prompts[1]!.includes('real public figure'));
  assert.equal(items.length, 1);
  assert.equal(items[0]!.attributedTo, 'Henrik Solberg');
  assert.match(items[0]!.id, /^epigraph-[0-9a-f]{10}$/);
});

test('Gemini provider errors on second validation failure and NEVER falls back to deterministic', async () => {
  let attempt = 0;
  const factory: GeminiClientFactory = () => ({
    generateContent: async () => {
      attempt += 1;
      return {
        text: JSON.stringify({
          items: [
            {
              fields: [{ label: 'From', value: '<script>alert(1)</script>' }],
            },
          ],
        }),
      };
    },
  });

  await assert.rejects(
    async () => {
      await generateWithGemini({
        apiKey: 'AIza-test-key-never-logged',
        model: GEMINI_TEXT_MODEL,
        request: { kind: 'frames', count: 1, language: 'en', frameKind: 'telegram', seed: 'bad-html' },
        clientFactory: factory,
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof GeminiGenerationError);
      assert.equal(err.code, 'validation_failed');
      return true;
    },
  );
  assert.equal(attempt, 2, 'must retry exactly once and then error');
});

test('Gemini provider enforces blocklist and valid frames schema', async () => {
  let attempt = 0;
  const factory: GeminiClientFactory = () => ({
    generateContent: async () => {
      attempt += 1;
      if (attempt === 1) {
        return {
          text: JSON.stringify({
            items: [{ fields: [{ label: 'Sender', value: 'Forbidden Name' }] }],
          }),
        };
      }
      return {
        text: JSON.stringify({
          items: [
            {
              fields: [
                { label: 'Office', value: 'Harbour Dispatch' },
                { label: 'Date', value: '1924-04-12' },
                { label: 'Message', value: 'Berth three cleared before dusk.' },
              ],
            },
          ],
        }),
      };
    },
  });

  const frames = (await generateWithGemini({
    apiKey: 'AIza-test-key-never-logged',
    model: GEMINI_TEXT_MODEL,
    request: { kind: 'frames', count: 1, language: 'en', frameKind: 'telegram', seed: 'ok-1' },
    clientFactory: factory,
    blocklist: { blocked: ['Forbidden Name'], realPublicFigures: [] },
  })) as FrameItem[];

  assert.equal(attempt, 2);
  assert.equal(frames.length, 1);
  assert.equal(frames[0]!.kind, 'telegram');
  assert.match(frames[0]!.id, /^telegram-[0-9a-f]{10}$/);
});

test('testGeminiKey reports ok or provider errorClass only, never exposing body or key', async () => {
  const okFactory: GeminiClientFactory = () => ({
    generateContent: async () => ({ text: 'ok' }),
  });
  assert.deepEqual(await testGeminiKey('AIza-secret-123456', GEMINI_TEXT_MODEL, okFactory), { ok: true });

  const failFactory: GeminiClientFactory = () => ({
    generateContent: async () => {
      const err = new Error('API key AIza-secret-123456 is invalid: full provider body secret');
      (err as Error & { status?: number }).status = 401;
      throw err;
    },
  });
  const failed = await testGeminiKey('AIza-secret-123456', GEMINI_TEXT_MODEL, failFactory);
  assert.deepEqual(failed, { ok: false, errorClass: 'AuthenticationError' });
  assert.equal(JSON.stringify(failed).includes('AIza-secret-123456'), false);
  assert.equal(JSON.stringify(failed).includes('full provider body'), false);
});

test('Gemini provider generates validated writing prompts with structured output and code-made IDs', async () => {
  const calls: GenerateCall[] = [];
  const factory: GeminiClientFactory = () => ({
    generateContent: async (params) => {
      calls.push(params);
      return {
        text: JSON.stringify({
          items: [
            {
              title: 'The Missing Page in the Harbour Ledger',
              prompt: 'At low tide, the junior clerk discovers a freshly torn folio in the customs register just as a coastal steamer sounds its horn.',
              hook: 'Anchor the opening beat in the smell of damp ink and salt.',
            },
          ],
        }),
      };
    },
  });

  const prompts = (await generateWithGemini({
    apiKey: 'AIza-test-key-never-logged',
    model: GEMINI_TEXT_MODEL,
    request: {
      kind: 'prompts',
      count: 1,
      language: 'en',
      promptKind: 'scene',
      genre: 'maritime mystery',
      era: '1920s',
      premise: 'a customs ledger with one missing page',
      seed: 'harbour-1',
    },
    clientFactory: factory,
  })) as PromptItem[];

  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.config?.responseMimeType, 'application/json');
  assert.ok(calls[0]!.contents.includes('a customs ledger with one missing page'));
  assert.equal(prompts.length, 1);
  assert.match(prompts[0]!.id, /^scene-[0-9a-f]{10}$/);
  assert.equal(prompts[0]!.seedRef, 'gemini:harbour-1:0');
  assert.equal(prompts[0]!.kind, 'scene');
});

test('Gemini provider generates validated chapter names with structured output and code-made IDs', async () => {
  const calls: GenerateCall[] = [];
  const factory: GeminiClientFactory = () => ({
    generateContent: async (params) => {
      calls.push(params);
      return {
        text: JSON.stringify({
          items: [
            {
              title: 'The Salt on the Ledger',
              subtitle: 'Where the seventh folio stops',
              note: 'Signals the missing customs record without giving away the culprit.',
            },
          ],
        }),
      };
    },
  });

  const chapters = (await generateWithGemini({
    apiKey: 'AIza-test-key-never-logged',
    model: GEMINI_TEXT_MODEL,
    request: {
      kind: 'chapters',
      count: 1,
      language: 'en',
      chapterStyle: 'evocative',
      genre: 'maritime mystery',
      era: '1920s',
      premise: 'a customs ledger with one missing page',
      seed: 'ch-gemini-1',
    },
    clientFactory: factory,
  })) as ChapterNameItem[];

  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.config?.responseMimeType, 'application/json');
  assert.ok(calls[0]!.contents.includes('evocative'));
  assert.equal(chapters.length, 1);
  assert.match(chapters[0]!.id, /^chapter-[0-9a-f]{10}$/);
  assert.equal(chapters[0]!.style, 'evocative');
  assert.equal(chapters[0]!.title, 'The Salt on the Ledger');
  assert.equal(chapters[0]!.subtitle, 'Where the seventh folio stops');
  assert.equal(chapters[0]!.seedRef, 'gemini:ch-gemini-1:0');
});

test('Gemini provider generates validated image prompts with structured output and aspect defaults', async () => {
  const calls: GenerateCall[] = [];
  const factory: GeminiClientFactory = () => ({
    generateContent: async (params) => {
      calls.push(params);
      return {
        text: JSON.stringify({
          items: [
            {
              title: 'Fogbound Customs House',
              prompt: 'Woodcut book cover illustration of a lantern-lit harbour customs house in heavy fog, bold carved hatching, deep slate and ivory palette, vertical space reserved for title typography, no text inside artwork.',
              altText: 'Monochrome woodcut of a stone customs house glowing beside a misty harbour pier.',
              aspectRatio: '2:3',
            },
          ],
        }),
      };
    },
  });

  const images = (await generateWithGemini({
    apiKey: 'AIza-test-key-never-logged',
    model: GEMINI_TEXT_MODEL,
    request: {
      kind: 'images',
      count: 1,
      language: 'en',
      imageUse: 'cover',
      imageMedium: 'woodcut',
      genre: 'maritime mystery',
      era: '1920s',
      premise: 'a customs ledger with one missing page',
      seed: 'img-gemini-1',
    },
    clientFactory: factory,
  })) as ImagePromptItem[];

  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.config?.responseMimeType, 'application/json');
  assert.ok(calls[0]!.contents.includes('woodcut'));
  assert.equal(images.length, 1);
  assert.match(images[0]!.id, /^image-[0-9a-f]{10}$/);
  assert.equal(images[0]!.use, 'cover');
  assert.equal(images[0]!.medium, 'woodcut');
  assert.equal(images[0]!.aspectRatio, '2:3');
  assert.equal(images[0]!.seedRef, 'gemini:img-gemini-1:0');
});


