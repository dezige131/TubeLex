import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, TAG_BITS } from '../constants';
import { DictionaryEngine } from '../dictionary';
import {
  mergeSavedWordEncounters,
  normalizeSavedWordRecord,
  pickPrimaryContext,
} from '../storage';
import { parseYouTubeJson3, parseYouTubeXml } from '../subtitle-parser';
import type { CompactDictPayload, UserSettings } from '../types';

const MOCK_DICT: CompactDictPayload = {
  version: 1,
  stats: { wordCount: 6, lemmaCount: 3 },
  words: {
    apple: ['ˈæpl', 'n. 苹果', TAG_BITS.zk | TAG_BITS.gk | TAG_BITS.oxford, 800, 5],
    mitigate: ['ˈmɪtɪɡeɪt', 'v. 减轻，缓和', TAG_BITS.toefl | TAG_BITS.ielts | TAG_BITS.gre, 9200, 2],
    ubiquitous: ['juːˈbɪkwɪtəs', 'adj. 无所不在的', TAG_BITS.toefl | TAG_BITS.gre, 14500, 1],
    ephemeral: ['ɪˈfemərəl', 'adj. 短暂的，瞬息的', TAG_BITS.gre, 21000, 1],
    resilience: ['rɪˈzɪliəns', 'n. 韧性，恢复力', TAG_BITS.cet6 | TAG_BITS.ielts, 8600, 2],
    study: ['ˈstʌdi', 'v. 学习；n. 研究', TAG_BITS.zk | TAG_BITS.cet4 | TAG_BITS.oxford, 320, 5],
  },
  lemmas: {
    mitigated: 'mitigate',
    mitigating: 'mitigate',
    studied: 'study',
  },
};

describe('DictionaryEngine', () => {
  const engine = new DictionaryEngine(MOCK_DICT);

  it('lemmatizes inflected words via lookup table and suffix rules', () => {
    expect(engine.lemmatize('mitigated')).toBe('mitigate');
    expect(engine.lemmatize('Mitigating')).toBe('mitigate');
    expect(engine.lemmatize('studied')).toBe('study');
    expect(engine.lemmatize('apples')).toBe('apple');
    expect(engine.lemmatize('Nvidia')).toBeNull(); // OOV proper noun silently ignored
  });

  it('filters by level preset and respects personal known words', () => {
    const cues = [
      {
        id: 0,
        startMs: 1000,
        endMs: 4500,
        text: 'We studied apples and mitigated ubiquitous risks with resilience.',
      },
    ];
    const settings: UserSettings = { ...DEFAULT_SETTINGS, filterMode: 'level', levelPreset: 'cet4' };
    const { items, timeline } = engine.extractVocabulary(cues, settings, new Set(['resilience']));

    const lemmas = items.map((i) => i.lemma);
    expect(lemmas).toContain('mitigate');
    expect(lemmas).toContain('ubiquitous');
    expect(lemmas).not.toContain('apple'); // basic word filtered
    expect(lemmas).not.toContain('study'); // basic word filtered
    expect(lemmas).not.toContain('resilience'); // in knownWords
    expect(timeline.length).toBe(2);
    expect(timeline[0]?.surface).toBe('mitigated');
  });

  it('filters strictly by selected exam wordlists and respects basic-word exclusion', () => {
    const cues = [
      {
        id: 0,
        startMs: 0,
        endMs: 5000,
        text: 'Apple and study alongside ephemeral resilience can mitigate ubiquitous challenges.',
      },
    ];
    const baseSettings: UserSettings = {
      ...DEFAULT_SETTINGS,
      filterMode: 'wordlist',
      targetWordlists: ['ielts', 'cet4'],
      wordlistExcludeLevel: 'none',
    };
    const allItems = engine.extractVocabulary(cues, baseSettings, new Set()).items;
    expect(allItems.map((i) => i.lemma).sort()).toEqual(['mitigate', 'resilience', 'study']);

    const excludedGk = engine.extractVocabulary(
      cues,
      { ...baseSettings, wordlistExcludeLevel: 'gk' },
      new Set(),
    ).items;
    expect(excludedGk.map((i) => i.lemma).sort()).toEqual(['mitigate', 'resilience']); // study excluded via zk/freq
  });
});

