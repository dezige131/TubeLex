import { createLogger } from './logger';
import { normalizeDisplayCues, parseBilibiliSubtitles } from './subtitle-parser';
import type { SubtitleFetchOutcome } from './types';
import { parseBilibiliVideoId } from './video-url';

const logger = createLogger('bilibili');
const LOGIN_MESSAGE = '请登录 B 站后重新提取字幕';

// Mirrors Bilibili web player's client-side decoding of //subtitle.bilibili.com/ URLs
// returned by /x/v2/subtitle/web/view into https://aisubtitle.hdslb.com/... JSON URLs.
const SUBTITLE_URL_KEYS: ReadonlyArray<readonly [prefix: string, key: string]> = [
  ['nP](wOFRvU.+<fjS{jn-!$D|Dz&",zT`', '=CFxYRn{.y|uVyO$uh&sikph?N.ilF/`'],
  ['Bn"q~|albg@]Go~ACgyDvKnd+)_D}^&J?', "Cu~L!xs~f^&r@'vh=q]q{eeng*sEg^kp#J"],
];
const SUBTITLE_KEY_SALT = 'bilibili';
const SUBTITLE_CDN_ORIGIN = 'https://aisubtitle.hdslb.com';

interface VideoInfo {
  aid: number;
  bvid: string;
  title: string;
  cid: number;
  pages?: Array<{ page: number; cid: number; part: string }>;
}

export interface BilibiliTrack {
  lan: string;
  lan_doc?: string;
  subtitle_url: string;
  type?: number;
  ai_type?: number;
  format?: number;
}

interface PlayerInfo {
  aid: number;
  bvid: string;
  cid: number;
  need_login_subtitle?: boolean;
  subtitle?: { subtitles?: BilibiliTrack[] } | null;
}

interface SubtitleViewResult {
  tracks: BilibiliTrack[] | null;
  needLogin: boolean;
}

type ProtobufField =
  | { field: number; wireType: 0; value: number }
  | { field: number; wireType: 2; value: Uint8Array };

function readVarint(buf: Uint8Array, start: number): [number, number] | null {
  let value = 0;
  let multiplier = 1;
  let pos = start;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) return null;
    const byte = buf[pos++]!;
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return [value, pos];
    multiplier *= 128;
  }
  return null;
}

function parseProtobufFields(buf: Uint8Array): ProtobufField[] | null {
  const fields: ProtobufField[] = [];
  let pos = 0;
  while (pos < buf.length) {
    const tagRes = readVarint(buf, pos);
    if (!tagRes) return null;
    const [tag, nextPos] = tagRes;
    pos = nextPos;
    const field = Math.floor(tag / 8);
    const wireType = tag % 8;
    if (field <= 0) return null;

    if (wireType === 0) {
      const valRes = readVarint(buf, pos);
      if (!valRes) return null;
      fields.push({ field, wireType: 0, value: valRes[0] });
      pos = valRes[1];
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) return null;
      pos += 8;
    } else if (wireType === 2) {
      const lenRes = readVarint(buf, pos);
      if (!lenRes) return null;
      const [len, dataStart] = lenRes;
      if (!Number.isSafeInteger(len) || len < 0 || dataStart + len > buf.length) return null;
      fields.push({ field, wireType: 2, value: buf.subarray(dataStart, dataStart + len) });
      pos = dataStart + len;
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) return null;
      pos += 4;
    } else {
      return null;
    }
  }
  return fields;
}

const utf8Decoder = new TextDecoder();

/**
 * Parse Bilibili's protobuf response from /x/v2/subtitle/web/view:
 * SubtitleViewReply { 1: VideoSubtitle { 3: repeated SubtitleItem } }
 */
export function parseSubtitleViewProtobuf(buf: Uint8Array): BilibiliTrack[] | null {
  const topFields = parseProtobufFields(buf);
  if (!topFields) return null;

  const tracks: BilibiliTrack[] = [];
  for (const top of topFields) {
    if (top.field !== 1 || top.wireType !== 2) continue;
    const subFields = parseProtobufFields(top.value);
    if (!subFields) return null;

    for (const entry of subFields) {
      if (entry.field !== 3 || entry.wireType !== 2) continue;
      const itemFields = parseProtobufFields(entry.value);
      if (!itemFields) continue;

      let lan = '';
      let lanDoc: string | undefined;
      let subtitleUrlRaw = '';
      let type: number | undefined;
      let aiType: number | undefined;
      let format: number | undefined;

      for (const f of itemFields) {
        if (f.field === 3 && f.wireType === 2) lan = utf8Decoder.decode(f.value);
        else if (f.field === 4 && f.wireType === 2) lanDoc = utf8Decoder.decode(f.value);
        else if (f.field === 5 && f.wireType === 2) subtitleUrlRaw = utf8Decoder.decode(f.value);
        else if (f.field === 7 && f.wireType === 0) type = f.value;
        else if (f.field === 9 && f.wireType === 0) aiType = f.value;
        else if (f.field === 13 && f.wireType === 0) format = f.value;
      }

      if (lan && subtitleUrlRaw) {
        tracks.push({
          lan,
          lan_doc: lanDoc,
          subtitle_url: subtitleUrlRaw,
          type,
          ai_type: aiType,
          format,
        });
      }
    }
  }
  return tracks;
}

