import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { DictionaryEngine } from '../dictionary';
import type { CompactDictPayload, ExamTag } from '../types';

// Short excerpts from NASA SVS English captions. Only the selected surface
// forms below are scored. These small regression checks do not estimate the
// precision or recall of arbitrary videos or independently certify exam lists.
const excerpts = [
  // https://svs.gsfc.nasa.gov/10504/ from 00:28.780
  'in the ocean water, but collectively, that salinity plays a role in the ocean',
  'play a role in the processes that affect weather, climate',
  // https://svs.gsfc.nasa.gov/14475/ at 00:39.906
  "NASA's citizen science projects are collaborations between scientists and interested members of the public.",
  // https://svs.gsfc.nasa.gov/11897/ at 00:44.530
  'This technique allows scientists to measure temperature, velocity, and density of the solar material',
  // https://svs.gsfc.nasa.gov/11003/ at 00:48.670
  'elements in its upper atmosphere, hydrogen, oxygen',
];
// Use synthetic spacing between unrelated extracts, never splice across clips.
const cues = excerpts.map((text, id) => ({ id, text, startMs: id * 10000, endMs: id * 10000 + 5000 }));
const labels: [string, string, ExamTag[]][] = [
  ['salinity', 'salinity', ['toefl']],
  ['processes', 'process', ['cet4', 'cet6', 'ky', 'toefl', 'ielts']],
  ['affect', 'affect', ['cet4', 'cet6', 'ky', 'toefl', 'ielts']],
  ['weather', 'weather', ['cet4', 'cet6', 'toefl', 'ielts', 'gre']],
  ['climate', 'climate', ['cet4', 'cet6', 'ky', 'toefl', 'ielts']],
  ['projects', 'project', ['cet4', 'cet6', 'ky', 'toefl', 'ielts']],
  ['collaborations', 'collaboration', ['cet4', 'cet6', 'toefl', 'ielts']],
  ['scientists', 'scientist', ['cet4', 'cet6', 'ky', 'ielts']],
  ['velocity', 'velocity', ['cet6', 'ky', 'toefl', 'ielts', 'gre']],
  ['density', 'density', ['cet4', 'cet6', 'ky', 'toefl']],
  ['solar', 'solar', ['cet4', 'cet6', 'ky', 'toefl', 'ielts']],
  ['atmosphere', 'atmosphere', ['cet4', 'cet6', 'ky', 'toefl']],
  ['hydrogen', 'hydrogen', ['cet4', 'cet6', 'ky', 'toefl', 'ielts']],
  ['oxygen', 'oxygen', ['cet4', 'cet6', 'ky', 'toefl']],
];
const surfaces = new Set(labels.map(([word]) => word));
const gz = readFileSync(new URL('../../public/data/ecdict.compact.json.gz', import.meta.url));
const engine = new DictionaryEngine(JSON.parse(gunzipSync(gz).toString()) as CompactDictPayload);

describe('Real caption regression, selected NASA SVS caption targets', () => {
  const exams: ExamTag[] = ['cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre'];
  it.each(exams)('checks both missing and unexpected terms for %s', exam => {
    const { allItems } = engine.extractVocabulary(cues, {
      ...DEFAULT_SETTINGS, filterMode: 'wordlist', targetWordlists: [exam], cet6Only: false,
    }, new Set());
    const actual = allItems.filter(i => surfaces.has(i.sampleSurface)).map(i => [i.sampleSurface, i.lemma]);
    const expected = labels.filter(([, , tags]) => tags.includes(exam)).map(([s, lemma]) => [s, lemma]);
    expect(actual.sort()).toEqual(expected.sort());
  });

  it('preserves the two spoken forms as one expression without introducing extra phrases', () => {
    const { allTimeline } = engine.extractVocabulary(cues, DEFAULT_SETTINGS, new Set());
    expect(allTimeline.filter(o => o.lemma.includes(' ')).map(o => [o.surface, o.lemma])).toEqual([
      ['plays a role in', 'play a role in'],
      ['play a role in', 'play a role in'],
    ]);
  });
});