describe('SubtitleParser', () => {
  it('merges split manual captions into readable sentences', () => {
    const cues = parseYouTubeJson3(
      {
        events: [
          { tStartMs: 1000, dDurationMs: 1800, segs: [{ utf8: 'This technology is' }] },
          { tStartMs: 2900, dDurationMs: 2000, segs: [{ utf8: 'becoming ubiquitous today.' }] },
          { tStartMs: 5500, dDurationMs: 2000, segs: [{ utf8: '[Music] Next sentence.' }] },
        ],
      },
      false,
    );
    expect(cues).toHaveLength(2);
    expect(cues[0]?.text).toBe('This technology is becoming ubiquitous today.');
    expect(cues[1]?.text).toBe('Next sentence.');
  });

  it('parses ASR word-level rolling captions with accurate timestamps', () => {
    const cues = parseYouTubeJson3(
      {
        events: [
          {
            tStartMs: 10000,
            dDurationMs: 3000,
            segs: [
              { utf8: 'we', tOffsetMs: 0 },
              { utf8: ' must', tOffsetMs: 300 },
              { utf8: ' mitigate', tOffsetMs: 700 },
              { utf8: ' risk', tOffsetMs: 1200 },
            ],
          },
          {
            tStartMs: 14500,
            dDurationMs: 2000,
            segs: [{ utf8: 'ephemeral', tOffsetMs: 100 }],
          },
        ],
      },
      true,
    );
    expect(cues).toHaveLength(2); // split on pause > 900ms
    const mitigateWord = cues[0]?.words?.find((w) => w.text === 'mitigate');
    expect(mitigateWord?.startMs).toBe(10700);
    expect(cues[1]?.words?.[0]?.startMs).toBe(14600);
  });

  it('parses XML timedtext fallback cleanly', () => {
    const xml = `<transcript><text start="1.5" dur="2.0">It&#39;s ephemeral.</text><text start="4.0" dur="2.0">Great &amp; resilient.</text></transcript>`;
    const cues = parseYouTubeXml(xml);
    expect(cues).toHaveLength(2);
    expect(cues[0]?.text).toBe("It's ephemeral.");
    expect(cues[1]?.text).toBe('Great & resilient.');
  });
});

describe('Bundled ECDICT Integration', () => {
  it('loads ecdict.compact.json.gz and accurately extracts advanced words from real sentences', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const gzPath = path.resolve(here, '../../public/data/ecdict.compact.json.gz');
    const raw = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf-8');
    const payload = JSON.parse(raw) as CompactDictPayload;
    const realEngine = new DictionaryEngine(payload);

    expect(realEngine.stats.wordCount).toBeGreaterThan(30000);
    expect(realEngine.stats.lemmaCount).toBeGreaterThan(30000);

    const cues = [
      {
        id: 0,
        startMs: 1000,
        endMs: 6000,
        text: 'Nvidia engineers mitigated ubiquitous latency bottlenecks while preserving pragmatic architectural resilience.',
      },
    ];
    const { items } = realEngine.extractVocabulary(
      cues,
      { ...DEFAULT_SETTINGS, filterMode: 'level', levelPreset: 'cet4' },
      new Set(),
    );
    const lemmas = items.map((i) => i.lemma);
    expect(lemmas).toContain('mitigate');
    expect(lemmas).toContain('ubiquitous');
    expect(lemmas).toContain('pragmatic');
    expect(lemmas).not.toContain('nvidia'); // proper noun filtered
    expect(lemmas).not.toContain('engineer'); // basic word filtered

    // Verify CET-6 wordlist excludes basic overlapping words (action, advice, afford, video) under default gk / cet4 exclusion
    const cet6Cues = [
      {
        id: 0,
        startMs: 0,
        endMs: 5000,
        text: 'This video gives advice and action we can afford despite bizarre blunders and acclaim.',
      },
    ];
    const cet6Clean = realEngine
      .extractVocabulary(
        cet6Cues,
        {
          ...DEFAULT_SETTINGS,
          filterMode: 'wordlist',
          targetWordlists: ['cet6'],
          wordlistExcludeLevel: 'cet4',
        },
        new Set(),
      )
      .items.map((i) => i.lemma);

    expect(cet6Clean).toContain('bizarre');
    // The 2016 list marks acclaim as CET-6 and bias as CET-4. Biased has no independent star.
    expect(cet6Clean).toContain('acclaim');
    expect(cet6Clean).toContain('blunder');
    expect(cet6Clean).not.toContain('video');
    expect(cet6Clean).not.toContain('advice');
    expect(cet6Clean).not.toContain('action');
    expect(cet6Clean).not.toContain('afford');
  });
});

