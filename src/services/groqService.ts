import axios, { AxiosError } from 'axios';
import type {
  AudienceTopic,
  CommentCategory,
  ContentOpportunities,
  RawComment,
  TokenUsage,
} from '../types/audience';
import { prepareCompactCommentsForAI, sanitizeValidIndexes } from '../utils/commentFilters';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const DEFAULT_GROQ_MODEL = 'llama-3.1-8b-instant';

function createGroqClient(apiKey: string) {
  return axios.create({
    baseURL: GROQ_BASE_URL,
    timeout: 60000,
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
  });
}

function formatGroqError(err: unknown, context: string): Error {
  if (axios.isAxiosError(err)) {
    const axErr = err as AxiosError<any>;
    const status = axErr.response?.status;
    const msg = axErr.response?.data?.error?.message || axErr.message;
    if (status === 401 || status === 403) {
      return new Error('Invalid or expired Groq API key. Please check your Groq key in API Settings.');
    }
    if (status === 429) {
      return new Error('Groq API rate limit exceeded. Wait a few seconds or lower the analysis comment limit.');
    }
    if (!axErr.response) {
      return new Error(`Network error while contacting Groq (${context}).`);
    }
    return new Error(`Groq error (${status}) during ${context}: ${msg}`);
  }
  return err instanceof Error ? err : new Error(`Unexpected Groq error during ${context}`);
}

function addUsage(acc: TokenUsage, next?: Partial<TokenUsage>): TokenUsage {
  if (!next) return acc;
  return {
    prompt_tokens: acc.prompt_tokens + (next.prompt_tokens || 0),
    completion_tokens: acc.completion_tokens + (next.completion_tokens || 0),
    total_tokens: acc.total_tokens + (next.total_tokens || 0),
  };
}

function safeParseJson<T>(rawText: string): T {
  try {
    return JSON.parse(rawText) as T;
  } catch {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      return JSON.parse(rawText.slice(start, end + 1)) as T;
    }
    throw new Error('Malformed JSON returned by Groq AI.');
  }
}

function filterAndRankChatModels(rawModels: any[]): string[] {
  const excluded = ['whisper', 'tts', 'orpheus', 'playai', 'guard', 'safeguard', 'vision'];
  const chatModels = rawModels
    .map((m) => String(m?.id || ''))
    .filter((id) => {
      if (!id) return false;
      const lower = id.toLowerCase();
      return !excluded.some((bad) => lower.includes(bad));
    });

  const score = (id: string) => {
    const l = id.toLowerCase();
    if (l === 'llama-3.1-8b-instant') return 100;
    if (l === 'llama-3.3-70b-versatile') return 95;
    if (l.startsWith('llama-3.1') || l.startsWith('llama-3.3')) return 90;
    if (l.includes('llama') && l.includes('instant')) return 85;
    if (l.includes('llama')) return 80;
    if (l.includes('gemma')) return 70;
    if (l.includes('qwen') || l.includes('mixtral')) return 60;
    return 10;
  };

  return chatModels.sort((a, b) => score(b) - score(a));
}

export async function fetchAvailableGroqModels(apiKey: string): Promise<string[]> {
  if (!apiKey.trim()) return [];
  try {
    const client = createGroqClient(apiKey);
    const res = await client.get('/models');
    return filterAndRankChatModels(res.data?.data || []);
  } catch {
    return [];
  }
}

export async function validateGroqKey(apiKey: string): Promise<string[]> {
  if (!apiKey.trim()) {
    throw new Error('Please enter a Groq API key.');
  }
  try {
    const client = createGroqClient(apiKey);
    const res = await client.get('/models');
    return filterAndRankChatModels(res.data?.data || []);
  } catch (err) {
    throw formatGroqError(err, 'API key validation');
  }
}

export interface FullAudienceAnalysisResult {
  analyzedCount: number;
  groups: Record<CommentCategory, number[]>;
  topics: AudienceTopic[];
  opportunities: ContentOpportunities;
  overallInsights: string;
  tokenUsage: TokenUsage;
}

const EMPTY_GROUPS = (): Record<CommentCategory, number[]> => ({
  positive: [],
  negative: [],
  neutral: [],
  questions: [],
  suggestions: [],
  confusion: [],
  excitement: [],
  frustration: [],
  controversy: [],
});

function isModelRetryableError(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return false;
  const status = err.response?.status;
  const msg = String(err.response?.data?.error?.message || '').toLowerCase();
  if (status === 404) return true;
  if (
    status === 400 &&
    (msg.includes('terms acceptance') ||
      msg.includes('does not exist') ||
      msg.includes('not supported') ||
      msg.includes('decommissioned') ||
      msg.includes('json'))
  ) {
    return true;
  }
  return false;
}

