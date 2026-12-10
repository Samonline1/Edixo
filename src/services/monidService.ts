import axios, { AxiosError } from 'axios';
import type { RawComment, RawVideoDataset, VideoInfo } from '../types/audience';

const MONID_BASE_URL = import.meta.env.DEV ? '/api/monid' : 'https://api.monid.ai';

interface MonidCandidate {
  provider: string;
  endpoint: string;
  score?: number;
  [key: string]: any;
}

function createMonidClient(apiKey: string) {
  return axios.create({
    baseURL: MONID_BASE_URL,
    timeout: 45000,
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
  });
}

function formatMonidError(err: unknown, context: string): Error {
  if (axios.isAxiosError(err)) {
    const axErr = err as AxiosError<any>;
    const status = axErr.response?.status;
    const msg =
      axErr.response?.data?.error?.message ||
      axErr.response?.data?.message ||
      axErr.response?.data?.error ||
      axErr.message;

    if (status === 401 || status === 403) {
      return new Error('Invalid or expired Monid API key. Please check your Monid key in API Settings.');
    }
    if (status === 429) {
      return new Error('Monid API rate limit exceeded. Please wait a moment and try again.');
    }
    if (!axErr.response) {
      return new Error(`Network error while contacting Monid (${context}). Check your connection or CORS/proxy.`);
    }
    return new Error(`Monid error (${status}) during ${context}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
  }
  return err instanceof Error ? err : new Error(`Unexpected Monid error during ${context}`);
}

export async function validateMonidKey(apiKey: string): Promise<boolean> {
  if (!apiKey.trim()) {
    throw new Error('Please enter a Monid API key.');
  }
  try {
    const client = createMonidClient(apiKey);
    await client.post('/v1/discover', { query: 'youtube comments' });
    return true;
  } catch (err) {
    throw formatMonidError(err, 'API key validation');
  }
}

async function discoverEndpoint(
  client: ReturnType<typeof createMonidClient>,
  query: string
): Promise<MonidCandidate | null> {
  const res = await client.post('/v1/discover', { query });
  const raw = res.data;
  const list: any[] =
    (Array.isArray(raw) && raw) ||
    raw?.results ||
    raw?.tools ||
    raw?.endpoints ||
    raw?.data ||
    [];

  if (!Array.isArray(list) || list.length === 0) return null;

  // Prefer endpoints mentioning youtube & free/tikhub, or top ranked result
  const normalized: MonidCandidate[] = list
    .map((item) => ({
      provider: item.provider || item.provider_name || item.source || '',
      endpoint: item.endpoint || item.path || item.route || '',
      ...item,
    }))
    .filter((item) => item.provider && item.endpoint);

  if (normalized.length === 0) return null;

  const preferred =
    normalized.find((c) => c.endpoint.toLowerCase().includes('youtube') && c.endpoint.toLowerCase().includes('free')) ||
    normalized.find((c) => c.endpoint.toLowerCase().includes('youtube')) ||
    normalized[0];

  return preferred;
}

async function inspectAndBuildInput(
  client: ReturnType<typeof createMonidClient>,
  candidate: MonidCandidate,
  videoId: string,
  normalizedUrl: string,
  extraPrefs: Record<string, any> = {}
): Promise<Record<string, any>> {
  let schemaProps: Record<string, any> = {};
  let requiredFields: string[] = [];

  try {
    const res = await client.post('/v1/inspect', {
      provider: candidate.provider,
      endpoint: candidate.endpoint,
    });
    const d = res.data || {};
    const schema =
      d.input_schema ||
      d.inputSchema ||
      d.endpoint?.input_schema ||
      d.endpoint?.inputSchema ||
      d.schema?.input ||
      d.schema?.body ||
      d.input ||
      d.body ||
      d.parameters ||
      d.schema ||
      {};

    schemaProps = schema?.properties || schema || {};
    if (Array.isArray(schema?.required)) {
      requiredFields = schema.required;
    }
  } catch {
    // Fallback if inspect returns minimal metadata; still construct safe defaults below
  }

  const input: Record<string, any> = {};
  const keys = new Set([...Object.keys(schemaProps), ...requiredFields]);

  for (const key of keys) {
    const lower = key.toLowerCase();
    if (lower === 'video' || lower === 'videourl' || lower === 'video_url' || lower === 'url' || lower === 'link') {
      input[key] = normalizedUrl;
    } else if (lower === 'videoid' || lower === 'video_id' || lower === 'id' || lower === 'v') {
      input[key] = videoId;
    } else if (lower === 'sort' || lower === 'sortby' || lower === 'sort_by' || lower === 'order') {
      input[key] = extraPrefs.sort ?? 'top';
    } else if (lower === 'limit' || lower === 'maxresults' || lower === 'max_results' || lower === 'count') {
      input[key] = extraPrefs.limit ?? 100;
    } else if (extraPrefs[key] !== undefined) {
      input[key] = extraPrefs[key];
    }
  }

  // If schema inspection returned no recognizable URL/ID fields, provide standard fallback
  const hasVideoIdentifier = Object.keys(input).some((k) =>
    ['video', 'videourl', 'video_url', 'url', 'link', 'videoid', 'video_id', 'id', 'v'].includes(k.toLowerCase())
  );
  if (!hasVideoIdentifier) {
    if (candidate.endpoint.toLowerCase().includes('/free/youtube')) {
      input.video = normalizedUrl;
    } else {
      input.videoUrl = normalizedUrl;
    }
  }

  return input;
}

function extractDisplayString(val: any, fallback: string): string {
  if (typeof val === 'string') return val.trim() || fallback;
  if (val && typeof val === 'object') {
    const candidate = val.displayName || val.name || val.handle || val.title || val.text;
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return fallback;
}

function unwrapMonidResult(payload: any): any {
  if (!payload) return null;
  return payload.result ?? payload.data ?? payload.output ?? payload;
}

function extractCommentsFromResponse(raw: any): RawComment[] {
  const root = unwrapMonidResult(raw);
  const candidates: any[] =
    (Array.isArray(root) && root) ||
    root?.comments ||
    root?.items ||
    root?.data?.comments ||
    root?.data?.items ||
    root?.results ||
    root?.thread ||
    [];

  if (!Array.isArray(candidates)) return [];

  const parsed: RawComment[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const item = candidates[i];
    const snippet = item?.snippet?.topLevelComment?.snippet || item?.snippet || item;
    const text =
      snippet?.textOriginal ||
      snippet?.textDisplay ||
      item?.text ||
      item?.comment ||
      item?.content ||
      item?.body ||
      '';

    if (typeof text !== 'string' || !text.trim()) continue;

    parsed.push({
      index: parsed.length,
      id: String(item?.id || item?.commentId || `comment-${parsed.length}`),
      author: extractDisplayString(
        snippet?.authorDisplayName ||
          item?.author ||
          item?.authorName ||
          item?.user?.name ||
          item?.username,
        'Viewer'
      ),
      text: text.trim(),
      likeCount: Number(snippet?.likeCount ?? item?.likeCount ?? item?.likes ?? 0) || 0,
      publishedAt: snippet?.publishedAt || item?.publishedAt || item?.createdAt || undefined,
      replyCount: Number(item?.replyCount ?? item?.snippet?.totalReplyCount ?? 0) || 0,
    });
  }

  return parsed;
}

async function fetchFallbackOEmbedInfo(videoId: string, normalizedUrl: string): Promise<VideoInfo> {
  const fallback: VideoInfo = {
    videoId,
    normalizedUrl,
    title: `YouTube Video (${videoId})`,
    channelName: 'YouTube Channel',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
  try {
    const res = await axios.get(`https://www.youtube.com/oembed?url=${encodeURIComponent(normalizedUrl)}&format=json`, {
      timeout: 8000,
    });
    if (res.data) {
      return {
        videoId,
        normalizedUrl,
        title: res.data.title || fallback.title,
        channelName: res.data.author_name || fallback.channelName,
        thumbnailUrl: res.data.thumbnail_url || fallback.thumbnailUrl,
      };
    }
  } catch {
    // Non-fatal fallback
  }
  return fallback;
}

