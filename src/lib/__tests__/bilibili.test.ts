import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodeBilibiliSubtitleUrl,
  fetchBilibiliSubtitles,
  parseSubtitleViewProtobuf,
} from '../bilibili-extractor';
import {
  exportSavedWordsToAnkiTSV,
  exportSavedWordsToCSV,
  mergeSavedWordEncounters,
  normalizeSavedWordRecord,
} from '../storage';
import { parseBilibiliSubtitles } from '../subtitle-parser';
import { buildVideoTimestampUrl, extractBilibiliVideoId } from '../video-url';

const bvid = 'BV1Gf4y1y7wc';
const url = `https://www.bilibili.com/video/${bvid}/`;
const part2 = `bilibili:${bvid}:2`;

function encodeVarint(n: number): number[] {
  const bytes: number[] = [];
  let v = n;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  bytes.push(v);
  return bytes;
}

function pbFieldBytes(field: number, payload: Uint8Array): Uint8Array {
  const head = encodeVarint(field * 8 + 2);
  const len = encodeVarint(payload.length);
  const out = new Uint8Array(head.length + len.length + payload.length);
  out.set(head, 0);
  out.set(len, head.length);
  out.set(payload, head.length + len.length);
  return out;
}

function pbFieldStr(field: number, value: string): Uint8Array {
  return pbFieldBytes(field, new TextEncoder().encode(value));
}

function pbFieldVarint(field: number, value: number): Uint8Array {
  return new Uint8Array([...encodeVarint(field * 8), ...encodeVarint(value)]);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function encodeSubtitleViewPb(
  tracks: Array<{ lan: string; lan_doc?: string; subtitle_url: string; type?: number; ai_type?: number; format?: number }>,
): Uint8Array {
  const items = tracks.map((t) => {
    const parts: Uint8Array[] = [pbFieldStr(3, t.lan), pbFieldStr(5, t.subtitle_url)];
    if (t.lan_doc !== undefined) parts.push(pbFieldStr(4, t.lan_doc));
    if (t.type !== undefined) parts.push(pbFieldVarint(7, t.type));
    if (t.ai_type !== undefined) parts.push(pbFieldVarint(9, t.ai_type));
    if (t.format !== undefined) parts.push(pbFieldVarint(13, t.format));
    return pbFieldBytes(3, concatBytes(parts));
  });
  return pbFieldBytes(1, concatBytes(items));
}

function obfuscateSubtitlePath(path: string, query: string, keyIndex: 0 | 1 = 0): string {
  const pairs = [
    ['nP](wOFRvU.+<fjS{jn-!$D|Dz&",zT`', '=CFxYRn{.y|uVyO$uh&sikph?N.ilF/`'],
    ['Bn"q~|albg@]Go~ACgyDvKnd+)_D}^&J?', "Cu~L!xs~f^&r@'vh=q]q{eeng*sEg^kp#J"],
  ] as const;
  const [prefix, key] = pairs[keyIndex];
  const fullKey = `${key}bilibili`;
  const plain = `${prefix}${path}`;
  let xored = '';
  for (let i = 0; i < plain.length; i++) {
    xored += String.fromCharCode(plain.charCodeAt(i) ^ fullKey.charCodeAt(i % fullKey.length));
  }
  return `//subtitle.bilibili.com/${encodeURIComponent(xored)}?${query}`;
}

function protobufResponse(bytes: Uint8Array): Response {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { 'content-type': 'application/octet-stream' },
  });
}

