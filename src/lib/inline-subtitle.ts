import { lookupAIExplanation } from './ai';
import type { DictionaryEngine } from './dictionary';
import type {
  AIWordExplanation,
  CaptionCue,
  DictEntry,
  UserSettings,
} from './types';

const TOKEN_RE = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

// Strips leading domain brackets like "[计]" and POS prefixes like "vt.", "vt.vi.", "adj.", "n.&v."
const LEADING_META_RE =
  /^(?:\[[^\]]{1,10}\]\s*|(?:(?:n|v|vt|vi|a|adj|adv|prep|conj|pron|int|num|art|aux|abbr|pl|pref|suff)\.(?:\s*[&/]\s*)?)+(?:\s+|$))+/i;

const PAREN_NOTE_RE = /\([^)]*\)|（[^）]*）/g;

export type InlineCueSegment =
  | { type: 'text'; text: string }
  | {
      type: 'word';
      text: string;
      lemma: string | null;
      entry: DictEntry | null;
      isTarget: boolean;
      /** True for the first occurrence of a target lemma within a single cue */
      showGloss: boolean;
      shortGloss?: string;
      aiExplanation?: AIWordExplanation;
    };

/**
 * Extract a super-compact Chinese gloss (typically 2-7 chars) suitable for inline Ruby / bracket display
 * without breaking English sentence flow. Full meanings remain available in the hover card.
 */
export function extractShortGloss(
  translation: string,
  aiMeaning?: string,
  maxLen = 7,
): string {
  const source = (aiMeaning?.trim() || translation?.trim() || '').replace(/\r?\n/g, '；');
  if (!source) return '';

  // Split by major clause delimiters (multiple POS lines) and pick the first usable clause
  const clauses = source
    .split(/[;；]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  let primaryClause = clauses[0] ?? source;
  // Prefer a non-domain-tagged clause if the first one is purely "[领域] ..." and another exists
  if (primaryClause.startsWith('[') && clauses.length > 1) {
    const plain = clauses.find((c) => !c.startsWith('['));
    if (plain) primaryClause = plain;
  }

  let cleaned = primaryClause.replace(LEADING_META_RE, '').trim();
  if (!cleaned) cleaned = primaryClause;

  // Strip parenthetical clarifications like "(使)" or "（痛苦、风险等）" when text remains
  const withoutParens = cleaned.replace(PAREN_NOTE_RE, '').replace(/\s+/g, ' ').trim();
  if (withoutParens) {
    cleaned = withoutParens;
  }

  // Split synonym list and pick 1 (or 2 very short) core senses
  const parts = cleaned
    .split(/[,，、/]+/)
    .map((p) => p.replace(/^[·\-\s]+|[·\-\s。.]+$/g, '').trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
  }

  let result = parts[0]!;
  // If first sense is very short (e.g. 1-2 chars like "瞬" or "温和"), pair with 2nd sense if it fits cleanly
  if (result.length <= 2 && parts.length > 1) {
    const second = parts[1]!;
    if (result.length + 1 + second.length <= maxLen) {
      result = `${result}·${second}`;
    }
  }

  if (result.length > maxLen) {
    result = `${result.slice(0, maxLen - 1)}…`;
  }
  return result;
}

/**
 * Find the currently active subtitle cue at `currentTimeMs` via binary search.
 * Holds the preceding cue across tiny inter-cue gaps (<= 160ms) to avoid 1-frame flicker.
 */
export function findActiveCue(
  cues: CaptionCue[],
  currentTimeMs: number,
  gapBridgeMs = 160,
): CaptionCue | null {
  const n = cues.length;
  if (n === 0) return null;

  // Binary search for the rightmost cue with startMs <= currentTimeMs
  let lo = 0;
  let hi = n - 1;
  let idx = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const cue = cues[mid]!;
    if (cue.startMs <= currentTimeMs) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (idx < 0) return null;

  const candidate = cues[idx]!;
  if (currentTimeMs <= candidate.endMs) {
    return candidate;
  }

  // Bridge tiny gaps between back-to-back cues so the subtitle bar does not blink
  const next = cues[idx + 1];
  if (next && next.startMs - candidate.endMs <= gapBridgeMs && currentTimeMs < next.startMs) {
    return candidate;
  }

  return null;
}

/**
 * Tokenize a single subtitle cue and attach offline/AI inline annotations to target unfamiliar words.
 */
export function annotateCueText(
  text: string,
  dictEngine: DictionaryEngine | null,
  settings: UserSettings,
  knownWords: Set<string>,
  aiMap: Record<string, AIWordExplanation>,
): InlineCueSegment[] {
  if (!text) return [];
  if (!dictEngine) return [{ type: 'text', text }];

  const segments: InlineCueSegment[] = [];
  const seenTargetLemmas = new Set<string>();
  const re = new RegExp(TOKEN_RE.source, 'g');
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }

    const raw = match[0];
    const lemma = dictEngine.lemmatize(raw);
    const entry = lemma ? dictEngine.getEntry(lemma) : null;
    const isTarget = Boolean(entry && dictEngine.isTargetWord(entry, settings, knownWords));
    const aiExplanation = lemma
      ? lookupAIExplanation(aiMap, { lemma, surface: raw, sentence: text })
      : undefined;

    let showGloss = false;
    let shortGloss: string | undefined;
    if (isTarget && lemma && entry) {
      showGloss = !seenTargetLemmas.has(lemma);
      seenTargetLemmas.add(lemma);
      shortGloss = extractShortGloss(entry.translation, aiExplanation?.meaning);
    }

    segments.push({
      type: 'word',
      text: raw,
      lemma,
      entry,
      isTarget,
      showGloss,
      shortGloss,
      aiExplanation,
    });

    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', text }];
}
