import { makeOccurrence, tokenize } from './caption-tokens';
import { matchPhrase, phraseEntries } from './phrases';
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

const NOISE = new Set(['uh', 'um', 'hmm', 'hm', 'ah', 'oh', 'eh', 'er', 'erm', 'yep',
  'nope', 'nah', 'ok', 'hey', 'hi', 'yo', 'wow', 'whoa', 'yay', 'gonna', 'wanna', 'gotta', 'kinda', 'sorta',
  'dunno', 'lemme', 'gimme', 'ain', 'aren', 'couldn', 'didn', 'doesn', 'hadn', 'hasn',
  'isn', 'mightn', 'mustn', 'needn', 'shan', 'shouldn', 'wasn', 'weren', 'wouldn']);

interface Analysis {
  items: Map<string, VideoVocabItem>;
  timeline: WordOccurrence[];
  // Only the corresponding occurrence is covered, not every use of that word.
  covered: Map<string, string>;
}

export class DictionaryEngine {
  private entryCache = new Map<string, DictEntry>();
  private analyses = new WeakMap<CaptionCue[], Analysis>();
  private cet6Only: Set<string>;

  constructor(private payload: CompactDictPayload) {
    this.cet6Only = new Set(payload.cet6Only);
  }

  get stats() {
    return this.payload.stats;
  }