describe('Bilibili video identity', () => {
  it('ignores unrelated query parameters but distinguishes parts', () => {
    expect(extractBilibiliVideoId(url)).toBe(`bilibili:${bvid}:1`);
    expect(extractBilibiliVideoId(url + '?p=1&t=15')).toBe(extractBilibiliVideoId(url));
    expect(extractBilibiliVideoId(url + '?spm_id_from=333&p=2&t=10')).toBe(part2);
    expect(extractBilibiliVideoId('https://www.bilibili.com/video/av123')).toBe('bilibili:av123:1');
    expect(extractBilibiliVideoId(url + '?p=-2')).toBeNull();
    expect(extractBilibiliVideoId(url + 'other')).toBeNull();
    expect(extractBilibiliVideoId('https://www.bilibili.com/bangumi/play/ep123')).toBeNull();
    expect(extractBilibiliVideoId(url.replace('bilibili.com', 'example.com'))).toBeNull();
  });

  it('keeps legacy YouTube and multipart Bilibili links in the same wordbook', () => {
    const original = normalizeSavedWordRecord({
      lemma: 'ubiquitous', videoId: 'old_yt-id', timestampSec: 12, sentence: 'Ubiquitous.', savedAt: 1,
    });
    const encounter = {
      lemma: 'ubiquitous', videoId: part2, videoTitle: 'Talk · P2', timestampSec: 44.8, sentence: 'It is ubiquitous.',
    };
    const { list } = mergeSavedWordEncounters([original], [encounter], 2);
    expect(mergeSavedWordEncounters(list, [encounter]).updatedCount).toBe(0);
    expect(list[0]?.encounterCount).toBe(2);
    const youtubeLink = 'https://www.youtube.com/watch?v=old_yt-id&t=12s';
    const biliLink = url + '?p=2&t=44';
    expect(buildVideoTimestampUrl(part2, 44.8)).toBe(biliLink);
    expect(extractBilibiliVideoId(biliLink)).toBe(part2);
    expect(exportSavedWordsToCSV(list)).toContain(biliLink);
    expect(exportSavedWordsToCSV(list, 'old_yt-id')).toContain(youtubeLink);
    const anki = exportSavedWordsToAnkiTSV(list);
    expect(anki).toContain(youtubeLink);
    expect(anki).toContain(biliLink);
  });
});

describe('Bilibili subtitle protobuf & URL decoding', () => {
  it('parses SubtitleViewReply protobuf tracks and rejects malformed bytes', () => {
    const pb = encodeSubtitleViewPb([
      { lan: 'zh-CN', lan_doc: '中文', subtitle_url: '//subtitle.bilibili.com/abc?auth_key=1' },
      { lan: 'en-US', lan_doc: 'English(US)', subtitle_url: '//subtitle.bilibili.com/def?auth_key=2', type: 0 },
      { lan: 'ai-en', lan_doc: 'English (auto)', subtitle_url: '//subtitle.bilibili.com/ghi?auth_key=3', type: 1, ai_type: 1 },
    ]);
    expect(parseSubtitleViewProtobuf(pb)).toEqual([
      { lan: 'zh-CN', lan_doc: '中文', subtitle_url: '//subtitle.bilibili.com/abc?auth_key=1', type: undefined, ai_type: undefined, format: undefined },
      { lan: 'en-US', lan_doc: 'English(US)', subtitle_url: '//subtitle.bilibili.com/def?auth_key=2', type: 0, ai_type: undefined, format: undefined },
      { lan: 'ai-en', lan_doc: 'English (auto)', subtitle_url: '//subtitle.bilibili.com/ghi?auth_key=3', type: 1, ai_type: 1, format: undefined },
    ]);
    expect(parseSubtitleViewProtobuf(new Uint8Array([0x0a, 0x00]))).toEqual([]);
    expect(parseSubtitleViewProtobuf(new Uint8Array([0x0a, 0xff]))).toBeNull();
  });

  it('decodes obfuscated subtitle.bilibili.com URLs and enforces hdslb host allowlist', () => {
    const obf0 = obfuscateSubtitlePath('/bfs/subtitle/test0.json', 'auth_key=abc', 0);
    const obf1 = obfuscateSubtitlePath('/bfs/subtitle/test1.json', 'auth_key=xyz', 1);
    expect(decodeBilibiliSubtitleUrl(obf0)).toBe('https://aisubtitle.hdslb.com/bfs/subtitle/test0.json?auth_key=abc');
    expect(decodeBilibiliSubtitleUrl(obf1)).toBe('https://aisubtitle.hdslb.com/bfs/subtitle/test1.json?auth_key=xyz');
    expect(decodeBilibiliSubtitleUrl('//i0.hdslb.com/bfs/subtitle/manual.json')).toBe('https://i0.hdslb.com/bfs/subtitle/manual.json');
    expect(decodeBilibiliSubtitleUrl('https://i0.hdslb.com.example.org/test.json')).toBeNull();
    expect(decodeBilibiliSubtitleUrl('//subtitle.bilibili.com/not-valid-xor?auth_key=1')).toBeNull();
    expect(decodeBilibiliSubtitleUrl(obfuscateSubtitlePath('//evil.example/a.json', 'k=1', 0))).toBeNull();
  });
});

