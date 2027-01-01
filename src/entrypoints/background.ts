import { registerStorage } from '../lib/storage';
import { registerLearning } from '../lib/learning';
import { browser } from 'wxt/browser';
import { initExtensionLogging } from '../lib/log-store';
import { createLogger } from '../lib/logger';
import {
  buildVideoTimestampUrl,
  extractBilibiliVideoId,
  parseBilibiliVideoId,
} from '../lib/video-url';
import type { AIConfig } from '../lib/types';

const logger = createLogger('background');

interface FetchAudioMsg {
  type: 'TUBELEX_FETCH_AUDIO';
  word: string;
  accent: 'us' | 'uk';
}

interface AIExplainMsg {
  type: 'TUBELEX_AI_EXPLAIN';
  aiConfig: AIConfig;
  items: Array<{
    lemma: string;
    surface: string;
    sentence: string;
    fallbackMeaning: string;
  }>;
}

interface OpenOptionsMsg {
  type: 'TUBELEX_OPEN_OPTIONS';
  tab?: string;
}

interface ClipMsg { type: 'TUBELEX_PLAY_CLIP'; videoId: string; startMs: number; endMs: number; rate: number; repeat: number }
type RuntimeMsg = FetchAudioMsg | AIExplainMsg | OpenOptionsMsg | ClipMsg;

async function playClip(msg: ClipMsg) {
  if (!Number.isFinite(msg.startMs) || !Number.isFinite(msg.endMs)) return { ok: false };
  const bili = parseBilibiliVideoId(msg.videoId);
  const isYouTube = /^[a-zA-Z0-9_-]+$/.test(msg.videoId);
  if (!bili && !isYouTube) return { ok: false };

  const queryPattern = bili ? 'https://www.bilibili.com/video/*' : 'https://www.youtube.com/watch*';
  const tabs = await browser.tabs.query({ url: queryPattern });
  const found = tabs.find((t) => {
    if (!t.url) return false;
    try {
      return bili
        ? extractBilibiliVideoId(t.url) === msg.videoId
        : new URL(t.url).searchParams.get('v') === msg.videoId;
    } catch {
      return false;
    }
  });
  if (found?.id !== undefined) {
    const reply = await browser.tabs.sendMessage(found.id, msg).catch(() => null);
    if (reply?.ok) return reply;
  }

  const baseUrl = buildVideoTimestampUrl(msg.videoId, Math.max(0, Math.floor(msg.startMs / 1000)));
  const url = new URL(baseUrl);
  url.hash = 'tubelex=' + [msg.startMs, msg.endMs, msg.rate || 1, msg.repeat || 1].join(',');
  await browser.tabs.create({ url: url.href, active: true });
  return { ok: true };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function handleFetchAudio(word: string, accent: 'us' | 'uk') {
  // Primary: Youdao dictionary natural pronunciation (type=2 US, type=1 UK)
  const youdaoType = accent === 'uk' ? 1 : 2;
  const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${youdaoType}`;

  try {
    const resp = await fetch(url);
    if (resp.ok) {
      const contentType = resp.headers.get('content-type') || 'audio/mpeg';
      const buf = await resp.arrayBuffer();
      if (buf.byteLength > 800) {
        return {
          ok: true,
          base64: arrayBufferToBase64(buf),
          mimeType: contentType,
        };
      }
    }
  } catch (err) {
    logger.debug('Youdao audio fetch failed, trying dictionaryapi.dev fallback', { word, accent, err });
  }

  // Fallback: dictionaryapi.dev phonetic audio URL
  try {
    const dictResp = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    );
    if (dictResp.ok) {
      const entries = (await dictResp.json()) as any[];
      const phonetics: Array<{ audio?: string }> = entries?.[0]?.phonetics || [];
      const preferredAudio =
        phonetics.find((p) => p.audio && p.audio.includes(`-${accent}`))?.audio ||
        phonetics.find((p) => p.audio && p.audio.length > 0)?.audio;
      if (preferredAudio) {
        const audioResp = await fetch(preferredAudio);
        if (audioResp.ok) {
          const buf = await audioResp.arrayBuffer();
          if (buf.byteLength > 800) {
            return {
              ok: true,
              base64: arrayBufferToBase64(buf),
              mimeType: audioResp.headers.get('content-type') || 'audio/mpeg',
            };
          }
        }
      }
    }
  } catch (err) {
    logger.debug('Fallback audio API failed, client will use Web Speech TTS', { word, accent, err });
  }

  return { ok: false };
}

async function handleAIExplain(msg: AIExplainMsg) {
  const { aiConfig, items } = msg;
  const endpoint = `${aiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  let endpointHost = aiConfig.baseUrl;
  try {
    endpointHost = new URL(endpoint).host;
  } catch {
    // keep raw baseUrl
  }
  logger.info('Sending AI explanation batch', {
    host: endpointHost,
    model: aiConfig.model.trim(),
    wordCount: items.length,
  });

  const promptLines = items.map(
    (item, idx) =>
      `${idx + 1}. lemma="${item.lemma}", surface="${item.surface}", sentence="${item.sentence.replace(/"/g, "'")}"`,
  );

  const systemPrompt = [
    'You are an expert English-to-Chinese vocabulary tutor.',
    'For each English word or multi-word expression and its exact subtitle sentence, provide ONLY the most accurate, concise Chinese meaning in that specific context (with brief POS like "v. 缓解" or "adj. 无处不在的", max 18 Chinese chars), plus an optional short nuance note (<= 22 Chinese chars, omit if unnecessary).',
    'Return STRICT JSON ONLY as an object mapping each lowercase lemma to {"meaning": "...", "note": "..."} with no markdown fences.',
  ].join(' ');

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: aiConfig.model.trim(),
        temperature: 0.2,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: promptLines.join('\n') },
        ],
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      logger.warn('AI API returned non-OK status', {
        host: endpointHost,
        status: resp.status,
      });
      return {
        ok: false,
        error: `AI 接口错误 (${resp.status}): ${errText.slice(0, 160) || resp.statusText}`,
      };
    }

    const json = (await resp.json()) as any;
    const rawContent: string = json?.choices?.[0]?.message?.content ?? '';
    const cleaned = rawContent
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    const parsed = JSON.parse(cleaned) as Record<string, { meaning: string; note?: string }>;
    logger.info('AI explanation batch succeeded', {
      host: endpointHost,
      resolvedCount: Object.keys(parsed).length,
    });
    return { ok: true, data: parsed };
  } catch (err) {
    logger.error('AI explanation request/parse failed', { host: endpointHost, err });
    return {
      ok: false,
      error: err instanceof Error ? err.message : '解析 AI 响应失败',
    };
  }
}

export default defineBackground(() => {
  void initExtensionLogging('background');
  registerStorage();
  registerLearning();
  browser.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const msg = message as RuntimeMsg | undefined;
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'TUBELEX_PLAY_CLIP') {
      playClip(msg).then(sendResponse).catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (msg.type === 'TUBELEX_FETCH_AUDIO') {
      handleFetchAudio(msg.word, msg.accent)
        .then(sendResponse)
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (msg.type === 'TUBELEX_AI_EXPLAIN') {
      handleAIExplain(msg)
        .then(sendResponse)
        .catch((err) =>
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
        );
      return true;
    }

    if (msg.type === 'TUBELEX_OPEN_OPTIONS') {
      const url = msg.tab
        ? browser.runtime.getURL('/options.html') + '#' + msg.tab
        : browser.runtime.getURL('/options.html');
      browser.tabs.create({ url }).catch(() => {
        browser.runtime.openOptionsPage();
      });
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
});
