import { browser } from 'wxt/browser';
import { getVideoAICache, setVideoAICache } from './storage';
import type { AIConfig, AIWordExplanation } from './types';

export interface AIExplainItemInput {
  lemma: string;
  surface: string;
  sentence: string;
  fallbackMeaning: string;
}

export function contextKey(item: Pick<AIExplainItemInput, 'lemma' | 'sentence' | 'surface'>): string {
  return JSON.stringify([item.lemma.toLowerCase(), item.surface, item.sentence]);
}

export function lookupAIExplanation(
  aiMap: Record<string, AIWordExplanation> | undefined,
  item: Pick<AIExplainItemInput, 'lemma' | 'sentence' | 'surface'>,
): AIWordExplanation | undefined {
  if (!aiMap) return undefined;
  return aiMap[contextKey(item)] ?? aiMap[item.lemma.toLowerCase()];
}

export function isAIConfigured(ai: AIConfig): boolean {
  return Boolean(ai.enabled && ai.baseUrl.trim() && ai.apiKey.trim() && ai.model.trim());
}

/**
 * Request contextual Chinese definitions for a batch of words in a video,
 * using per-videoId local cache to avoid redundant API spend.
 */
export async function explainWordsWithAI(
  videoId: string,
  items: AIExplainItemInput[],
  aiConfig: AIConfig,
): Promise<Record<string, AIWordExplanation>> {
  if (!isAIConfigured(aiConfig)) {
    throw new Error('请先在插件设置页开启并填写 AI API Key 与模型配置');
  }

  const cached = await getVideoAICache(videoId);
  const missing = items.filter((item) => !cached[contextKey(item)]);

  if (missing.length === 0) {
    return cached;
  }

  // Chunk into batches of 25 words to keep latency crisp and JSON output reliable
  const mergedResults: Record<string, AIWordExplanation> = { ...cached };
  const batchSize = 25;

  for (let i = 0; i < missing.length; i += batchSize) {
    const slice = missing.slice(i, i + batchSize);
    const resp = (await browser.runtime.sendMessage({
      type: 'TUBELEX_AI_EXPLAIN',
      aiConfig,
      items: slice,
    })) as
      | { ok: true; data: Record<string, { meaning: string; note?: string }> }
      | { ok: false; error: string }
      | undefined;

    if (!resp || !resp.ok) {
      throw new Error(resp?.error || 'AI 语境解析请求失败');
    }

    const now = Date.now();
    const batchRecords: Record<string, AIWordExplanation> = {};
    for (const [lemma, val] of Object.entries(resp.data)) {
      const target = slice.find((item) => item.lemma.toLowerCase() === lemma.toLowerCase());
      if (!target) continue;
      const key = contextKey(target);
      if (val?.meaning) {
        const record: AIWordExplanation = {
          meaning: val.meaning.trim(),
          note: val.note?.trim() || undefined,
          updatedAt: now,
        };
        batchRecords[key] = record;
        mergedResults[key] = record;
      }
    }

    if (Object.keys(batchRecords).length > 0) {
      await setVideoAICache(videoId, batchRecords);
    }
  }

  return mergedResults;
}

export async function testAIConnection(aiConfig: AIConfig): Promise<string> {
  const resp = (await browser.runtime.sendMessage({
    type: 'TUBELEX_AI_EXPLAIN',
    aiConfig,
    items: [
      {
        lemma: 'mitigate',
        surface: 'mitigate',
        sentence: 'We need to mitigate the latency in streaming audio.',
        fallbackMeaning: 'vt. 缓和, 减轻',
      },
    ],
  })) as
    | { ok: true; data: Record<string, { meaning: string; note?: string }> }
    | { ok: false; error: string }
    | undefined;

  if (!resp || !resp.ok) {
    throw new Error(resp?.error || '连接失败');
  }
  const sample = resp.data?.mitigate?.meaning || '已收到有效响应';
  return `连接成功！测试词 mitigate 语境释义：${sample}`;
}