describe('Bilibili subtitles', () => {
  const info = {
    aid: 123, bvid, title: 'Talk', cid: 11,
    pages: [{ page: 1, cid: 11, part: 'Intro' }, { page: 2, cid: 22, part: 'Examples' }],
  };
  const manual = { lan: 'en-US', lan_doc: 'English', subtitle_url: '//i0.hdslb.com/bfs/subtitle/manual.json' };
  const auto = { lan: 'ai-en', subtitle_url: '//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/test?auth_key=test' };
  const player = { aid: 123, bvid, cid: 22, subtitle: { subtitles: [auto, manual] } };
  const body = [{ from: 2.125, to: 4.5, content: 'Ubiquitous.' }];
  const emptyPb = protobufResponse(new Uint8Array([0x0a, 0x00]));

  function mockApi(...responses: Array<Response | unknown>) {
    const request = vi.fn<typeof fetch>();
    for (const data of responses) {
      request.mockResolvedValueOnce(data instanceof Response ? data : Response.json(data));
    }
    vi.stubGlobal('fetch', request);
    return request;
  }

  afterEach(() => vi.unstubAllGlobals());

  it('preserves fractional cue timings and removes invalid or non-speech lines', () => {
    const cues = parseBilibiliSubtitles({
      body: [
        ...body, null, {}, { from: 4, to: 3, content: 'Invalid' },
        { from: 1, to: 1.5, content: '[Music]' },
        { from: 0, to: 2, content: '<i>It&#39;s</i>\npragmatic.' },
      ],
    });
    expect(cues).toMatchObject([
      { startMs: 0, endMs: 2000, text: "It's pragmatic." },
      { startMs: 2125, endMs: 4500, text: 'Ubiquitous.' },
    ]);
    expect(parseBilibiliSubtitles({ body: 'invalid' })).toEqual([]);
  });

  it('extracts English subtitles from v2/subtitle/web/view protobuf and decodes obfuscated URLs', async () => {
    const obfManual = obfuscateSubtitlePath('/bfs/subtitle/en.json', 'auth_key=ok', 0);
    const obfAuto = obfuscateSubtitlePath('/bfs/ai_subtitle/en.json', 'auth_key=ai', 1);
    const pb = encodeSubtitleViewPb([
      { lan: 'zh-CN', lan_doc: '中文', subtitle_url: obfuscateSubtitlePath('/bfs/subtitle/zh.json', 'auth_key=zh') },
      { lan: 'ai-en', lan_doc: 'English AI', subtitle_url: obfAuto, type: 1, ai_type: 1 },
      { lan: 'en-US', lan_doc: 'English(US)', subtitle_url: obfManual, format: 1 }, // ASS format skipped
      { lan: 'en-US', lan_doc: 'English(US)', subtitle_url: obfManual, type: 0 },
    ]);
    const request = mockApi({ code: 0, data: info }, protobufResponse(pb), { body });
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({
      status: 'ok',
      track: {
        videoId: part2,
        videoTitle: 'Talk · P2 Examples',
        languageCode: 'en-US',
        trackName: 'English(US)',
        isAutoGenerated: false,
      },
    });
    expect(request).toHaveBeenNthCalledWith(
      2,
      'https://api.bilibili.com/x/v2/subtitle/web/view?oid=22&pid=123&type=1',
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(request).toHaveBeenNthCalledWith(
      3,
      'https://aisubtitle.hdslb.com/bfs/subtitle/en.json?auth_key=ok',
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }),
    );
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('falls back to player/wbi/v2 when v2/subtitle/web/view returns empty, preferring manual English', async () => {
    const request = mockApi({ code: 0, data: info }, emptyPb, { code: 0, data: player }, { body });
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({
      status: 'ok',
      track: { videoId: part2, videoTitle: 'Talk · P2 Examples', languageCode: 'en-US', isAutoGenerated: false },
    });
    expect(request).toHaveBeenNthCalledWith(3, 'https://api.bilibili.com/x/player/wbi/v2?aid=123&cid=22',
      expect.objectContaining({ credentials: 'include' }));
    expect(request).toHaveBeenNthCalledWith(4, 'https:' + manual.subtitle_url,
      expect.objectContaining({ credentials: 'omit' }));
  });

  it('falls back to automatic English if the manual track cannot be parsed', async () => {
    const request = mockApi(
      { code: 0, data: info },
      new Response(null, { status: 500 }),
      { code: 0, data: player },
      {},
      { body },
    );
    expect(await fetchBilibiliSubtitles('bilibili:av123:2')).toMatchObject({
      status: 'ok', track: { isAutoGenerated: true, languageCode: 'ai-en' },
    });
    expect(request.mock.calls[0]?.[0]).toBe('https://api.bilibili.com/x/web-interface/view?aid=123');
    expect(request.mock.calls[4]?.[0]).toBe('https:' + auto.subtitle_url);
  });

  it('distinguishes login requirements from videos with no English track', async () => {
    mockApi({ code: 0, data: info }, protobufResponse(new Uint8Array([0x0a, 0x00])), {
      code: 0, data: { ...player, need_login_subtitle: true, subtitle: { subtitles: [] } },
    });
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({ status: 'error', message: expect.stringContaining('登录') });
    const request = mockApi({ code: 0, data: info }, protobufResponse(new Uint8Array([0x0a, 0x00])), {
      code: 0, data: { ...player, subtitle: { subtitles: [{ ...manual, lan: 'zh-CN' }] } },
    });
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({ status: 'no_english' });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('never silently loads part 1 when another part is missing or mismatched', async () => {
    const request = mockApi({ code: 0, data: info });
    expect(await fetchBilibiliSubtitles(`bilibili:${bvid}:3`)).toMatchObject({ status: 'error' });
    expect(request).toHaveBeenCalledTimes(1);
    const mismatch = mockApi(
      { code: 0, data: info },
      protobufResponse(new Uint8Array([0x0a, 0x00])),
      { code: 0, data: { ...player, cid: 11 } },
    );
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({ status: 'error' });
    expect(mismatch).toHaveBeenCalledTimes(3);
  });

  it('reports a failed or malformed player response as an error when subtitle view also fails', async () => {
    mockApi({ code: 0, data: info }, { code: -101 }, { code: -101 });
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({
      status: 'error', message: expect.stringContaining('登录'),
    });
    mockApi({ code: 0, data: info }, new Response(null, { status: 500 }), { code: 0, data: { ...player, subtitle: null } });
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({ status: 'error' });
  });

  it('does not fetch unexpected subtitle hosts', async () => {
    const track = { ...manual, subtitle_url: 'https://i0.hdslb.com.example.org/test.json' };
    const request = mockApi({ code: 0, data: info }, protobufResponse(new Uint8Array([0x0a, 0x00])), {
      code: 0, data: { ...player, subtitle: { subtitles: [track] } },
    });
    expect(await fetchBilibiliSubtitles(part2)).toMatchObject({ status: 'error' });
    expect(request).toHaveBeenCalledTimes(3);
  });
});