export async function fetchYouTubeDatasetViaMonid(
  apiKey: string,
  videoId: string,
  normalizedUrl: string,
  onProgress?: (msg: string) => void
): Promise<RawVideoDataset> {
  const client = createMonidClient(apiKey);

  // 1. Discover & run YouTube Comments endpoint
  onProgress?.('Discovering Monid YouTube comments endpoint...');
  let commentsCandidate: MonidCandidate | null = null;
  try {
    commentsCandidate = await discoverEndpoint(client, 'youtube comments');
  } catch (err) {
    throw formatMonidError(err, 'discovering YouTube comments endpoint');
  }

  if (!commentsCandidate) {
    throw new Error('Could not discover a YouTube comments endpoint on Monid.');
  }

  onProgress?.(`Inspecting ${commentsCandidate.provider} ${commentsCandidate.endpoint}...`);
  const commentsInput = await inspectAndBuildInput(client, commentsCandidate, videoId, normalizedUrl, {
    sort: 'top',
    limit: 150,
  });

  onProgress?.('Fetching comments from YouTube via Monid...');
  let commentsRes: any;
  try {
    const res = await client.post('/v1/run', {
      provider: commentsCandidate.provider,
      endpoint: commentsCandidate.endpoint,
      input: commentsInput,
    });
    commentsRes = res.data;
  } catch (err) {
    throw formatMonidError(err, 'fetching YouTube comments');
  }

  const comments = extractCommentsFromResponse(commentsRes);
  if (comments.length === 0) {
    throw new Error('No comments were returned for this video (comments may be disabled or unavailable).');
  }

  // 2. Fetch Video Info (Monid or oEmbed fallback)
  onProgress?.('Fetching video details...');
  let videoInfo = await fetchFallbackOEmbedInfo(videoId, normalizedUrl);
  try {
    const infoCandidate = await discoverEndpoint(client, 'youtube video info');
    if (infoCandidate) {
      const infoInput = await inspectAndBuildInput(client, infoCandidate, videoId, normalizedUrl);
      const infoRes = await client.post('/v1/run', {
        provider: infoCandidate.provider,
        endpoint: infoCandidate.endpoint,
        input: infoInput,
      });
      const root = unwrapMonidResult(infoRes.data);
      const v = root?.video || root?.data || root;
      if (v && (v.title || v.channelTitle || v.channelName || v.author)) {
        videoInfo = {
          videoId,
          normalizedUrl,
          title: extractDisplayString(v.title, videoInfo.title),
          channelName: extractDisplayString(
            v.channelTitle || v.channelName || v.author,
            videoInfo.channelName
          ),
          thumbnailUrl: extractDisplayString(
            v.thumbnail || v.thumbnailUrl || v.thumbnails?.[0]?.url,
            videoInfo.thumbnailUrl
          ),
          viewCount: v.viewCount ? String(v.viewCount) : undefined,
          publishedAt: typeof v.publishedAt === 'string' ? v.publishedAt : undefined,
        };
      }
    }
  } catch {
    // Keep oEmbed video info if Monid video info endpoint is unavailable
  }

  return {
    videoId,
    normalizedUrl,
    videoInfo,
    comments,
    transcript: null,
    fetchedAt: Date.now(),
    datasetVersion: 1,
  };
}
