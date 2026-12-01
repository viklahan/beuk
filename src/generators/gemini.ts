import { GoogleGenAI, Type, type Schema } from '@google/genai';
import {
  BOOK_LANGUAGE_NAMES,
  NON_LATIN_LANGUAGES,
  makeGeneratedId,
  type BookTitleItem,
  type ChapterNameItem,
  type ChapterStyle,
  type EpigraphItem,
  type FrameItem,
  type FrameKind,
  type GenerateRequest,
  type GeneratedItem,
  type ImageAspect,
  type ImageMedium,
  type ImagePromptItem,
  type ImageUse,
  type NameItem,
  type NameKind,
  type PromptItem,
  type PromptKind,
  type TitleStyle,
} from './types.js';
import { BOOK_TITLES, CHAPTER_NAMES, EPIGRAPHS, FRAMES, IMAGE_PROMPTS, NAMES, PROMPTS, renderPrompt } from './prompts.js';
import { validateGeneratedItems, type BlocklistConfig } from './validate.js';

/**
 * Optional Gemini provider for Beuk Generators.
 *
 * Uses the official `@google/genai` SDK with strict JSON structured output
 * (`responseMimeType: 'application/json'` + `responseSchema`), parses and
 * post-validates every response through the shared validator, retries ONCE
 * with the validation error appended on failure, and fails loudly on a second
 * failure (never falling back silently to the offline deterministic provider).
 *
 * The API key always belongs to the writer; it is never logged or echoed.
 */

export interface GeminiTextClient {
  generateContent(params: {
    model: string;
    contents: string;
    config?: {
      responseMimeType?: string;
      responseSchema?: Schema;
      maxOutputTokens?: number;
    };
  }): Promise<{ text?: string }>;
}

export type GeminiClientFactory = (apiKey: string) => GeminiTextClient;

export class GeminiGenerationError extends Error {
  readonly code: 'provider_error' | 'validation_failed' | 'invalid_json';
  readonly errorClass: string;
  readonly details?: string[];

  constructor(
    message: string,
    code: 'provider_error' | 'validation_failed' | 'invalid_json',
    errorClass: string,
    details?: string[],
  ) {
    super(message);
    this.name = 'GeminiGenerationError';
    this.code = code;
    this.errorClass = errorClass;
    this.details = details;
  }
}

/** Default client factory using the official `@google/genai` SDK. */
export function defaultGeminiClientFactory(apiKey: string): GeminiTextClient {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return {
    async generateContent(params) {
      const response = await ai.models.generateContent({
        model: params.model,
        contents: params.contents,
        config: params.config,
      });
      return { text: response.text };
    },
  };
}

/**
 * Classify a provider error into a safe error class name without ever exposing
 * the provider response body or the caller's API key.
 */
export function classifyProviderError(err: unknown): string {
  if (!err || typeof err !== 'object') return 'UnknownError';
  const e = err as { name?: unknown; status?: unknown; code?: unknown; statusCode?: unknown };
  const status = typeof e.status === 'number' ? e.status : typeof e.statusCode === 'number' ? e.statusCode : null;
  if (status === 401) return 'AuthenticationError';
  if (status === 403) return 'PermissionDeniedError';
  if (status === 404) return 'ModelNotFoundError';
  if (status === 429) return 'RateLimitError';
  if (status !== null && status >= 500) return 'ProviderUnavailableError';
  if (status !== null && status >= 400) return 'InvalidRequestError';
  if (typeof e.code === 'string' && e.code.length > 0 && e.code.length <= 40 && /^[A-Z0-9_]+$/.test(e.code)) {
    return e.code;
  }
  if (typeof e.name === 'string' && e.name.length > 0 && e.name.length <= 60 && /^[A-Za-z][A-Za-z0-9_]*$/.test(e.name)) {
    return e.name;
  }
  return 'ProviderError';
}

