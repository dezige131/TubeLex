/**
 * Runs in YouTube's MAIN world (injected by youtube.content.tsx).
 * Responsibilities:
 * 1) Passively intercept YouTube's own /api/timedtext requests (automatically carries valid POToken/cookies).
 * 2) Read movie_player.getPlayerResponse() / ytInitialPlayerResponse for English caption tracks.
 * 3) Fetch manual English captions first, falling back to ASR auto-generated English captions.
 * 4) If direct fetch is blocked/empty due to POToken, transparently trigger the player caption track
 *    to capture the authenticated timedtext payload and immediately restore previous CC state.
 */

interface CaptionTrackMeta {
  baseUrl: string;
  languageCode: string;
  kind?: string;
  vssId?: string;
  name?: { simpleText?: string; runs?: { text: string }[] };
}

interface CapturedTrackPayload {
  videoId: string;
  lang: string;
  kind: string;
  format: 'json3' | 'xml';
  body: string;
  capturedAt: number;
}

interface YouTubePlayerEl extends HTMLElement {
  getPlayerResponse?: () => any;
  getVideoData?: () => { video_id?: string; title?: string };
  loadModule?: (name: string) => void;
  getOption?: (module: string, option: string) => any;
  setOption?: (module: string, option: string, value: any) => void;
}

declare global {
  interface Window {
    __TUBELEX_BRIDGE_LOADED__?: boolean;
    ytInitialPlayerResponse?: any;
  }
}

