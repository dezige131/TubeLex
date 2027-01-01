import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, TAG_BITS } from '../constants';
import { DictionaryEngine } from '../dictionary';
import { splitHighlightedSentence } from '../format';
import { PHRASES } from '../phrase-data';
import { parseYouTubeJson3, parseYouTubeXml } from '../subtitle-parser';
import type { CaptionCue, CompactDictPayload, WordOccurrence } from '../types';

const data: CompactDictPayload = {
  version: 2,
  stats: { wordCount: 8, lemmaCount: 2 },
  words: {
    risk: ['', '风险', TAG_BITS.cet4 | TAG_BITS.cet6 | TAG_BITS.gk, 100, 5],
    mitigate: ['', '缓和', TAG_BITS.cet6, 9600, 1],
    figure: ['', '数字', TAG_BITS.cet6, 9200, 2],
    colour: ['', '颜色', TAG_BITS.ielts, 9900, 2],
    don: ['', '西班牙贵族', 0, 0, 0],
    haven: ['', '避难所', TAG_BITS.ielts, 0, 0],
    'hands-on': ['', '亲身实践的', TAG_BITS.toefl, 0, 0],
    canadian: ['', '加拿大人', TAG_BITS.ielts, 0, 0],
  },
  lemmas: { risks: 'risk', figured: 'figure' },
  aliases: { color: 'colour' },
  proper: { canadian: 'Canadian' },
  cet6Only: ['mitigate', 'figure'],
};
const engine = new DictionaryEngine(data);

const lines = (...texts: string[]): CaptionCue[] => texts.map((text, id) => ({
  text, id, startMs: id * 2000, endMs: id * 2000 + 1800,
}));
const scan = (cues: CaptionCue[], known: string[] = []) =>
  engine.extractVocabulary(cues, DEFAULT_SETTINGS, new Set(known));
const hit = (text: string) => scan(lines(text)).timeline.find(o => o.lemma.includes(' '));
function hide(o: WordOccurrence) {
  return splitHighlightedSentence(o.sentence, o.surface, o.lemma, o.spans)
    .map(s => s.highlighted ? '_' : s.text).join('');
}

describe('Short expressions and sentence coordinates', () => {
  it('recognizes every curated expression as a distinct, fully maskable phrase', () => {
    expect(new Set(PHRASES.map(([lemma]) => lemma)).size).toBe(500);
    for (const [lemma] of PHRASES) {
      const occurrence = hit(lemma + '.');
      expect(occurrence?.lemma, lemma).toBe(lemma);
      expect(hide(occurrence!), lemma).toBe('_.');
    }
  });

  it('inflects regular and irregular heads, preserves the actual spoken form', () => {
    expect(hit('We figured out the answer.')?.lemma).toBe('figure out');
    expect(hit('Figuring out the cost.')?.lemma).toBe('figure out');
    expect(hit('They ran out of ideas.')?.lemma).toBe('run out of');
    expect(hit('She gave it up.')?.lemma).toBe('give up');
    expect(hit('We tried them on.')?.lemma).toBe('try on');
    expect(hit('They were putting it off.')?.lemma).toBe('put off');
    expect(hit('We took this into account.')?.lemma).toBe('take into account');
    expect(hit('He took it for granted.')?.lemma).toBe('take for granted');
    expect(hit('She has access to it.')?.lemma).toBe('have access to');
    expect(hit('I looked forward to it.')?.surface).toBe('looked forward to');
    expect(hit('That’s it!')?.lemma).toBe("that's it");
    expect(hit('The baby boomers retired.')?.lemma).toBe('baby boomer');
    expect(hit('There are human beings here.')?.lemma).toBe('human being');
    expect(hit('Space shuttles landed safely.')?.lemma).toBe('space shuttle');
  });

  it('uses separate highlights across objects and across caption boundaries', () => {
    const [occ] = scan(lines('Please turn the', 'light off.')).timeline;
    expect(occ?.lemma).toBe('turn off');
    expect(occ?.cueStartMs).toBe(0);
    expect(occ?.cueEndMs).toBe(3800);
    expect(hide(occ!)).toBe('Please _ the light _.');
    expect(hide(hit('Can you pick it up?')!)).toBe('Can you _ it _?');
    expect(hide(hit('I figured it out, then figured it out again.')!))
      .toBe('I _ it _, then figured it out again.');
  });

  it('rejects cross-sentence matches, long pauses and spurious insertions', () => {
    expect(hit('They left the figure. Out there.')).toBeUndefined();
    expect(hit('Turn, then walk off.')).toBeUndefined();
    expect(hit('Turn and walk off.')).toBeUndefined();
    expect(hit('Pick 3 up.')).toBeUndefined();
    expect(hit('Pick quickly up the hill.')).toBeUndefined();
    const cues = lines('They ran', 'out of time.');
    cues[1]!.startMs = 3100;
    expect(scan(cues).items.some(i => i.lemma === 'run out of')).toBe(false);
  });

  it('keeps longest matches and suppresses only the corresponding constituent prompt', () => {
    const found = scan(lines('They ran out of time.', 'Figure out the figure.'));
    expect(found.items.map(i => i.lemma)).not.toContain('run out');
    expect(found.timeline.map(i => i.lemma)).toEqual(['run out of', 'figure out', 'figure']);
    expect(found.allTimeline.filter(o => o.lemma === 'figure')).toHaveLength(2);
    expect(scan(lines('figure out'), ['figure', 'out']).items.map(i => i.lemma)).toEqual(['figure out']);
    expect(scan(lines('figure out'), ['figure out']).items.map(i => i.lemma)).toEqual(['figure']);
  });

  it('shares precise spans and spelling between prompt and saved context', () => {
    const cues = lines('She picked it up.');
    const [occ] = engine.findSavedWordMatches(cues, new Set(['pick up']));
    expect(occ).toEqual(scan(cues).timeline[0]);
    expect(hide(occ!)).toBe('She _ it _.');
  });
});