function xorDecode(input: string, key: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    out += String.fromCharCode(input.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return out;
}

export function decodeBilibiliSubtitleUrl(raw: string): string | null {
  if (!raw) return null;
  const obfuscated = /^(?:https?:)?\/\/subtitle\.bilibili\.com\/([^?#]+)(?:\?([^#]*))?$/i.exec(raw);
  if (obfuscated) {
    let decodedSegment: string;
    try {
      decodedSegment = decodeURIComponent(obfuscated[1]!);
    } catch {
      return null;
    }
    const query = obfuscated[2] ?? '';
    for (const [prefix, key] of SUBTITLE_URL_KEYS) {
      const plain = xorDecode(decodedSegment, `${key}${SUBTITLE_KEY_SALT}`);
      if (!plain.startsWith(prefix)) continue;
      const path = plain.slice(prefix.length);
      if (!path.startsWith('/') || path.startsWith('//')) return null;
      const candidate = `${SUBTITLE_CDN_ORIGIN}${path}${query ? `?${query}` : ''}`;
      try {
        const url = new URL(candidate);
        if (
          url.protocol === 'https:' &&
          url.hostname === 'aisubtitle.hdslb.com' &&
          !url.username &&
          !url.password &&
          !url.port
        ) {
          return url.href;
        }
      } catch {
        return null;
      }
    }
    return null;
  }

  try {
    const url = new URL(raw.startsWith('//') ? 'https:' + raw : raw);
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (!url.hostname.endsWith('.hdslb.com')) return null;
    return url.href;
  } catch {
    return null;
  }
}

// Run in the content script so the API sees the normal Bilibili origin and login session.
async function getMetadata<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`https://api.bilibili.com/x/${path}`, {
    credentials: 'include',
    signal,
  });
  if (!response.ok) throw new Error('B 站视频信息加载失败，请稍后重试');
  const result = await response.json();
  if (result.code === -101) throw new Error(LOGIN_MESSAGE);
  if (result.code !== 0 || !result.data) throw new Error('无法读取 B 站视频信息，请刷新后重试');
  return result.data;
}

async function fetchSubtitleViewTracks(
  aid: number,
  cid: number,
  signal: AbortSignal,
): Promise<SubtitleViewResult> {
  try {
    const response = await fetch(
      `https://api.bilibili.com/x/v2/subtitle/web/view?oid=${cid}&pid=${aid}&type=1`,
      {
        credentials: 'include',
        signal,
      },
    );
    if (!response.ok) return { tracks: null, needLogin: false };

    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const result = await response.json();
      return { tracks: null, needLogin: result?.code === -101 };
    }

    const buf = new Uint8Array(await response.arrayBuffer());
    const tracks = parseSubtitleViewProtobuf(buf);
    return { tracks, needLogin: false };
  } catch (error) {
    if (signal.aborted) throw error;
    return { tracks: null, needLogin: false };
  }
}

function isAutoGenerated(track: BilibiliTrack) {
  return /^ai-/i.test(track.lan) || track.type === 1 || (track.ai_type ?? 0) > 0;
}