describe('Multi-video SavedWord Encounters', () => {
  const engine = new DictionaryEngine(MOCK_DICT);

  it('migrates legacy single-source records and merges distinct video encounters idempotently', () => {
    const legacy = normalizeSavedWordRecord({
      lemma: 'Mitigate',
      phonetic: 'ˈmɪtɪɡeɪt',
      translation: 'v. 减轻，缓和',
      tags: ['ielts', 'toefl'],
      sentence: 'Video A mitigates latency.',
      videoId: 'vidA',
      videoTitle: 'Video A',
      timestampSec: 42,
      savedAt: 1000,
    });

    expect(legacy.lemma).toBe('mitigate');
    expect(legacy.contexts).toHaveLength(1);
    expect(legacy.encounterCount).toBe(1);

    // Re-encountering in the SAME video should NOT increment or duplicate
    const sameRes = mergeSavedWordEncounters(
      [legacy],
      [
        {
          lemma: 'mitigate',
          videoId: 'vidA',
          videoTitle: 'Video A',
          sentence: 'Video A mitigates latency again.',
          timestampSec: 99,
        },
      ],
      2000,
    );
    expect(sameRes.changed).toBe(false);
    expect(sameRes.updatedCount).toBe(0);

    // Encountering in a NEW video should prepend context and increment encounterCount
    const newRes = mergeSavedWordEncounters(
      [legacy],
      [
        {
          lemma: 'mitigate',
          videoId: 'vidB',
          videoTitle: 'Video B',
          sentence: 'Video B explains how to mitigate risk.',
          timestampSec: 120,
        },
      ],
      3000,
    );
    expect(newRes.changed).toBe(true);
    expect(newRes.updatedCount).toBe(1);
    const updated = newRes.list[0]!;
    expect(updated.encounterCount).toBe(2);
    expect(updated.contexts).toHaveLength(2);
    expect(updated.contexts[0]?.videoId).toBe('vidB');
    expect(updated.contexts[1]?.videoId).toBe('vidA');

    // pickPrimaryContext respects preferredVideoId when filtering by video
    expect(pickPrimaryContext(updated, 'vidA')?.sentence).toBe('Video A mitigates latency.');
    expect(pickPrimaryContext(updated)?.videoId).toBe('vidB');
  });

  it('finds saved word matches in cues regardless of difficulty filter', () => {
    const matches = engine.findSavedWordMatches(
      [
        { id: 0, startMs: 2500, endMs: 5000, text: 'They mitigated the risk early.' },
        { id: 1, startMs: 8000, endMs: 10000, text: 'Mitigating it again.' },
      ],
      new Set(['mitigate', 'ephemeral']),
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]?.lemma).toBe('mitigate');
    expect(matches[0]?.cueStartMs).toBe(2500);
    expect(matches[0]!.startMs).toBeGreaterThan(2500);
    expect(matches[0]!.startMs).toBeLessThan(5000);
    expect(matches[0]?.surface).toBe('mitigated');
  });
});
