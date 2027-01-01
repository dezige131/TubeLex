import { decodeTagMask, TAG_BITS } from './constants';
import type { CaptionToken } from './caption-tokens';
import type { DictEntry } from './types';
import { PHRASES } from './phrase-data';

const CET = TAG_BITS.cet4 | TAG_BITS.cet6;
const EXAM = new Map<string, number>([
  ['according to', CET], ['ought to', CET], ['baby boom', CET], ['jet lag', CET], ['know how', CET],
  ['owing to', CET], ['baby boomer', CET], ['ice cream', TAG_BITS.zk],
  ['account for', TAG_BITS.toefl | TAG_BITS.ielts], ['bring about', TAG_BITS.ielts],
  ['in spite of', TAG_BITS.toefl], ['per capita', TAG_BITS.toefl], ['space shuttle', TAG_BITS.toefl],
]);

// Inflect just the head verb. Words such as "get" and "go" are normally
// excluded as standalone prompts and must still work in these combinations.
const IRREGULAR: Record<string, string> = {
  arise: 'arose arisen', bear: 'bore borne born', blow: 'blew blown', break: 'broke broken',
  bring: 'brought', build: 'built', burn: 'burned burnt', catch: 'caught', come: 'came',
  cut: 'cut', deal: 'dealt', do: 'did done', draw: 'drew drawn', fall: 'fell fallen',
  feel: 'felt', find: 'found', fit: 'fit fitted', get: 'got gotten', give: 'gave given',
  go: 'went gone', grow: 'grew grown', hang: 'hung', have: 'had', hear: 'heard', hold: 'held',
  keep: 'kept', know: 'knew known', lay: 'laid', lead: 'led', learn: 'learned learnt',
  leave: 'left', let: 'let', light: 'lit lighted', lose: 'lost', make: 'made',
  meet: 'met', pay: 'paid', put: 'put', run: 'ran', set: 'set', show: 'showed shown',
  shut: 'shut', speed: 'sped speeded', spell: 'spelled spelt', stand: 'stood',
  stick: 'stuck', take: 'took taken', tear: 'tore torn', tell: 'told', think: 'thought',
  throw: 'threw thrown', wake: 'woke woken', wear: 'wore worn', write: 'wrote written',
};
const DOUBLED = new Set(['cut', 'drop', 'fit', 'get', 'let', 'put', 'run', 'set', 'shut', 'sum']);
function verbForms(verb: string) {
  const stem = DOUBLED.has(verb) ? verb + verb.slice(-1) : verb;
  const third = verb === 'have' ? 'has' : /[^aeiou]y$/.test(verb) ? verb.slice(0, -1) + 'ies' :
    /(?:[sxzo]|ch|sh)$/.test(verb) ? verb + 'es' : verb + 's';
  const progressive = verb === 'die' ? 'dying' : stem.replace(/([^e])e$/, '$1') + 'ing';
  const past = IRREGULAR[verb]?.split(' ') ?? [stem.endsWith('e') ? stem + 'd' : stem.replace(/([^aeiou])y$/, '$1i') + 'ed'];
  return new Set([verb, third, progressive, ...past]);
}

interface Pattern {
  entry: DictEntry;
  tokens: string[];
  separable: boolean;
}
export const phraseEntries = new Map<string, DictEntry>();
const index = new Map<string, Pattern[]>();
const COUNTABLE = new Set(['baby boomer', 'human being', 'space shuttle']);
for (const [word, translation, kind] of PHRASES) {
  const tagMask = EXAM.get(word) ?? 0;
  const entry = { word, translation, tagMask, tags: decodeTagMask(tagMask), phonetic: '', freqRank: 0, collins: 0 };
  phraseEntries.set(word, entry);
  const tokens = word.split(' ');
  const head = tokens[0]!;
  const pattern = { entry, tokens, separable: kind === 'split' };
  for (const form of kind === 'fixed' ? [head] : verbForms(head)) {
    const list = index.get(form) ?? [];
    list.push(pattern);
    if (COUNTABLE.has(word)) list.push({ ...pattern, tokens: (word + 's').split(' ') });
    index.set(form, list);
  }
}
for (const list of index.values()) list.sort((a, b) => b.tokens.length - a.tokens.length);

const PRONOUN = /^(?:it|you|me|us|him|her|them|this|that|these|those|something|nothing|everything|anything|someone|anyone|everyone)$/;
const ARTICLE = /^(?:a|an|the|my|your|his|her|its|our|their|this|that|these|those|some|any)$/;
const INVALID_OBJECT = /^(?:i|he|she|we|they|when|if|why|how|who|and|or|but|not|is|are|was|were|will|has|had|in|out|off|up|for|on|to|of|at|with|from|as|by|so|then|now|here|there|just|never|again|right|quickly|slowly|carefully|immediately|finally|straight|directly|over|down|through|into|back)$/;

function validObject(stream: CaptionToken[], from: number, size: number) {
  const first = stream[from]!.key;
  if (size === 1 && PRONOUN.test(first)) return true;
  if (size === 1 && ARTICLE.test(first)) return false;
  if (size > 1 && !ARTICLE.test(first)) return false;
  for (let i = 0; i < size; i++) {
    const key = stream[from + i]!.key;
    if (INVALID_OBJECT.test(key) || key.includes("'")) return false;
  }
  return true;
}

/** Longest complete expression first; contiguous wins over a tie with a gap. */
export function matchPhrase(stream: CaptionToken[], pos: number) {
  const head = stream[pos]!;
  const candidates = index.get(head.key);
  if (!candidates) return;
  let best: { entry: DictEntry; parts: CaptionToken[]; end: number } | undefined;
  for (const { entry, tokens, separable } of candidates) {
    if (best && tokens.length < best.parts.length) break;
    for (let gap = 0; gap <= (separable ? 4 : 0); gap++) {
      const end = pos + tokens.length + gap;
      if (end > stream.length || stream[end - 1]!.boundary) break;
      if (stream[pos + 1 + gap]!.key !== tokens[1]) continue;
      if (gap && (!validObject(stream, pos + 1, gap) || best)) continue;
      const tail = stream.slice(pos + 1 + gap, end);
      if (tail.some((token, i) => token.key !== tokens[i + 1])) continue;
      if (stream.slice(pos + 1, end).some(t => t.boundary)) break;
      best = { entry, parts: [head, ...tail], end };
      if (!gap) return best;
    }
  }
  return best;
}
