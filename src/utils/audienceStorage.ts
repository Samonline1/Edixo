import type {
  ApiKeysConfig,
  ContextualSearchCacheEntry,
  RawVideoDataset,
  ResearchHistoryRecord,
  ResearchSettings,
} from '../types/audience';
import type { GroqAnalysisCheckpoint } from '../services/groqService';

const KEYS_STORAGE = 'yt_ai_api_keys_v1';
const RAW_DATASET_STORAGE = 'yt_ai_raw_datasets_v1';
const HISTORY_STORAGE = 'yt_ai_research_history_v1';
const PENDING_CHECKPOINT_STORAGE = 'yt_ai_pending_checkpoint_v1';

export interface PendingAnalysisCheckpoint {
  url: string;
  videoId: string;
  settings: ResearchSettings;
  groqCheckpoint: GroqAnalysisCheckpoint | null;
  failedStepLabel: string;
  updatedAt: number;
}

export function loadPendingCheckpoint(): PendingAnalysisCheckpoint | null {
  try {
    const raw = localStorage.getItem(PENDING_CHECKPOINT_STORAGE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function savePendingCheckpoint(cp: PendingAnalysisCheckpoint): void {
  localStorage.setItem(PENDING_CHECKPOINT_STORAGE, JSON.stringify(cp));
}

export function clearPendingCheckpoint(): void {
  localStorage.removeItem(PENDING_CHECKPOINT_STORAGE);
}

export function loadApiKeys(): ApiKeysConfig | null {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.monidApiKey || !parsed?.groqApiKey) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveApiKeys(config: ApiKeysConfig): void {
  localStorage.setItem(KEYS_STORAGE, JSON.stringify(config));
}

export function clearApiKeys(): void {
  localStorage.removeItem(KEYS_STORAGE);
}

export function buildAnalysisCacheKey(
  videoId: string,
  datasetVersion: number,
  settings: ResearchSettings
): string {
  const topicNorm = settings.researchTopic.trim().toLowerCase() || '__general__';
  return `${videoId}::v${datasetVersion}::${topicNorm}::limit${settings.analysisLimit}`;
}

function safeText(val: any, fallback: string): string {
  if (typeof val === 'string') return val.trim() || fallback;
  if (val && typeof val === 'object') {
    const candidate = val.displayName || val.name || val.handle || val.title || val.text;
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return fallback;
}

export function loadAllRawDatasets(): Record<string, RawVideoDataset> {
  try {
    const raw = localStorage.getItem(RAW_DATASET_STORAGE);
    const parsed: Record<string, RawVideoDataset> = raw ? JSON.parse(raw) : {};
    for (const key of Object.keys(parsed)) {
      const ds = parsed[key];
      if (ds?.videoInfo) {
        ds.videoInfo.title = safeText(ds.videoInfo.title, `YouTube Video (${ds.videoId})`);
        ds.videoInfo.channelName = safeText(ds.videoInfo.channelName, 'YouTube Channel');
      }
      if (Array.isArray(ds?.comments)) {
        ds.comments = ds.comments.map((c) => ({
          ...c,
          author: safeText(c.author, 'Viewer'),
        }));
      }
    }
    return parsed;
  } catch {
    return {};
  }
}

export function getRawDataset(videoId: string): RawVideoDataset | null {
  const all = loadAllRawDatasets();
  return all[videoId] || null;
}

export function saveRawDataset(dataset: RawVideoDataset): void {
  const all = loadAllRawDatasets();
  all[dataset.videoId] = dataset;
  localStorage.setItem(RAW_DATASET_STORAGE, JSON.stringify(all));
}

export function loadResearchHistory(): ResearchHistoryRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE);
    const list: ResearchHistoryRecord[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list
      .map((item) => ({
        ...item,
        videoInfo: item.videoInfo
          ? {
              ...item.videoInfo,
              title: safeText(item.videoInfo.title, `YouTube Video (${item.videoId})`),
              channelName: safeText(item.videoInfo.channelName, 'YouTube Channel'),
            }
          : item.videoInfo,
      }))
      .sort((a, b) => b.analyzedAt - a.analyzedAt);
  } catch {
    return [];
  }
}

export function findCachedResearch(cacheKey: string): ResearchHistoryRecord | null {
  const list = loadResearchHistory();
  return list.find((item) => item.cacheKey === cacheKey) || null;
}

export function saveResearchRecord(record: ResearchHistoryRecord): ResearchHistoryRecord[] {
  const list = loadResearchHistory().filter((r) => r.id !== record.id && r.cacheKey !== record.cacheKey);
  const updated = [record, ...list];
  localStorage.setItem(HISTORY_STORAGE, JSON.stringify(updated));
  return updated;
}

export function appendContextualSearchCache(
  recordId: string,
  entry: ContextualSearchCacheEntry
): ResearchHistoryRecord[] {
  const list = loadResearchHistory();
  const updated = list.map((rec) => {
    if (rec.id !== recordId) return rec;
    const filtered = (rec.contextualSearches || []).filter(
      (s) => s.query.trim().toLowerCase() !== entry.query.trim().toLowerCase()
    );
    return {
      ...rec,
      contextualSearches: [entry, ...filtered],
    };
  });
  localStorage.setItem(HISTORY_STORAGE, JSON.stringify(updated));
  return updated;
}

export function deleteResearchRecord(recordId: string): ResearchHistoryRecord[] {
  const list = loadResearchHistory();
  const target = list.find((r) => r.id === recordId);
  const remaining = list.filter((r) => r.id !== recordId);
  localStorage.setItem(HISTORY_STORAGE, JSON.stringify(remaining));

  // If no remaining history record references this videoId, clean up raw cached dataset
  if (target && !remaining.some((r) => r.videoId === target.videoId)) {
    const datasets = loadAllRawDatasets();
    delete datasets[target.videoId];
    localStorage.setItem(RAW_DATASET_STORAGE, JSON.stringify(datasets));
  }

  return remaining;
}
