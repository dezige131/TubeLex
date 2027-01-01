import { browser } from 'wxt/browser';
import {
  decodeTagMask,
  LEVEL_PRESET_OPTIONS,
  TAG_BITS,
  WORDLIST_EXCLUDE_OPTIONS,
} from './constants';
import { createLogger } from './logger';
import type {
  CaptionCue,
  CompactDictPayload,
  DictEntry,
  SortMode,
  UserSettings,
  VideoVocabItem,
  WordOccurrence,
} from './types';

// Common English stop/function words we never flag even on lowest preset
const STOP_WORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'in', 'that', 'have', 'it', 'for', 'not', 'on', 'with',
  'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his', 'by', 'from', 'they', 'we', 'say',
  'her', 'she', 'or', 'an', 'will', 'my', 'one', 'all', 'would', 'there', 'their', 'what',
  'so', 'up', 'out', 'if', 'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make',
  'can', 'like', 'time', 'no', 'just', 'him', 'know', 'take', 'into', 'year', 'your',
  'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look', 'only',
  'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two', 'how', 'our',
  'work', 'first', 'well', 'way', 'even', 'new', 'want', 'because', 'any', 'these', 'give',
  'day', 'most', 'us', 'is', 'are', 'was', 'were', 'been', 'being', 'has', 'had', 'does',
  'did', 'done', 'very', 'much', 'more', 'really', 'right', 'here', 'thing', 'things',
  'going', 'got', 'yeah', 'okay', 'actually', 'basically', 'literally', 'guys', 'hey',
]);

const TOKEN_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

export class DictionaryEngine {
  private payload: CompactDictPayload;
  private entryCache = new Map<string, DictEntry>();

  constructor(payload: CompactDictPayload) {
    this.payload = payload;
  }

  get stats() {
    return this.payload.stats;
  }