async function postChatWithModelFallback(
  client: ReturnType<typeof createGroqClient>,
  apiKey: string,
  preferredModel: string,
  body: Record<string, any>
) {
  try {
    return await client.post('/chat/completions', { ...body, model: preferredModel });
  } catch (err) {
    if (!isModelRetryableError(err)) throw err;

    const models = await fetchAvailableGroqModels(apiKey);
    const candidates = models.filter((m) => m !== preferredModel).slice(0, 5);
    let lastErr: unknown = err;

    for (const candidate of candidates) {
      try {
        const res = await client.post('/chat/completions', { ...body, model: candidate });
        try {
          const raw = localStorage.getItem('yt_ai_api_keys_v1');
          if (raw) {
            const parsed = JSON.parse(raw);
            localStorage.setItem('yt_ai_api_keys_v1', JSON.stringify({ ...parsed, groqModel: candidate }));
          }
        } catch {}
        return res;
      } catch (retryErr) {
        lastErr = retryErr;
        if (!isModelRetryableError(retryErr)) throw retryErr;
      }
    }
    throw lastErr;
  }
}

export interface GroqAnalysisCheckpoint {
  completedBatches: number;
  totalBatches: number;
  groups: Record<CommentCategory, number[]>;
  tokenUsage: TokenUsage;
}

export async function analyzeAudienceWithGroq(
  apiKey: string,
  comments: RawComment[],
  researchTopic: string,
  analysisLimit: number,
  model = DEFAULT_GROQ_MODEL,
  onProgress?: (msg: string) => void,
  resumeState?: GroqAnalysisCheckpoint | null,
  onCheckpoint?: (cp: GroqAnalysisCheckpoint) => void
): Promise<FullAudienceAnalysisResult> {
  const client = createGroqClient(apiKey);
  const compact = prepareCompactCommentsForAI(comments, analysisLimit);
  if (compact.length === 0) {
    throw new Error('No valid comments available to analyze.');
  }

  const maxValidIndex = comments.length - 1;
  let totalUsage: TokenUsage = resumeState?.tokenUsage
    ? { ...resumeState.tokenUsage }
    : { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

  // Analysis A: Comment Classification in batches of 40 for token & accuracy safety
  const groups: Record<CommentCategory, number[]> = resumeState?.groups
    ? { ...EMPTY_GROUPS(), ...resumeState.groups }
    : EMPTY_GROUPS();
  const batchSize = 40;
  const totalBatches = Math.ceil(compact.length / batchSize);
  const startBatch = resumeState?.completedBatches || 0;

  for (let b = startBatch; b < totalBatches; b++) {
    const batch = compact.slice(b * batchSize, (b + 1) * batchSize);
    onProgress?.(`Classifying comments (batch ${b + 1}/${totalBatches})...`);

    try {
      const res = await postChatWithModelFallback(client, apiKey, model, {
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You classify YouTube comments by their numeric index. Return ONLY compact JSON with a "groups" object mapping category keys ("positive","negative","neutral","questions","suggestions","confusion","excitement","frustration","controversy") to arrays of integer comment indexes. A comment index may appear in multiple relevant categories. Never return comment text.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              research_topic: researchTopic || 'General audience analysis',
              comments: batch,
            }),
          },
        ],
      });

      totalUsage = addUsage(totalUsage, res.data?.usage);
      const parsed = safeParseJson<{ groups?: Partial<Record<CommentCategory, unknown>> }>(
        res.data?.choices?.[0]?.message?.content || '{}'
      );

      if (parsed.groups) {
        (Object.keys(groups) as CommentCategory[]).forEach((cat) => {
          const valid = sanitizeValidIndexes(parsed.groups?.[cat], maxValidIndex);
          groups[cat] = Array.from(new Set([...groups[cat], ...valid]));
        });
      }

      onCheckpoint?.({
        completedBatches: b + 1,
        totalBatches,
        groups: { ...groups },
        tokenUsage: { ...totalUsage },
      });
    } catch (err) {
      throw formatGroqError(err, `comment classification batch ${b + 1}`);
    }
  }

  // Analysis B: Audience Demand, Topics & Content Opportunities
  onProgress?.('Extracting audience topics & content opportunities...');
  let topics: AudienceTopic[] = [];
  let overallInsights = '';
  let opportunities: ContentOpportunities = {
    suggested_titles: [],
    video_concepts: [],
    reaction_angles: [],
    news_commentary: [],
    video_outlines: [],
    community_posts: [],
  };

  try {
    const res = await postChatWithModelFallback(client, apiKey, model, {
      temperature: 0.35,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `You are a YouTube audience intelligence strategist. Analyze the indexed comments and return ONLY valid JSON with this exact shape:
{
  "overall_insights": "Concise 2-4 sentence summary of what the audience is discussing and asking for.",
  "topics": [
    {
      "title": "Topic title",
      "reason": "Why viewers are discussing this",
      "comment_indexes": [0, 2],
      "suggested_angle": "Actionable follow-up angle"
    }
  ],
  "opportunities": {
    "suggested_titles": ["Title 1", "Title 2"],
    "video_concepts": [{ "title": "...", "concept": "...", "comment_indexes": [0] }],
    "reaction_angles": [{ "angle": "...", "hook": "...", "comment_indexes": [1] }],
    "news_commentary": [{ "headline": "...", "angle": "...", "comment_indexes": [2] }],
    "video_outlines": [{ "title": "...", "bullets": ["..."], "comment_indexes": [0, 3] }],
    "community_posts": [{ "draft": "...", "comment_indexes": [4] }]
  }
}
Use ONLY valid integer comment_indexes from the input.`,
        },
        {
          role: 'user',
          content: JSON.stringify({
            research_topic: researchTopic || 'General audience demand & follow-up opportunities',
            comments: compact,
          }),
        },
      ],
    });

    totalUsage = addUsage(totalUsage, res.data?.usage);
    const parsed = safeParseJson<any>(res.data?.choices?.[0]?.message?.content || '{}');

    overallInsights = typeof parsed.overall_insights === 'string' ? parsed.overall_insights : '';

    if (Array.isArray(parsed.topics)) {
      topics = parsed.topics
        .filter((t: any) => t && typeof t.title === 'string')
        .map((t: any) => ({
          title: t.title,
          reason: typeof t.reason === 'string' ? t.reason : '',
          comment_indexes: sanitizeValidIndexes(t.comment_indexes, maxValidIndex),
          suggested_angle: typeof t.suggested_angle === 'string' ? t.suggested_angle : '',
        }));
    }

    const opp = parsed.opportunities || {};
    opportunities = {
      suggested_titles: Array.isArray(opp.suggested_titles)
        ? opp.suggested_titles.filter((x: any) => typeof x === 'string')
        : [],
      video_concepts: Array.isArray(opp.video_concepts)
        ? opp.video_concepts.map((x: any) => ({
            title: String(x?.title || ''),
            concept: String(x?.concept || ''),
            comment_indexes: sanitizeValidIndexes(x?.comment_indexes, maxValidIndex),
          }))
        : [],
      reaction_angles: Array.isArray(opp.reaction_angles)
        ? opp.reaction_angles.map((x: any) => ({
            angle: String(x?.angle || ''),
            hook: String(x?.hook || ''),
            comment_indexes: sanitizeValidIndexes(x?.comment_indexes, maxValidIndex),
          }))
        : [],
      news_commentary: Array.isArray(opp.news_commentary)
        ? opp.news_commentary.map((x: any) => ({
            headline: String(x?.headline || ''),
            angle: String(x?.angle || ''),
            comment_indexes: sanitizeValidIndexes(x?.comment_indexes, maxValidIndex),
          }))
        : [],
      video_outlines: Array.isArray(opp.video_outlines)
        ? opp.video_outlines.map((x: any) => ({
            title: String(x?.title || ''),
            bullets: Array.isArray(x?.bullets) ? x.bullets.map(String) : [],
            comment_indexes: sanitizeValidIndexes(x?.comment_indexes, maxValidIndex),
          }))
        : [],
      community_posts: Array.isArray(opp.community_posts)
        ? opp.community_posts.map((x: any) => ({
            draft: String(x?.draft || ''),
            comment_indexes: sanitizeValidIndexes(x?.comment_indexes, maxValidIndex),
          }))
        : [],
    };
  } catch (err) {
    throw formatGroqError(err, 'audience topic & opportunity extraction');
  }

  return {
    analyzedCount: compact.length,
    groups,
    topics,
    opportunities,
    overallInsights,
    tokenUsage: totalUsage,
  };
}