  hasWord(word: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.payload.words, word) || phraseEntries.has(word);
  }

  getEntry(word: string): DictEntry | null {
    const key = word.toLowerCase();
    const cached = this.entryCache.get(key) ?? phraseEntries.get(key);
    if (cached) return cached;
    const tuple = this.payload.words[key];
    if (!Array.isArray(tuple)) return null;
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

  private canonical(word: string) {
    const alias = this.payload.aliases?.[word];
    if (typeof alias === 'string' && this.hasWord(alias)) return alias;
    return word;
  }

  /** Resolve lexical identity before applying difficulty or personal filters. */
  lemmatize(rawToken: string): string | null {
    const trimmed = rawToken.trim().toLowerCase().replace(/’/g, "'").replace(/[‐‑]/g, '-');
    if (phraseEntries.has(trimmed)) return trimmed;
    if (/n't\b|'(?:re|ve|ll|d|m|t)\b/.test(trimmed)) return null;
    const cleaned = trimmed.replace(/'s$/, '');
    if (!cleaned || NOISE.has(cleaned)) return null;
    const key = this.canonical(cleaned);
    const proper = this.payload.proper?.[key];
    if (typeof proper === 'string' && rawToken[0] !== rawToken[0]?.toUpperCase()) return null;
    const mapped = this.payload.lemmas[key];
    if (typeof mapped === 'string' && this.hasWord(mapped)) return this.canonical(mapped);
    if (this.hasWord(key)) return key;
    if (key.length < 3 || !/^[a-z]+$/.test(key)) return null;
    // No speculative conversion of unknown names into unrelated adverbs or comparatives.
    const candidates: string[] = [];
    if (key.endsWith('ies')) candidates.push(key.slice(0, -3) + 'y');
    if (key.endsWith('ves')) candidates.push(key.slice(0, -3) + 'f', key.slice(0, -3) + 'fe');
    if (key.endsWith('s') && !key.endsWith('ss')) candidates.push(key.slice(0, -1));
    if (key.endsWith('es')) candidates.push(key.slice(0, -2));
    if (key.endsWith('ied')) candidates.push(key.slice(0, -3) + 'y');
    if (key.endsWith('ying')) candidates.push(key.slice(0, -4) + 'ie');
    const stem = key.replace(/(?:ing|ed)$/, '');
    if (stem !== key && stem.length >= 3) {
      candidates.push(stem, stem + 'e');
      if (stem.at(-1) === stem.at(-2)) candidates.push(stem.slice(0, -1));
    }
    for (const candidate of candidates) {
      const lemma = this.canonical(candidate);
      if (this.hasWord(lemma)) return lemma;
    }
    return null;
  }

  private inScope(entry: DictEntry, settings: UserSettings) {
    // Curated expressions have their own learning lane, even with no exam tag.
    if (entry.word.includes(' ') || settings.filterMode === 'level') return true;
    return settings.targetWordlists.some(tag => {
      if (!(entry.tagMask & TAG_BITS[tag])) return false;
      if (tag !== 'cet6' || !settings.cet6Only) return true;
      return this.payload.cet6Only
        ? this.cet6Only.has(entry.word)
        : !(entry.tagMask & TAG_BITS.cet4);
    });
  }

  private filterReason(entry: DictEntry, settings: UserSettings, known: Set<string>): string | undefined {
    if (known.has(entry.word)) return '已掌握';
    if (entry.word.includes(' ')) return;
    if (STOP_WORDS.has(entry.word) || entry.word.length < 3) return '基础常用词';
    if (typeof this.payload.proper?.[entry.word] === 'string') return '专有名词';
    const book = settings.filterMode === 'wordlist';
    const level = book ? settings.wordlistExcludeLevel : settings.levelPreset;
    if (level === 'none') return;
    const preset = book
      ? WORDLIST_EXCLUDE_OPTIONS.find(o => o.id === level)
      : LEVEL_PRESET_OPTIONS.find(o => o.id === level);
    if (preset && (entry.tagMask & preset.skipTagMask)) return '基础词书重叠';
    const maxRank = level === 'custom'
      ? (book ? settings.wordlistExcludeFreqRank : settings.customFreqRank)
      : preset?.maxSkipFreqRank;
    if (maxRank && entry.freqRank > 0 && entry.freqRank <= maxRank) return '词频前 ' + maxRank;
    if (preset && entry.collins >= preset.minSkipCollins) return '常用词（柯林斯 ' + entry.collins + ' 星）';
  }

  isTargetWord(entry: DictEntry, settings: UserSettings, knownWords: Set<string>): boolean {
    return this.inScope(entry, settings) && !this.filterReason(entry, settings, knownWords);
  }

  /** Subtitle arrays are immutable and replaced upon reload. All views share one analysis. */
  private analyze(cues: CaptionCue[]): Analysis {
    const cached = this.analyses.get(cues);
    if (cached) return cached;
    const items = new Map<string, VideoVocabItem>();
    const timeline: WordOccurrence[] = [];
    const covered = new Map<string, string>();
    const expressions = new Map<ReturnType<typeof tokenize>[number], string>();
    const stream = tokenize(cues);
    const add = (entry: DictEntry, occ: WordOccurrence) => {
      timeline.push(occ);
      this.recordOccurrence(items, entry, occ);
    };
    let next = 0;
    for (const [index, token] of stream.entries()) {
      if (index >= next) {
        const hit = matchPhrase(stream, index);
        if (hit) {
          next = hit.end;
          add(hit.entry, makeOccurrence(cues, hit.entry.word, hit.parts));
          for (const part of hit.parts) expressions.set(part, hit.entry.word);
        }
      }
      const lemma = this.lemmatize(token.text);
      if (!lemma) continue;
      const entry = this.getEntry(lemma);
      if (!entry) continue;
      const occ = makeOccurrence(cues, lemma, [token]);
      const phrase = expressions.get(token);
      if (phrase) covered.set(occ.id, phrase);
      add(entry, occ);
    }
    timeline.sort((a, b) => a.startMs - b.startMs);
    const result = { items, timeline, covered };
    this.analyses.set(cues, result);
    return result;
  }

  extractVocabulary(cues: CaptionCue[], settings: UserSettings, knownWords: Set<string>) {
    const base = this.analyze(cues);
    const all: VideoVocabItem[] = [];
    const eligible = new Set<string>();
    const visible = new Set<string>();
    for (const item of base.items.values()) {
      if (!this.inScope(item.entry, settings)) continue;
      const reason = this.filterReason(item.entry, settings, knownWords);
      all.push(reason ? { ...item, filterReason: reason } : item);
      visible.add(item.lemma);
      if (!reason) eligible.add(item.lemma);
    }
    const allTimeline = base.timeline.filter(occ => visible.has(occ.lemma));
    const timeline = allTimeline.filter(occ => {
      const expression = base.covered.get(occ.id);
      return eligible.has(occ.lemma) && (!expression || !eligible.has(expression));
    });
    return {
      items: sortVocabItems(all.filter(item => eligible.has(item.lemma)), settings.sortMode),
      allItems: sortVocabItems(all, settings.sortMode),
      timeline,
      allTimeline,
    };
  }

  findSavedWordMatches(cues: CaptionCue[], savedLemmas: Set<string>): WordOccurrence[] {
    if (!savedLemmas.size || !cues.length) return [];
    const matches: WordOccurrence[] = [];
    for (const [lemma, item] of this.analyze(cues).items) {
      if (savedLemmas.has(lemma)) matches.push(item.occurrences[0]!);
    }
    return matches;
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