  hasWord(word: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.payload.words, word);
  }

  getEntry(word: string): DictEntry | null {
    const key = word.toLowerCase();
    const cached = this.entryCache.get(key);
    if (cached) return cached;
    const tuple = this.payload.words[key];
    if (!tuple) return null;
    const entry: DictEntry = {
      word: key,
      phonetic: tuple[0],
      translation: tuple[1],
      tagMask: tuple[2],
      tags: decodeTagMask(tuple[2]),
      freqRank: tuple[3],
      collins: tuple[4],
    };
    this.entryCache.set(key, entry);
    return entry;
  }

  /**
   * Lemmatize an English word using:
   * 1) Precomputed inflection map from ECDICT + lemma.en.txt
   * 2) Exact headword lookup
   * 3) Morphological suffix rules validated against the dictionary
   */
  lemmatize(rawToken: string): string | null {
    // Strip trailing possessive 's or contraction parts (e.g. "don't", "user's")
    const cleaned = rawToken
      .toLowerCase()
      .replace(/['’](s|re|ve|ll|d|m|t)$/i, '')
      .replace(/[^a-z]/g, '');

    if (cleaned.length < 3 || STOP_WORDS.has(cleaned)) {
      return null;
    }

    // 1. Precomputed lemma mapping (handles irregular forms + inflection stubs)
    const mapped = this.payload.lemmas[cleaned];
    if (mapped) {
      if (STOP_WORDS.has(mapped)) return null;
      if (this.hasWord(mapped)) return mapped;
    }

    // 2. Direct dictionary hit
    if (this.hasWord(cleaned)) {
      return cleaned;
    }

    // 3. Rule-based morphological fallback validated against dictionary
    const candidates: string[] = [];

    // Plurals & 3rd-person singular (-ies -> -y, -ves -> -f/-fe, -es, -s)
    if (cleaned.endsWith('ies') && cleaned.length > 4) {
      candidates.push(cleaned.slice(0, -3) + 'y');
    }
    if (cleaned.endsWith('ves') && cleaned.length > 4) {
      candidates.push(cleaned.slice(0, -3) + 'f', cleaned.slice(0, -3) + 'fe');
    }
    if (cleaned.endsWith('es') && cleaned.length > 4) {
      candidates.push(cleaned.slice(0, -2), cleaned.slice(0, -1));
    } else if (cleaned.endsWith('s') && !cleaned.endsWith('ss') && cleaned.length > 3) {
      candidates.push(cleaned.slice(0, -1));
    }

    // Past tense / participle (-ied -> -y, doubled consonant + ed, -ed -> '', -e)
    if (cleaned.endsWith('ied') && cleaned.length > 4) {
      candidates.push(cleaned.slice(0, -3) + 'y');
    }
    if (cleaned.endsWith('ed') && cleaned.length > 4) {
      const stem = cleaned.slice(0, -2);
      candidates.push(stem, stem + 'e');
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        candidates.push(stem.slice(0, -1));
      }
    }

    // Gerund / present participle (-ying -> -ie, doubled consonant + ing, -ing -> '', -e)
    if (cleaned.endsWith('ying') && cleaned.length > 5) {
      candidates.push(cleaned.slice(0, -4) + 'ie');
    }
    if (cleaned.endsWith('ing') && cleaned.length > 5) {
      const stem = cleaned.slice(0, -3);
      candidates.push(stem, stem + 'e');
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        candidates.push(stem.slice(0, -1));
      }
    }

    // Comparatives / superlatives (-ier/-iest, -er/-est)
    if (cleaned.endsWith('ier') && cleaned.length > 4) {
      candidates.push(cleaned.slice(0, -3) + 'y');
    }
    if (cleaned.endsWith('iest') && cleaned.length > 5) {
      candidates.push(cleaned.slice(0, -4) + 'y');
    }
    if (cleaned.endsWith('er') && cleaned.length > 4) {
      const stem = cleaned.slice(0, -2);
      candidates.push(stem, stem + 'e');
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        candidates.push(stem.slice(0, -1));
      }
    }
    if (cleaned.endsWith('est') && cleaned.length > 5) {
      const stem = cleaned.slice(0, -3);
      candidates.push(stem, stem + 'e');
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2]) {
        candidates.push(stem.slice(0, -1));
      }
    }

    // Adverbs (-ily -> -y, -ly -> '')
    if (cleaned.endsWith('ily') && cleaned.length > 5) {
      candidates.push(cleaned.slice(0, -3) + 'y');
    }
    if (cleaned.endsWith('ly') && cleaned.length > 4) {
      candidates.push(cleaned.slice(0, -2), cleaned.slice(0, -2) + 'le');
    }

    for (const cand of candidates) {
      if (STOP_WORDS.has(cand)) return null;
      const mappedCand = this.payload.lemmas[cand];
      if (mappedCand && this.hasWord(mappedCand)) {
        return STOP_WORDS.has(mappedCand) ? null : mappedCand;
      }
      if (this.hasWord(cand)) return cand;
    }

    return null;
  }

  /**
   * Determine if a dictionary entry qualifies as an unfamiliar word under current settings.
   */
  isTargetWord(entry: DictEntry, settings: UserSettings, knownWords: Set<string>): boolean {
    if (knownWords.has(entry.word) || STOP_WORDS.has(entry.word)) {
      return false;
    }

    if (settings.filterMode === 'wordlist') {
      let targetMask = 0;
      for (const tag of settings.targetWordlists) {
        targetMask |= TAG_BITS[tag] ?? 0;
      }
      if (targetMask === 0) return false;
      if ((entry.tagMask & targetMask) === 0) return false;

      // Apply optional basic-vocabulary exclusion on top of selected exam wordlists
      const exLevel = settings.wordlistExcludeLevel ?? 'gk';
      if (exLevel === 'none') return true;
      if (exLevel === 'custom') {
        if (entry.freqRank > 0 && entry.freqRank <= settings.wordlistExcludeFreqRank) {
          return false;
        }
        return true;
      }

      const exPreset = WORDLIST_EXCLUDE_OPTIONS.find((o) => o.id === exLevel);
      if (!exPreset) return true;
      if ((entry.tagMask & exPreset.skipTagMask) !== 0) return false;
      if (entry.collins >= exPreset.minSkipCollins) return false;
      if (entry.freqRank > 0 && entry.freqRank <= exPreset.maxSkipFreqRank) return false;
      return true;
    }

    // Level / frequency filtering mode
    if (settings.levelPreset === 'custom') {
      const threshold = settings.customFreqRank;
      // Words ranked 1..threshold are considered known; unranked (0) or > threshold are unfamiliar
      if (entry.freqRank > 0 && entry.freqRank <= threshold) {
        return false;
      }
      return true;
    }

    const preset =
      LEVEL_PRESET_OPTIONS.find((p) => p.id === settings.levelPreset) ??
      LEVEL_PRESET_OPTIONS[2]!;

    // If word belongs to a lower/already-mastered exam tier -> skip
    if ((entry.tagMask & preset.skipTagMask) !== 0) {
      return false;
    }
    // If word is very common by Collins star rating -> skip
    if (entry.collins >= preset.minSkipCollins) {
      return false;
    }
    // If word is within high-frequency rank threshold -> skip
    if (entry.freqRank > 0 && entry.freqRank <= preset.maxSkipFreqRank) {
      return false;
    }
    return true;
  }

  /**
   * Scan all subtitle cues and extract deduplicated VideoVocabItems + chronological occurrences.
   */
  extractVocabulary(
    cues: CaptionCue[],
    settings: UserSettings,
    knownWords: Set<string>,
  ): { items: VideoVocabItem[]; timeline: WordOccurrence[] } {
    const byLemma = new Map<string, VideoVocabItem>();
    const timeline: WordOccurrence[] = [];

    for (let cueIndex = 0; cueIndex < cues.length; cueIndex++) {
      const cue = cues[cueIndex];
      if (!cue) continue;
      const seenInCue = new Set<string>();

      if (cue.words && cue.words.length > 0) {
        // Precise word-level timestamps (typical for ASR json3)
        for (const wTok of cue.words) {
          const matches = wTok.text.match(TOKEN_RE);
          if (!matches) continue;
          for (const raw of matches) {
            const lemma = this.lemmatize(raw);
            if (!lemma) continue;
            const entry = this.getEntry(lemma);
            if (!entry || !this.isTargetWord(entry, settings, knownWords)) continue;
            if (seenInCue.has(lemma)) continue;
            seenInCue.add(lemma);

            const occ: WordOccurrence = {
              id: `${lemma}@${wTok.startMs}@${cueIndex}`,
              lemma,
              surface: raw,
              startMs: wTok.startMs,
              endMs: Math.max(wTok.endMs, wTok.startMs + 1200),
              sentence: cue.text,
              cueIndex,
            };
            timeline.push(occ);
            this.recordOccurrence(byLemma, entry, occ);
          }
        }
      } else {
        // Cue-level timestamps (typical for manual captions)
        const matches = cue.text.match(TOKEN_RE);
        if (!matches) continue;
        const cueDur = Math.max(1200, cue.endMs - cue.startMs);
        const totalChars = Math.max(1, cue.text.length);

        let searchFrom = 0;
        for (const raw of matches) {
          const idx = cue.text.indexOf(raw, searchFrom);
          if (idx >= 0) searchFrom = idx + raw.length;
          const lemma = this.lemmatize(raw);
          if (!lemma) continue;
          const entry = this.getEntry(lemma);
          if (!entry || !this.isTargetWord(entry, settings, knownWords)) continue;
          if (seenInCue.has(lemma)) continue;
          seenInCue.add(lemma);

          // Estimate proportional sub-cue onset time for smoother multi-word cue rollout
          const ratio = idx >= 0 ? Math.min(0.85, idx / totalChars) : 0;
          const approxStart = Math.round(cue.startMs + cueDur * ratio * 0.65);

          const occ: WordOccurrence = {
            id: `${lemma}@${approxStart}@${cueIndex}`,
            lemma,
            surface: raw,
            startMs: approxStart,
            endMs: cue.endMs,
            sentence: cue.text,
            cueIndex,
          };
          timeline.push(occ);
          this.recordOccurrence(byLemma, entry, occ);
        }
      }
    }

    timeline.sort((a, b) => a.startMs - b.startMs);
    const items = sortVocabItems(Array.from(byLemma.values()), settings.sortMode);
    return { items, timeline };
  }

  /**
   * Scan cues for any already-saved lemmas regardless of current difficulty/wordlist filter,
   * returning the first occurrence of each matched saved lemma so new video contexts can be silently logged.
   */
  findSavedWordMatches(
    cues: CaptionCue[],
    savedLemmas: Set<string>,
  ): Array<{ lemma: string; sentence: string; startMs: number }> {
    if (savedLemmas.size === 0 || cues.length === 0) return [];
    const found = new Map<string, { lemma: string; sentence: string; startMs: number }>();

    for (const cue of cues) {
      if (found.size >= savedLemmas.size) break;
      if (cue.words && cue.words.length > 0) {
        for (const wTok of cue.words) {
          const matches = wTok.text.match(TOKEN_RE);
          if (!matches) continue;
          for (const raw of matches) {
            const lemma = this.lemmatize(raw);
            if (!lemma || !savedLemmas.has(lemma) || found.has(lemma)) continue;
            found.set(lemma, { lemma, sentence: cue.text, startMs: wTok.startMs });
          }
        }
      } else {
        const matches = cue.text.match(TOKEN_RE);
        if (!matches) continue;
        for (const raw of matches) {
          const lemma = this.lemmatize(raw);
          if (!lemma || !savedLemmas.has(lemma) || found.has(lemma)) continue;
          found.set(lemma, { lemma, sentence: cue.text, startMs: cue.startMs });
        }
      }
    }

    return Array.from(found.values());
  }

  private recordOccurrence(
    byLemma: Map<string, VideoVocabItem>,
    entry: DictEntry,
    occ: WordOccurrence,
  ): void {
    const existing = byLemma.get(entry.word);
    if (existing) {
      existing.occurrences.push(occ);
      existing.count += 1;
    } else {
      byLemma.set(entry.word, {
        lemma: entry.word,
        entry,
        occurrences: [occ],
        count: 1,
        firstStartMs: occ.startMs,
        sampleSentence: occ.sentence,
        sampleSurface: occ.surface,
      });
    }
  }
}