export async function fetchBilibiliSubtitles(videoId: string): Promise<SubtitleFetchOutcome> {
  const video = parseBilibiliVideoId(videoId);
  if (!video) return { status: 'error', message: '无法识别 B 站视频地址' };
  const { id, page } = video;
  const signal = AbortSignal.timeout(15000);
  try {
    const param = id.startsWith('av') ? `aid=${id.slice(2)}` : `bvid=${id}`;
    const info = await getMetadata<VideoInfo>(`web-interface/view?${param}`, signal);
    const part = info.pages?.find((entry) => entry.page === page);
    const cid = part?.cid ?? (page === 1 ? info.cid : undefined);
    if (!cid || !info.aid || (id !== info.bvid && id !== `av${info.aid}`)) {
      return { status: 'error', message: '无法确定当前视频分 P，请刷新后重试' };
    }
    const videoTitle = (info.pages?.length ?? 0) > 1
      ? `${info.title} · P${page} ${part?.part ?? ''}`.trim()
      : info.title;

    // Primary: current Bilibili web player subtitle protobuf endpoint (works with or without login).
    const viewResult = await fetchSubtitleViewTracks(info.aid, cid, signal);
    let tracks: BilibiliTrack[] | null = viewResult.tracks;
    logger.debug('Bilibili subtitle protobuf view response', {
      videoId,
      aid: info.aid,
      cid,
      trackCount: tracks?.length ?? null,
      needLogin: viewResult.needLogin,
    });

    // Fallback: legacy player/wbi/v2 endpoint (also disambiguates login-gated subtitles when empty).
    if (!tracks || tracks.length === 0) {
      logger.debug('Falling back to Bilibili legacy player/wbi/v2 endpoint', { videoId, cid });
      try {
        const player = await getMetadata<PlayerInfo>(
          `player/wbi/v2?aid=${info.aid}&cid=${cid}`,
          signal,
        );
        if (player.cid !== cid || player.aid !== info.aid || player.bvid !== info.bvid) {
          logger.warn('Bilibili legacy endpoint video mismatch', { videoId, cid, gotCid: player.cid });
          return { status: 'error', message: '字幕与当前视频分 P 不匹配，请刷新后重试' };
        }
        const legacyTracks = player.subtitle?.subtitles;
        if (Array.isArray(legacyTracks) && legacyTracks.length > 0) {
          tracks = legacyTracks;
        } else if (player.need_login_subtitle || viewResult.needLogin) {
          logger.info('Bilibili subtitles require login', { videoId });
          return { status: 'error', message: LOGIN_MESSAGE };
        } else if (Array.isArray(legacyTracks)) {
          tracks = legacyTracks;
        } else if (tracks === null) {
          return { status: 'error', message: '无法读取 B 站字幕列表，请刷新后重试' };
        }
      } catch (fallbackError) {
        if (signal.aborted) throw fallbackError;
        logger.warn('Bilibili legacy fallback failed', { videoId, err: fallbackError });
        if (viewResult.needLogin) return { status: 'error', message: LOGIN_MESSAGE };
        if (tracks === null) throw fallbackError;
      }
    }

    if (!tracks) {
      logger.warn('Unable to fetch Bilibili track list', { videoId });
      return { status: 'error', message: '无法读取 B 站字幕列表，请刷新后重试' };
    }

    const english = tracks
      .filter((track) => track.format !== 1 && /^(?:ai-)?en(?:[-_]|$)/i.test(track.lan))
      .sort((a, b) => Number(isAutoGenerated(a)) - Number(isAutoGenerated(b)));
    if (!english.length) {
      logger.info('No English tracks on Bilibili video', { videoId, totalTracks: tracks.length });
      return { status: 'no_english', videoId, videoTitle };
    }

    for (const track of english) {
      const url = decodeBilibiliSubtitleUrl(track.subtitle_url);
      if (!url) {
        logger.debug('Skipped undecodable Bilibili subtitle URL', { videoId, lan: track.lan });
        continue;
      }
      try {
        const response = await fetch(url, { credentials: 'omit', redirect: 'error', signal });
        if (!response.ok) {
          logger.debug('Bilibili subtitle CDN returned non-OK', {
            videoId,
            lan: track.lan,
            status: response.status,
          });
          continue;
        }
        const cues = parseBilibiliSubtitles(await response.json());
        if (!cues.length) continue;
        logger.info('Loaded Bilibili English subtitles', {
          videoId,
          lan: track.lan,
          cues: cues.length,
        });
        return {
          status: 'ok',
          track: {
            videoId,
            videoTitle,
            languageCode: track.lan,
            trackName: track.lan_doc || 'English',
            isAutoGenerated: isAutoGenerated(track),
            cues,
            displayCues: normalizeDisplayCues(cues),
          },
        };
      } catch (error) {
        if (signal.aborted) throw error;
        logger.debug('Bilibili subtitle track fetch threw, trying next track', {
          videoId,
          lan: track.lan,
          err: error,
        });
      }
    }
    logger.warn('All Bilibili English subtitle track fetches failed', { videoId });
    return { status: 'error', message: 'B 站英文字幕加载失败，请刷新后重试' };
  } catch (error) {
    if (signal.aborted) {
      logger.warn('Bilibili subtitle loading timed out', { videoId });
      return { status: 'error', message: 'B 站字幕加载超时，请刷新后重试' };
    }
    logger.error('Bilibili subtitle fetch error', { videoId, err: error });
    if (error instanceof TypeError || error instanceof SyntaxError || !(error instanceof Error)) {
      return { status: 'error', message: '无法读取 B 站视频信息，请稍后重试' };
    }
    return { status: 'error', message: error.message };
  }
}
