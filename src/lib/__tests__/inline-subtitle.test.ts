import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, TAG_BITS } from '../constants';
import { DictionaryEngine } from '../dictionary';
import { annotateCueText, extractShortGloss, findActiveCue } from '../inline-subtitle';
import { mergeSettings } from '../storage';
import {
  normalizeDisplayCues,
  parseYouTubeJson3WithDisplay,
  parseYouTubeXmlWithDisplay,
} from '../subtitle-parser';
import type { CaptionCue, CompactDictPayload, UserSettings } from '../types';

const MOCK_DICT: CompactDictPayload = {
  version: 1,
  stats: { wordCount: 5, lemmaCount: 2 },
  words: {
    apple: ['ˈæpl', 'n. 苹果', TAG_BITS.zk | TAG_BITS.gk | TAG_BITS.oxford, 800, 5],
    mitigate: ['ˈmɪtɪɡeɪt', 'vt. 温和, 缓和, 减轻', TAG_BITS.toefl | TAG_BITS.ielts | TAG_BITS.gre, 9200, 2],
    ubiquitous: ['juːˈbɪkwɪtəs', 'a. 无所不在的, 到处存在的', TAG_BITS.toefl | TAG_BITS.gre, 14500, 1],
    deteriorate: ['dɪˈtɪəriəreɪt', 'v. (使)恶化', TAG_BITS.cet6 | TAG_BITS.ielts, 9800, 2],
    latency: ['ˈleɪtənsi', 'n. 潜伏, 潜在', TAG_BITS.gre, 15000, 1],
  },
  lemmas: {
    mitigated: 'mitigate',
    mitigating: 'mitigate',
  },
};

describe('extractShortGloss', () => {
  it('strips POS prefixes, domain tags, and parenthetical notes into concise glosses', () => {
    expect(extractShortGloss('a. 无所不在的, 到处存在的, 普遍存在的')).toBe('无所不在的');
    expect(extractShortGloss('vt. 温和, 缓和, 减轻')).toBe('温和·缓和');
    expect(extractShortGloss('v. (使)恶化')).toBe('恶化');
    expect(extractShortGloss('n. 潜伏, 潜在')).toBe('潜伏·潜在');
    expect(extractShortGloss('vt.vi. 细看, 仔细检查, 审查')).toBe('细看·仔细检查');
    expect(extractShortGloss('[计] v. 编译, 编辑')).toBe('编译·编辑');
    expect(extractShortGloss('n. 瓶颈')).toBe('瓶颈');
  });

  it('prefers AI contextual meaning over offline dictionary translation', () => {
    expect(extractShortGloss('vt. 温和, 缓和, 减轻', 'v. 缓解（系统延迟）')).toBe('缓解');
    expect(extractShortGloss('n. 潜伏, 潜在', 'n. 网络延迟')).toBe('网络延迟');
  });

  it('truncates unusually long single senses cleanly', () => {
    expect(extractShortGloss('n. 这是一个特别特别长的单个义项描述', undefined, 7)).toBe(
      '这是一个特别…',
    );
  });
});

describe('findActiveCue', () => {
  const cues: CaptionCue[] = [
    { id: 0, startMs: 1000, endMs: 3000, text: 'First line.' },
    { id: 1, startMs: 3100, endMs: 5000, text: 'Second line.' },
    { id: 2, startMs: 7000, endMs: 9000, text: 'Third line after pause.' },
  ];

  it('returns active cue at boundaries and bridges tiny inter-cue gaps', () => {
    expect(findActiveCue(cues, 500)).toBeNull();
    expect(findActiveCue(cues, 1000)?.id).toBe(0);
    expect(findActiveCue(cues, 2500)?.id).toBe(0);
    // 100ms gap <= 160ms bridge holds previous cue to prevent blink
    expect(findActiveCue(cues, 3050)?.id).toBe(0);
    expect(findActiveCue(cues, 3100)?.id).toBe(1);
    // 2000ms silence gap returns null
    expect(findActiveCue(cues, 5500)).toBeNull();
    expect(findActiveCue(cues, 7500)?.id).toBe(2);
    expect(findActiveCue(cues, 9500)).toBeNull();
  });
});

