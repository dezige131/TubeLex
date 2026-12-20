// Existing YouTube keys stay unchanged. Include the part in both wordbook and AI cache keys.
const BILIBILI_ID = /^(?:BV[a-zA-Z0-9]{10}|av[1-9]\d*)$/;

export function extractBilibiliVideoId(url: string): string | null {
  try {
    const { origin, pathname, searchParams } = new URL(url);
    const id = /^\/video\/([^/]+)\/?$/.exec(pathname)?.[1];
    if (origin !== 'https://www.bilibili.com' || !id || !BILIBILI_ID.test(id)) return null;
    const page = Number(searchParams.get('p') || 1);
    return Number.isSafeInteger(page) && page > 0 ? `bilibili:${id}:${page}` : null;
  } catch {
    return null;
  }
}

export function parseBilibiliVideoId(videoId: string) {
  const [platform, id, part, extra] = videoId.split(':');
  const page = Number(part);
  if (platform !== 'bilibili' || !id || !BILIBILI_ID.test(id) || extra !== undefined) return null;
  if (!Number.isSafeInteger(page) || page < 1) return null;
  return { id, page };
}

export function buildVideoTimestampUrl(videoId: string, seconds: number): string {
  const sec = Math.max(0, Math.floor(seconds));
  const bili = parseBilibiliVideoId(videoId);
  if (bili) return `https://www.bilibili.com/video/${bili.id}/?p=${bili.page}&t=${sec}`;
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${sec}s`;
}
