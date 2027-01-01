import { browser } from 'wxt/browser';
import { createLogger } from './logger';
import type { AccentType } from './types';

const logger = createLogger('audio');
const blobUrlCache = new Map<string, string>();
let activeAudio: HTMLAudioElement | null = null;

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

function speakWithWebSpeech(word: string, accent: AccentType): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(word);
      const targetLang = accent === 'uk' ? 'en-GB' : 'en-US';
      utter.lang = targetLang;
      utter.rate = 0.96;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (preferred) utter.voice = preferred;

      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      window.speechSynthesis.speak(utter);
    } catch {
      resolve();
    }
  });
}

/**
 * Play natural pronunciation audio via background proxy (avoids page CSP/CORS restrictions),
 * with seamless fallback to Web Speech API TTS if offline or unavailable.
 */
export async function playPronunciation(word: string, accent: AccentType = 'us'): Promise<void> {
  const cleanWord = word.trim().toLowerCase();
  if (!cleanWord) return;

  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }

  const cacheKey = `${accent}:${cleanWord}`;
  let blobUrl = blobUrlCache.get(cacheKey);

  if (!blobUrl) {
    try {
      const resp = (await browser.runtime.sendMessage({
        type: 'TUBELEX_FETCH_AUDIO',
        word: cleanWord,
        accent,
      })) as { ok: boolean; base64?: string; mimeType?: string } | undefined;

      if (resp?.ok && resp.base64) {
        blobUrl = base64ToBlobUrl(resp.base64, resp.mimeType || 'audio/mpeg');
        // Keep cache bounded
        if (blobUrlCache.size > 200) {
          const firstKey = blobUrlCache.keys().next().value;
          if (firstKey) {
            const oldUrl = blobUrlCache.get(firstKey);
            if (oldUrl) URL.revokeObjectURL(oldUrl);
            blobUrlCache.delete(firstKey);
          }
        }
        blobUrlCache.set(cacheKey, blobUrl);
      }
    } catch (err) {
      logger.debug('Background audio proxy failed, falling back to TTS', { word: cleanWord, err });
    }
  }

  if (blobUrl) {
    try {
      const audio = new Audio(blobUrl);
      activeAudio = audio;
      await audio.play();
      return;
    } catch (err) {
      logger.debug('Audio playback blocked/failed, falling back to TTS', { word: cleanWord, err });
    }
  }

  await speakWithWebSpeech(cleanWord, accent);
}