function buildResponseSchema(req: GenerateRequest): Schema {
  if (req.kind === 'names') {
    return {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              display: { type: Type.STRING },
              transliteration: { type: Type.STRING, nullable: true },
              gender: { type: Type.STRING, enum: ['f', 'm', 'n'], nullable: true },
              meaning: { type: Type.STRING },
            },
            required: ['display', 'transliteration', 'gender', 'meaning'],
          },
        },
      },
      required: ['items'],
    };
  }
  if (req.kind === 'epigraphs') {
    return {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              text: { type: Type.STRING },
              attributedTo: { type: Type.STRING },
            },
            required: ['text', 'attributedTo'],
          },
        },
      },
      required: ['items'],
    };
  }
  if (req.kind === 'titles') {
    return {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING, nullable: true },
              tagline: { type: Type.STRING },
            },
            required: ['title', 'subtitle', 'tagline'],
          },
        },
      },
      required: ['items'],
    };
  }
  if (req.kind === 'chapters') {
    return {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING, nullable: true },
              note: { type: Type.STRING },
            },
            required: ['title', 'subtitle', 'note'],
          },
        },
      },
      required: ['items'],
    };
  }
  if (req.kind === 'prompts') {
    return {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              prompt: { type: Type.STRING },
              hook: { type: Type.STRING },
            },
            required: ['title', 'prompt', 'hook'],
          },
        },
      },
      required: ['items'],
    };
  }
  if (req.kind === 'images') {
    return {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              prompt: { type: Type.STRING },
              altText: { type: Type.STRING },
              aspectRatio: { type: Type.STRING, enum: ['2:3', '3:4', '4:3', '16:9', '1:1'] },
            },
            required: ['title', 'prompt', 'altText', 'aspectRatio'],
          },
        },
      },
      required: ['items'],
    };
  }
  return {
    type: Type.OBJECT,
    properties: {
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            fields: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
                required: ['label', 'value'],
              },
            },
          },
          required: ['fields'],
        },
      },
    },
    required: ['items'],
  };
}

function buildPrompt(req: GenerateRequest): string {
  const languageName = BOOK_LANGUAGE_NAMES[req.language];
  const genre = req.genre?.trim() || 'literary fiction';
  const era = req.era?.trim() || 'in an unspecified period';

  if (req.kind === 'names') {
    const kind: NameKind = req.nameKind ?? 'person';
    const genderHint =
      kind === 'person' && req.gender && req.gender !== 'any' ? ` Preferred gender: ${req.gender}.` : '';
    return (
      renderPrompt(NAMES, {
        count: req.count,
        kind,
        languageName,
        languageCode: req.language,
        genre,
        era,
      }) + genderHint
    );
  }
  if (req.kind === 'epigraphs') {
    return renderPrompt(EPIGRAPHS, {
      count: req.count,
      languageName,
      genre,
    });
  }
  if (req.kind === 'titles') {
    const titleStyle: TitleStyle = req.titleStyle ?? 'literary';
    const premiseClause = req.premise?.trim() ? ` centred on "${req.premise.trim()}"` : '';
    return renderPrompt(BOOK_TITLES, {
      count: req.count,
      titleStyle,
      languageName,
      genre,
      era,
      premiseClause,
    });
  }
  if (req.kind === 'chapters') {
    const chapterStyle: ChapterStyle = req.chapterStyle ?? 'evocative';
    const premiseClause = req.premise?.trim() ? ` centred on "${req.premise.trim()}"` : '';
    return renderPrompt(CHAPTER_NAMES, {
      count: req.count,
      chapterStyle,
      languageName,
      genre,
      era,
      premiseClause,
    });
  }
  if (req.kind === 'prompts') {
    const promptKind: PromptKind = req.promptKind ?? 'scene';
    const premiseClause = req.premise?.trim() ? ` centred on "${req.premise.trim()}"` : '';
    return renderPrompt(PROMPTS, {
      count: req.count,
      promptKind,
      languageName,
      genre,
      era,
      premiseClause,
    });
  }
  if (req.kind === 'images') {
    const imageUse: ImageUse = req.imageUse ?? 'cover';
    const imageMedium: ImageMedium = req.imageMedium ?? 'woodcut';
    const premiseClause = req.premise?.trim() ? ` depicting "${req.premise.trim()}"` : '';
    return renderPrompt(IMAGE_PROMPTS, {
      count: req.count,
      imageUse,
      imageMedium,
      languageName,
      genre,
      era,
      premiseClause,
    });
  }
  const frameKind: FrameKind = req.frameKind ?? 'letterhead';
  return renderPrompt(FRAMES, {
    count: req.count,
    frameKind,
    languageName,
    genre,
  });
}