export default defineUnlistedScript(() => {
  if (window.__TUBELEX_BRIDGE_LOADED__) return;
  window.__TUBELEX_BRIDGE_LOADED__ = true;

  const REQUEST_EVENT = 'TUBELEX_REQUEST_SUBTITLES';
  const RESPONSE_EVENT = 'TUBELEX_SUBTITLES_RESPONSE';

  // Map key: `${videoId}:${lang}:${kind}` -> captured payload
  const capturedCache = new Map<string, CapturedTrackPayload>();
  const waiters = new Map<string, Array<(payload: CapturedTrackPayload) => void>>();

  function parseTimedTextUrl(urlStr: string): { videoId: string; lang: string; kind: string; fmt: string } | null {
    try {
      const u = new URL(urlStr, window.location.origin);
      if (!u.pathname.includes('/api/timedtext')) return null;
      const videoId = u.searchParams.get('v') || '';
      const lang = (u.searchParams.get('lang') || '').toLowerCase();
      const kind = (u.searchParams.get('kind') || '').toLowerCase();
      const fmt = (u.searchParams.get('fmt') || '').toLowerCase();
      if (!videoId || !lang.startsWith('en') || u.searchParams.get('tlang')) return null;
      return { videoId, lang, kind, fmt };
    } catch {
      return null;
    }
  }

  function recordCaptured(urlStr: string, body: string) {
    if (!body || body.trim().length < 10) return;
    const info = parseTimedTextUrl(urlStr);
    if (!info) return;
    const isJson = body.trim().startsWith('{');
    if (!isJson && !body.includes('<text')) return;
    if (isJson) {
      try { if (!JSON.parse(body)?.events?.some((e: any) => e.segs?.length)) return; }
      catch { return; }
    }
    const payload: CapturedTrackPayload = {
      videoId: info.videoId,
      lang: info.lang,
      kind: info.kind,
      format: isJson ? 'json3' : 'xml',
      body,
      capturedAt: Date.now(),
    };
    const key = `${info.videoId}:${info.lang}:${info.kind}`;
    capturedCache.delete(key);
    capturedCache.set(key, payload);
    if (capturedCache.size > 6) capturedCache.delete(capturedCache.keys().next().value!);

    // Notify any waiter waiting on this videoId
    const videoWaiters = waiters.get(info.videoId);
    if (videoWaiters && info.lang.startsWith('en')) {
      waiters.delete(info.videoId);
      videoWaiters.forEach((resolve) => resolve(payload));
    }
  }

  // Hook window.fetch passively
  const origFetch = window.fetch.bind(window);
  window.fetch = async function patchedFetch(input: RequestInfo | URL, init?: RequestInit) {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const response = await origFetch(input, init);
    if (urlStr && urlStr.includes('/api/timedtext')) {
      try {
        const cloned = response.clone();
        cloned.text().then((txt) => recordCaptured(urlStr, txt)).catch(() => {});
      } catch {
        // ignore
      }
    }
    return response;
  };

  // Hook XMLHttpRequest passively
  const origXhrOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function patchedOpen(
    this: XMLHttpRequest & { __tlUrl?: string },
    method: string,
    url: string | URL,
    ...rest: any[]
  ) {
    this.__tlUrl = typeof url === 'string' ? url : url.toString();
    return origXhrOpen.apply(this, [method, url, ...rest] as any);
  };
  XMLHttpRequest.prototype.send = function patchedSend(
    this: XMLHttpRequest & { __tlUrl?: string },
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    if (this.__tlUrl && this.__tlUrl.includes('/api/timedtext')) {
      this.addEventListener('load', () => {
        try {
          if (typeof this.responseText === 'string') {
            recordCaptured(this.__tlUrl!, this.responseText);
          }
        } catch {
          // ignore
        }
      });
    }
    return origXhrSend.call(this, body);
  };

  function getTrackLabel(track: CaptionTrackMeta): string {
    if (track.name?.simpleText) return track.name.simpleText;
    if (Array.isArray(track.name?.runs)) {
      return track.name.runs.map((r) => r.text).join('');
    }
    return track.kind === 'asr' ? 'English (auto-generated)' : 'English';
  }

  function pickBestEnglishTrack(tracks: CaptionTrackMeta[]): CaptionTrackMeta | null {
    if (!Array.isArray(tracks) || tracks.length === 0) return null;
    const englishTracks = tracks.filter((t) =>
      (t.languageCode || '').toLowerCase().startsWith('en'),
    );
    if (englishTracks.length === 0) return null;

    // 1. Prefer manual (non-ASR) English track (en, en-US, en-GB)
    const manual = englishTracks.find((t) => t.kind !== 'asr');
    if (manual) return manual;

    // 2. Fallback to auto-generated English track (ASR)
    return englishTracks[0] ?? null;
  }

  function getPlayerElement(): YouTubePlayerEl | null {
    return document.getElementById('movie_player') as YouTubePlayerEl | null;
  }

  async function waitForPlayerResponse(targetVideoId: string, timeoutMs = 6000): Promise<any | null> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const player = getPlayerElement();
      try {
        const resp = player?.getPlayerResponse?.();
        if (resp?.videoDetails?.videoId === targetVideoId) {
          return resp;
        }
      } catch {
        // ignore
      }
      if (window.ytInitialPlayerResponse?.videoDetails?.videoId === targetVideoId) {
        return window.ytInitialPlayerResponse;
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    // Last resort: fetch /watch HTML page to parse ytInitialPlayerResponse
    try {
      const html = await origFetch(`https://www.youtube.com/watch?v=${encodeURIComponent(targetVideoId)}`, {
        credentials: 'include',
      }).then((r) => r.text());
      const marker = 'ytInitialPlayerResponse = ';
      const idx = html.indexOf(marker);
      if (idx >= 0) {
        const slice = html.slice(idx + marker.length);
        let depth = 0;
        let end = -1;
        let inStr = false;
        let esc = false;
        for (let i = 0; i < Math.min(slice.length, 400000); i++) {
          const ch = slice[i];
          if (esc) {
            esc = false;
            continue;
          }
          if (ch === '\\' && inStr) {
            esc = true;
            continue;
          }
          if (ch === '"') {
            inStr = !inStr;
            continue;
          }
          if (!inStr) {
            if (ch === '{') depth++;
            else if (ch === '}') {
              depth--;
              if (depth === 0) {
                end = i + 1;
                break;
              }
            }
          }
        }
        if (end > 0) {
          const parsed = JSON.parse(slice.slice(0, end));
          if (parsed?.videoDetails?.videoId === targetVideoId) {
            return parsed;
          }
        }
      }
    } catch {
      // ignore
    }
    return null;
  }

  function findCachedEnglishPayload(videoId: string): CapturedTrackPayload | null {
    // Prefer manual English over ASR English in cache
    let asrFallback: CapturedTrackPayload | null = null;
    for (const payload of capturedCache.values()) {
      if (payload.videoId !== videoId) continue;
      if (!payload.lang.startsWith('en')) continue;
      if (payload.kind !== 'asr') return payload;
      asrFallback = payload;
    }
    return asrFallback;
  }

  async function trySilentPlayerCaptionTrigger(
    videoId: string,
    targetTrack: CaptionTrackMeta,
  ): Promise<CapturedTrackPayload | null> {
    const player = getPlayerElement();
    if (!player?.setOption || !player?.getOption || new URL(location.href).searchParams.get('v') !== videoId) return null;

    const captionContainer = player.querySelector('.ytp-caption-window-container') as HTMLElement | null;
    const prevVisibility = captionContainer?.style.visibility ?? '';

    try {
      player.loadModule?.('captions');
      const prevTrack = player.getOption('captions', 'track');
      const wasOff = !prevTrack || !prevTrack.languageCode;

      if (wasOff && captionContainer) {
        captionContainer.style.visibility = 'hidden';
      }

      const waitPromise = new Promise<CapturedTrackPayload | null>((resolve) => {
        const timer = setTimeout(() => {
          const list = waiters.get(videoId);
          if (list) {
            const remaining = list.filter(fn => fn !== onHit);
            if (remaining.length) waiters.set(videoId, remaining);
            else waiters.delete(videoId);
          }
          resolve(null);
        }, 3500);
        const onHit = (p: CapturedTrackPayload) => {
          clearTimeout(timer);
          resolve(p);
        };
        const existing = waiters.get(videoId) ?? [];
        existing.push(onHit);
        waiters.set(videoId, existing);
      });

      const trackList: any[] = player.getOption('captions', 'tracklist') || [];
      const matchingTrack =
        trackList.find(
          (t) =>
            (t.languageCode || '').toLowerCase() === targetTrack.languageCode.toLowerCase() &&
            (t.kind || '') === (targetTrack.kind || ''),
        ) ||
        trackList.find((t) => (t.languageCode || '').toLowerCase().startsWith('en')) || {
          languageCode: targetTrack.languageCode,
          kind: targetTrack.kind,
          vss_id: targetTrack.vssId,
        };

      player.setOption('captions', 'track', matchingTrack);
      const captured = await waitPromise;

      // Restore previous CC state if it was originally off
      if (player.getVideoData?.()?.video_id && player.getVideoData().video_id !== videoId) return null;
      const current = player.getOption('captions', 'track');
      if (current?.languageCode !== matchingTrack.languageCode) return captured;
      if (wasOff) {
        player.setOption('captions', 'track', {});
      } else if (prevTrack?.languageCode && (prevTrack.languageCode !== matchingTrack.languageCode || prevTrack.kind !== matchingTrack.kind || prevTrack.translationLanguage)) {
        player.setOption('captions', 'track', prevTrack);
      }

      return captured;
    } catch {
      return null;
    } finally {
      if (captionContainer) {
        captionContainer.style.visibility = prevVisibility;
      }
    }
  }

  async function extractSubtitlesForVideo(videoId: string) {
    const playerResponse = await waitForPlayerResponse(videoId);
    const videoTitle: string =
      playerResponse?.videoDetails?.title ||
      getPlayerElement()?.getVideoData?.()?.title ||
      document.title.replace(/\s*-\s*YouTube$/, '') ||
      'YouTube Video';

    const tracks: CaptionTrackMeta[] =
      playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
    const bestTrack = pickBestEnglishTrack(tracks);

    if (!bestTrack) {
      // Even if playerResponse lacked captionTracks, check passive cache just in case
      const cached = findCachedEnglishPayload(videoId);
      if (cached) {
        return {
          ok: true,
          videoId,
          videoTitle,
          languageCode: cached.lang,
          trackName: cached.kind === 'asr' ? 'English (auto-generated)' : 'English',
          isAutoGenerated: cached.kind === 'asr',
          format: cached.format,
          body: cached.body,
        };
      }
      return {
        ok: false,
        reason: playerResponse ? 'NO_ENGLISH_CAPTIONS' : 'FETCH_FAILED',
        videoId,
        videoTitle,
      };
    }

    const isAutoGenerated = bestTrack.kind === 'asr';
    const trackName = getTrackLabel(bestTrack);

    // Layer 1: check passive captured cache first (already POToken-authenticated!)
    const cached = findCachedEnglishPayload(videoId);
    if (cached && (cached.kind === (bestTrack.kind || '') || isAutoGenerated)) {
      return {
        ok: true,
        videoId,
        videoTitle,
        languageCode: cached.lang,
        trackName,
        isAutoGenerated: cached.kind === 'asr',
        format: cached.format,
        body: cached.body,
      };
    }

    let failure = 'FETCH_FAILED';
    // Layer 2: direct json3 fetch in MAIN world (with YouTube session cookies)
    try {
      const json3Url = bestTrack.baseUrl.includes('fmt=')
        ? bestTrack.baseUrl.replace(/fmt=[^&]+/, 'fmt=json3')
        : `${bestTrack.baseUrl}&fmt=json3`;
      const resp = await origFetch(json3Url, { credentials: 'include' });
      const text = await resp.text();
      if (resp.ok) failure = text.trim() ? 'BAD_FORMAT' : 'EMPTY_RESPONSE';
      if (resp.ok && text && text.trim().startsWith('{')) {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed?.events) && parsed.events.length > 0) {
          return {
            ok: true,
            videoId,
            videoTitle,
            languageCode: bestTrack.languageCode,
            trackName,
            isAutoGenerated,
            format: 'json3' as const,
            body: text,
          };
        }
      }
    } catch {
      // fall through to Layer 3
    }

    // Layer 3: silent player caption trigger (captures POToken-signed player request)
    const triggered = await trySilentPlayerCaptionTrigger(videoId, bestTrack);
    if (triggered && triggered.body.trim().length > 10) {
      return {
        ok: true,
        videoId,
        videoTitle,
        languageCode: triggered.lang,
        trackName,
        isAutoGenerated: triggered.kind === 'asr',
        format: triggered.format,
        body: triggered.body,
      };
    }

    // Layer 4: fallback plain XML fetch
    try {
      const resp = await origFetch(bestTrack.baseUrl, { credentials: 'include' });
      const text = await resp.text();
      if (resp.ok && text.trim()) failure = 'BAD_FORMAT';
      if (resp.ok && text && text.includes('<text')) {
        return {
          ok: true,
          videoId,
          videoTitle,
          languageCode: bestTrack.languageCode,
          trackName,
          isAutoGenerated,
          format: 'xml' as const,
          body: text,
        };
      }
    } catch {
      // ignore
    }

    return {
      ok: false,
      reason: failure,
      videoId,
      videoTitle,
    };
  }

  window.addEventListener(REQUEST_EVENT, async (event: Event) => {
    // 使用字符串在 Firefox 的扩展与页面环境之间传递事件。
    const raw = (event as CustomEvent).detail;
    if (typeof raw !== 'string') return;
    let request;
    try { request = JSON.parse(raw); } catch { return; }
    const { requestId, videoId } = request || {};
    if (typeof requestId !== 'string' || typeof videoId !== 'string' ||
        videoId !== new URL(location.href).searchParams.get('v')) return;

    const result = await extractSubtitlesForVideo(videoId).catch(() => ({ ok: false, reason: 'FETCH_FAILED' }));
    window.dispatchEvent(
      new CustomEvent(RESPONSE_EVENT, {
        detail: JSON.stringify({ requestId, ...result }),
      }),
    );
  });
});
