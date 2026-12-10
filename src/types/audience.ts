export type CommentCategory =
  | 'positive'
  | 'negative'
  | 'neutral'
  | 'questions'
  | 'suggestions'
  | 'confusion'
  | 'excitement'
  | 'frustration'
  | 'controversy';

export const COMMENT_CATEGORIES: { key: CommentCategory; label: string; color: string }[] = [
  { key: 'positive', label: 'Positive', color: '#22c55e' },
  { key: 'negative', label: 'Negative', color: '#ef4444' },
  { key: 'neutral', label: 'Neutral', color: '#9ca3af' },
  { key: 'questions', label: 'Questions', color: '#3b82f6' },
  { key: 'suggestions', label: 'Suggestions', color: '#a855f7' },
  { key: 'confusion', label: 'Confusion', color: '#eab308' },
  { key: 'excitement', label: 'Excitement', color: '#ec4899' },
  { key: 'frustration', label: 'Frustration', color: '#f97316' },
  { key: 'controversy', label: 'Controversy', color: '#f43f5e' },
];

export interface RawComment {
  index: number;
  id: string;
  author: string;
  text: string;
  likeCount: number;
  publishedAt?: string;
  replyCount?: number;
}

export interface VideoInfo {
  videoId: string;
  normalizedUrl: string;
  title: string;
  channelName: string;
  thumbnailUrl: string;
  viewCount?: string;
  publishedAt?: string;
}

export interface RawVideoDataset {
  videoId: string;
  normalizedUrl: string;
  videoInfo: VideoInfo;
  comments: RawComment[];
  transcript: string | null;
  fetchedAt: number;
  datasetVersion: number;
}

export interface AudienceTopic {
  title: string;
  reason: string;
  comment_indexes: number[];
  suggested_angle: string;
}

export interface ContentOpportunities {
  suggested_titles: string[];
  video_concepts: { title: string; concept: string; comment_indexes: number[] }[];
  reaction_angles: { angle: string; hook: string; comment_indexes: number[] }[];
  news_commentary: { headline: string; angle: string; comment_indexes: number[] }[];
  video_outlines: { title: string; bullets: string[]; comment_indexes: number[] }[];
  community_posts: { draft: string; comment_indexes: number[] }[];
}

export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface ResearchSettings {
  researchTopic: string;
  keywordFilters: string[];
  analysisLimit: number; // e.g. 20 (testing), 50 (dev), 150 (full)
}

export interface ContextualSearchCacheEntry {
  query: string;
  comment_indexes: number[];
  summary: string;
  createdAt: number;
  usage?: TokenUsage;
}

export interface ResearchHistoryRecord {
  id: string;
  cacheKey: string;
  videoId: string;
  normalizedUrl: string;
  videoInfo: VideoInfo;
  datasetVersion: number;
  researchTopic: string;
  settings: ResearchSettings;
  analyzedCount: number;
  totalCommentsCount: number;
  groups: Record<CommentCategory, number[]>;
  topics: AudienceTopic[];
  opportunities: ContentOpportunities;
  overallInsights: string;
  tokenUsage: TokenUsage;
  contextualSearches: ContextualSearchCacheEntry[];
  analyzedAt: number;
  status: 'partial' | 'completed';
  pendingStepLabel?: string;
  groqCheckpoint?: {
    completedBatches: number;
    totalBatches: number;
    groups: Record<CommentCategory, number[]>;
    tokenUsage: TokenUsage;
  } | null;
}

export interface ApiKeysConfig {
  monidApiKey: string;
  groqApiKey: string;
  groqModel?: string;
}