function hydrateItems(req: GenerateRequest, rawList: unknown[]): unknown[] {
  const seed = req.seed ?? 'gemini';
  const isNonLatin = NON_LATIN_LANGUAGES.has(req.language);
  const paramBag = {
    kind: req.kind,
    language: req.language,
    nameKind: req.nameKind ?? null,
    gender: req.gender ?? null,
    titleStyle: req.titleStyle ?? null,
    chapterStyle: req.chapterStyle ?? null,
    genre: req.genre ?? null,
    era: req.era ?? null,
    frameKind: req.frameKind ?? null,
    promptKind: req.promptKind ?? null,
    imageUse: req.imageUse ?? null,
    imageMedium: req.imageMedium ?? null,
    premise: req.premise ?? null,
  };

  if (req.kind === 'names') {
    const nameKind: NameKind = req.nameKind ?? 'person';
    return rawList.map((entry, idx): Partial<NameItem> => {
      const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const rawTrans = typeof rec.transliteration === 'string' ? rec.transliteration.trim() : null;
      const transliteration = isNonLatin ? (rawTrans || null) : null;
      const rawGender = rec.gender;
      const gender =
        nameKind !== 'person'
          ? null
          : rawGender === 'f' || rawGender === 'm' || rawGender === 'n'
            ? rawGender
            : null;
      return {
        id: makeGeneratedId(nameKind, seed, idx, paramBag),
        kind: nameKind,
        language: req.language,
        display: typeof rec.display === 'string' ? rec.display.trim() : '',
        transliteration,
        gender,
        meaning: typeof rec.meaning === 'string' ? rec.meaning.trim() : '',
        seedRef: `gemini:${seed}:${idx}`,
      };
    });
  }

  if (req.kind === 'titles') {
    const titleStyle: TitleStyle = req.titleStyle ?? 'literary';
    return rawList.map((entry, idx): Partial<BookTitleItem> => {
      const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const rawSub = typeof rec.subtitle === 'string' ? rec.subtitle.trim() : '';
      return {
        id: makeGeneratedId('title', seed, idx, paramBag),
        style: titleStyle,
        language: req.language,
        title: typeof rec.title === 'string' ? rec.title.trim() : '',
        subtitle: rawSub ? rawSub : null,
        tagline: typeof rec.tagline === 'string' ? rec.tagline.trim() : '',
        seedRef: `gemini:${seed}:${idx}`,
      };
    });
  }

  if (req.kind === 'epigraphs') {
    return rawList.map((entry, idx): Partial<EpigraphItem> => {
      const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      return {
        id: makeGeneratedId('epigraph', seed, idx, paramBag),
        language: req.language,
        text: typeof rec.text === 'string' ? rec.text.trim() : '',
        attributedTo: typeof rec.attributedTo === 'string' ? rec.attributedTo.trim() : '',
      };
    });
  }

  if (req.kind === 'chapters') {
    const chapterStyle: ChapterStyle = req.chapterStyle ?? 'evocative';
    return rawList.map((entry, idx): Partial<ChapterNameItem> => {
      const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const rawSub = typeof rec.subtitle === 'string' ? rec.subtitle.trim() : '';
      return {
        id: makeGeneratedId('chapter', seed, idx, paramBag),
        style: chapterStyle,
        language: req.language,
        title: typeof rec.title === 'string' ? rec.title.trim() : '',
        subtitle: rawSub ? rawSub : null,
        note: typeof rec.note === 'string' ? rec.note.trim() : '',
        seedRef: `gemini:${seed}:${idx}`,
      };
    });
  }

  if (req.kind === 'prompts') {
    const promptKind: PromptKind = req.promptKind ?? 'scene';
    return rawList.map((entry, idx): Partial<PromptItem> => {
      const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      return {
        id: makeGeneratedId(promptKind, seed, idx, paramBag),
        kind: promptKind,
        language: req.language,
        title: typeof rec.title === 'string' ? rec.title.trim() : '',
        prompt: typeof rec.prompt === 'string' ? rec.prompt.trim() : '',
        hook: typeof rec.hook === 'string' ? rec.hook.trim() : '',
        seedRef: `gemini:${seed}:${idx}`,
      };
    });
  }

  if (req.kind === 'images') {
    const imageUse: ImageUse = req.imageUse ?? 'cover';
    const imageMedium: ImageMedium = req.imageMedium ?? 'woodcut';
    const defaultAspect: ImageAspect =
      imageUse === 'cover'
        ? '2:3'
        : imageUse === 'chapter-plate' || imageUse === 'portrait'
          ? '3:4'
          : imageUse === 'vignette'
            ? '1:1'
            : '4:3';
    const validAspects = new Set<ImageAspect>(['2:3', '3:4', '4:3', '16:9', '1:1']);
    return rawList.map((entry, idx): Partial<ImagePromptItem> => {
      const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const rawAspect = typeof rec.aspectRatio === 'string' ? rec.aspectRatio.trim() : '';
      const aspectRatio = validAspects.has(rawAspect as ImageAspect)
        ? (rawAspect as ImageAspect)
        : defaultAspect;
      return {
        id: makeGeneratedId('image', seed, idx, paramBag),
        use: imageUse,
        medium: imageMedium,
        language: req.language,
        title: typeof rec.title === 'string' ? rec.title.trim() : '',
        prompt: typeof rec.prompt === 'string' ? rec.prompt.trim() : '',
        altText: typeof rec.altText === 'string' ? rec.altText.trim() : '',
        aspectRatio,
        seedRef: `gemini:${seed}:${idx}`,
      };
    });
  }

  const frameKind: FrameKind = req.frameKind ?? 'letterhead';
  return rawList.map((entry, idx): Partial<FrameItem> => {
    const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    return {
      id: makeGeneratedId(frameKind, seed, idx, paramBag),
      kind: frameKind,
      language: req.language,
      fields: Array.isArray(rec.fields) ? (rec.fields as FrameItem['fields']) : [],
    };
  });
}