export async function contextualSearchCommentsWithGroq(
  apiKey: string,
  comments: RawComment[],
  query: string,
  limit = 120,
  model = DEFAULT_GROQ_MODEL
): Promise<{ comment_indexes: number[]; summary: string; usage?: TokenUsage }> {
  const client = createGroqClient(apiKey);
  const compact = prepareCompactCommentsForAI(comments, limit);
  const maxValidIndex = comments.length - 1;

  try {
    const res = await postChatWithModelFallback(client, apiKey, model, {
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Find all comments that contextually match the user search intent even if the exact keywords are absent. Treat any claims or allegations in comments strictly as unverified viewer opinions, never established facts. Return ONLY JSON: { "comment_indexes": [0, 3], "summary": "Brief objective summary of matching viewer comments." }',
        },
        {
          role: 'user',
          content: JSON.stringify({ query, comments: compact }),
        },
      ],
    });

    const parsed = safeParseJson<{ comment_indexes?: unknown; summary?: string }>(
      res.data?.choices?.[0]?.message?.content || '{}'
    );

    return {
      comment_indexes: sanitizeValidIndexes(parsed.comment_indexes, maxValidIndex),
      summary:
        typeof parsed.summary === 'string'
          ? parsed.summary
          : 'Contextual matches found in viewer comments (unverified user opinions).',
      usage: res.data?.usage,
    };
  } catch (err) {
    throw formatGroqError(err, 'contextual comment search');
  }
}