describe('Filtering and timing', () => {
  it('uses different scopes for recommendations and full exam matches', () => {
    const cues = lines('Risks mitigate.');
    const settings = { ...DEFAULT_SETTINGS, filterMode: 'wordlist' as const, targetWordlists: ['cet6' as const] };
    const known = new Set(['mitigate']);
    const result = engine.extractVocabulary(cues, settings, known);
    expect(result.items).toHaveLength(0);
    expect(result.allItems.map(i => i.filterReason)).toEqual(['基础词书重叠', '已掌握']);
    const only = engine.extractVocabulary(cues, { ...settings, cet6Only: true }, new Set());
    expect(only.allItems.map(i => i.lemma)).toEqual(['mitigate']);
    const all = engine.extractVocabulary(cues, { ...settings, wordlistExcludeLevel: 'none' }, new Set());
    expect(all.items.map(i => i.lemma)).toEqual(['risk', 'mitigate']);
    expect(all.items[1]!.filterReason).toBeUndefined();
  });

  it('supports contractions, possessives, proper nouns, aliases and hyphens', () => {
    const result = scan(lines("Don't don’t haven't haven't risk’s hands-on hands‑on color Canadian canadian."));
    expect(result.allTimeline.map(o => o.lemma)).toEqual(['risk', 'hands-on', 'hands-on', 'colour', 'canadian']);
    expect(engine.lemmatize('haven')).toBe('haven');
    expect(engine.lemmatize("don't")).toBeNull();
  });

  it('uses the original whole-sentence jump time for merged manual text or XML', () => {
    const manual = parseYouTubeJson3({ events: [
      { tStartMs: 0, dDurationMs: 4800, segs: [{ utf8: 'They will' }] },
      { tStartMs: 5000, dDurationMs: 1800, segs: [{ utf8: 'mitigate the risk.' }] },
    ] }, false);
    const xml = parseYouTubeXml('<text start="0" dur="4.8">They will</text><text start="5" dur="1.8">mitigate the risk.</text>');
    for (const cues of [manual, xml]) {
      expect(cues).toHaveLength(1);
      const [first] = scan(cues).timeline;
      expect(first?.startMs).toBe(1579);
      expect(hide(first!)).toBe('They will _ the risk.');
    }
  });

  it('uses the original start of a timed segment for each word inside it', () => {
    const [cue] = lines('They will mitigate risks.');
    const result = scan([{ ...cue!, words: [
      { text: 'They', startMs: 0, endMs: 950 },
      { text: 'will mitigate risks.', startMs: 950, endMs: 1800 },
    ] }]);
    expect(result.timeline[0]).toMatchObject({ lemma: 'mitigate', startMs: 950, endMs: 2150 });
    expect(result.items[0]?.firstStartMs).toBe(950);
  });

  it('respects explicit ASR times and repeated terms without losing the second occurrence', () => {
    const asr = parseYouTubeJson3({ events: [{
      tStartMs: 2000, dDurationMs: 4500, segs: [
        { utf8: 'mitigate', tOffsetMs: 300 },
        { utf8: ' or', tOffsetMs: 1100 },
        { utf8: ' mitigate', tOffsetMs: 1450 },
      ],
    }] }, true);
    const result = scan(asr);
    expect(result.timeline.map(o => o.startMs)).toEqual([2300, 3450]);
    expect(hide(result.timeline[1]!)).toBe('mitigate or _');
  });
});