export interface GeminiGenerateOptions {
  apiKey: string;
  model: string;
  request: GenerateRequest;
  clientFactory?: GeminiClientFactory;
  blocklist?: BlocklistConfig;
}

/**
 * Call Gemini for structured generation.
 * Retries ONCE with the validation error appended if JSON parsing or post-validation fails.
 * Throws `GeminiGenerationError` on a second failure (never falls back to deterministic).
 */
export async function generateWithGemini(opts: GeminiGenerateOptions): Promise<GeneratedItem[]> {
  const client = (opts.clientFactory ?? defaultGeminiClientFactory)(opts.apiKey);
  const schema = buildResponseSchema(opts.request);
  const basePrompt = buildPrompt(opts.request);

  let prompt = basePrompt;
  let lastErrors: string[] = [];

  for (let attempt = 0; attempt < 2; attempt++) {
    let rawText: string;
    try {
      const res = await client.generateContent({
        model: opts.model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: schema,
        },
      });
      rawText = typeof res.text === 'string' ? res.text.trim() : '';
    } catch (err) {
      const errorClass = classifyProviderError(err);
      throw new GeminiGenerationError(
        `Gemini request failed (${errorClass}).`,
        'provider_error',
        errorClass,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      lastErrors = ['Model output was not valid JSON.'];
      if (attempt === 0) {
        prompt = `${basePrompt}\n\nPrevious output failed validation: ${lastErrors.join(' ')} Fix these errors and return only valid JSON matching the schema.`;
        continue;
      }
      throw new GeminiGenerationError(
        'Gemini did not return valid JSON after retrying.',
        'invalid_json',
        'InvalidJsonError',
        lastErrors,
      );
    }

    const rawItems =
      parsedJson && typeof parsedJson === 'object' && Array.isArray((parsedJson as { items?: unknown }).items)
        ? ((parsedJson as { items: unknown[] }).items)
        : null;

    if (!rawItems || rawItems.length === 0) {
      lastErrors = ['Response JSON must contain a non-empty "items" array.'];
    } else if (rawItems.length !== opts.request.count) {
      lastErrors = [`Expected exactly ${opts.request.count} items, received ${rawItems.length}.`];
    } else {
      const hydrated = hydrateItems(opts.request, rawItems);
      const checked = validateGeneratedItems(opts.request.kind, hydrated, opts.blocklist);
      if (checked.ok) {
        return checked.items;
      }
      lastErrors = checked.errors;
    }

    if (attempt === 0) {
      prompt = `${basePrompt}\n\nPrevious output failed validation: ${lastErrors.join('; ')}. Fix every issue and return only JSON matching the schema.`;
      continue;
    }

    throw new GeminiGenerationError(
      `Gemini output failed validation after retrying: ${lastErrors.join('; ')}`,
      'validation_failed',
      'ValidationError',
      lastErrors,
    );
  }

  throw new GeminiGenerationError(
    'Gemini generation failed.',
    'validation_failed',
    'ValidationError',
    lastErrors,
  );
}

/**
 * Make one tiny structured call to verify the writer's Gemini key.
 * Reports `{ ok: true }` or `{ ok: false, errorClass }` — never returns the
 * provider's error body or the key itself.
 */
export async function testGeminiKey(
  apiKey: string,
  model: string,
  clientFactory?: GeminiClientFactory,
): Promise<{ ok: true } | { ok: false; errorClass: string }> {
  const client = (clientFactory ?? defaultGeminiClientFactory)(apiKey);
  try {
    const res = await client.generateContent({
      model,
      contents: 'Return {"ok":true}.',
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: { ok: { type: Type.BOOLEAN } },
          required: ['ok'],
        },
        maxOutputTokens: 16,
      },
    });
    if (typeof res.text !== 'string' || !res.text.trim()) {
      return { ok: false, errorClass: 'EmptyResponseError' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, errorClass: classifyProviderError(err) };
  }
}