export function sortVocabItems(items: VideoVocabItem[], sortMode: SortMode): VideoVocabItem[] {
  const copy = [...items];
  if (sortMode === 'frequency') {
    // Most repeated in this video first
    copy.sort((a, b) => b.count - a.count || a.firstStartMs - b.firstStartMs);
  } else if (sortMode === 'difficulty') {
    // Rarer corpus rank / higher exam tier first
    copy.sort((a, b) => {
      const rankA = a.entry.freqRank === 0 ? 999999 : a.entry.freqRank;
      const rankB = b.entry.freqRank === 0 ? 999999 : b.entry.freqRank;
      return rankB - rankA || a.firstStartMs - b.firstStartMs;
    });
  } else {
    // Chronological order of first appearance
    copy.sort((a, b) => a.firstStartMs - b.firstStartMs);
  }
  return copy;
}

let cachedEnginePromise: Promise<DictionaryEngine> | null = null;
const logger = createLogger('dict');

/**
 * Load and decompress bundled ecdict.compact.json.gz once per runtime context.
 */
export function loadDictionaryEngine(): Promise<DictionaryEngine> {
  if (cachedEnginePromise) return cachedEnginePromise;

  cachedEnginePromise = (async () => {
    const start = performance.now();
    const url = browser.runtime.getURL('/data/ecdict.compact.json.gz');
    const resp = await fetch(url);
    if (!resp.ok || !resp.body) {
      throw new Error(`无法加载离线词典 (${resp.status})`);
    }
    const ds = new DecompressionStream('gzip');
    const decompressedStream = resp.body.pipeThrough(ds);
    const text = await new Response(decompressedStream).text();
    const payload = JSON.parse(text) as CompactDictPayload;
    logger.info('Loaded bundled offline dictionary', {
      wordCount: payload.stats.wordCount,
      lemmaCount: payload.stats.lemmaCount,
      elapsedMs: Math.round(performance.now() - start),
    });
    return new DictionaryEngine(payload);
  })().catch((err) => {
    cachedEnginePromise = null;
    logger.error('Failed to load offline dictionary', err);
    throw err;
  });

  return cachedEnginePromise;
}