describe('annotateCueText', () => {
  const engine = new DictionaryEngine(MOCK_DICT);
  const settings: UserSettings = { ...DEFAULT_SETTINGS, filterMode: 'level', levelPreset: 'cet4' };

  it('preserves text fidelity, annotates inflected target words, and avoids duplicate glosses in one cue', () => {
    const sentence = 'Engineers mitigated ubiquitous latency, then mitigated it again!';
    const segs = annotateCueText(sentence, engine, settings, new Set(), {
      latency: { meaning: 'n. 延迟', updatedAt: 1 },
    });

    // Reconstructing raw text must match original subtitle character-for-character
    expect(segs.map((s) => s.text).join('')).toBe(sentence);

    const targets = segs.filter((s) => s.type === 'word' && s.isTarget);
    expect(targets).toHaveLength(4);

    // First "mitigated" shows gloss, second "mitigated" does not duplicate gloss
    expect(targets[0]).toMatchObject({
      text: 'mitigated',
      lemma: 'mitigate',
      showGloss: true,
      shortGloss: '温和·缓和',
    });
    expect(targets[1]).toMatchObject({
      text: 'ubiquitous',
      lemma: 'ubiquitous',
      showGloss: true,
      shortGloss: '无所不在的',
    });
    expect(targets[2]).toMatchObject({
      text: 'latency',
      lemma: 'latency',
      showGloss: true,
      shortGloss: '延迟',
    });
    expect(targets[3]).toMatchObject({
      text: 'mitigated',
      lemma: 'mitigate',
      showGloss: false,
    });
  });

  it('drops inline annotation immediately when a word is in knownWords', () => {
    const segs = annotateCueText(
      'Apples mitigate ubiquitous latency.',
      engine,
      settings,
      new Set(['ubiquitous']),
      {},
    );
    const targetLemmas = segs
      .filter((s) => s.type === 'word' && s.isTarget)
      .map((s) => (s.type === 'word' ? s.lemma : null));

    expect(targetLemmas).toEqual(['mitigate', 'latency']);
  });
});

describe('Display cues segmentation & settings compatibility', () => {
  it('keeps shorter unmerged displayCues for manual YouTube captions while preserving merged cues', () => {
    const { cues, displayCues } = parseYouTubeJson3WithDisplay(
      {
        events: [
          { tStartMs: 1000, dDurationMs: 2500, segs: [{ utf8: 'This architecture is' }] },
          { tStartMs: 3200, dDurationMs: 2000, segs: [{ utf8: 'becoming ubiquitous today.' }] },
        ],
      },
      false,
    );
    expect(cues).toHaveLength(1);
    expect(displayCues).toHaveLength(2);
    // Overlapping endMs (3500 > 3200) is cleanly clamped to next cue's startMs
    expect(displayCues[0]?.endMs).toBe(3200);
    expect(displayCues[1]?.startMs).toBe(3200);
  });

  it('splits ASR displayCues into shorter player-friendly lines and parses XML displayCues', () => {
    const words = Array.from({ length: 15 }, (_, i) => ({
      utf8: ` word${i}`,
      tOffsetMs: i * 250,
    }));
    const { cues, displayCues } = parseYouTubeJson3WithDisplay(
      { events: [{ tStartMs: 1000, dDurationMs: 4500, segs: words }] },
      true,
    );
    expect(cues).toHaveLength(1);
    expect(displayCues.length).toBeGreaterThanOrEqual(2);

    const xmlParsed = parseYouTubeXmlWithDisplay(
      `<transcript><text start="1.0" dur="2.0">First part of line</text><text start="3.2" dur="2.0">second part.</text></transcript>`,
    );
    expect(xmlParsed.cues).toHaveLength(1);
    expect(xmlParsed.displayCues).toHaveLength(2);
  });

  it('normalizes overlapping display cues without dropping valid lines', () => {
    const normalized = normalizeDisplayCues([
      { id: 0, startMs: 2000, endMs: 5000, text: 'Line B' },
      { id: 1, startMs: 0, endMs: 2800, text: 'Line A' },
    ]);
    expect(normalized.map((c) => c.text)).toEqual(['Line A', 'Line B']);
    expect(normalized[0]?.endMs).toBe(2000);
  });

  it('migrates legacy floatingEnabled settings cleanly into playerOverlayMode', () => {
    expect(mergeSettings({ floatingEnabled: false })).toMatchObject({
      playerOverlayMode: 'off',
      floatingEnabled: false,
      inlineStyle: 'ruby',
      inlineHideNativeCaptions: true,
    });
    expect(mergeSettings({ floatingEnabled: true })).toMatchObject({
      playerOverlayMode: 'floating',
      floatingEnabled: true,
    });
    expect(mergeSettings({ playerOverlayMode: 'inline', inlineStyle: 'bracket' })).toMatchObject({
      playerOverlayMode: 'inline',
      floatingEnabled: false,
      inlineStyle: 'bracket',
    });
  });
});
