import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { QueryClientProvider, useMutation } from '@tanstack/react-query';
import {
  ArrowLeft,
  KeyRound,
  Search,
  Sparkles,
  MessageSquare,
  Lightbulb,
  BarChart3,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  AlertCircle,
  CheckCircle2,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  RotateCcw,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { v4 as uuidv4 } from 'uuid';
import { audienceQueryClient } from '../lib/queryClient';
import {
  COMMENT_CATEGORIES,
  type ApiKeysConfig,
  type CommentCategory,
  type RawComment,
  type RawVideoDataset,
  type ResearchHistoryRecord,
  type ResearchSettings,
} from '../types/audience';
import {
  appendContextualSearchCache,
  buildAnalysisCacheKey,
  clearPendingCheckpoint,
  deleteResearchRecord,
  findCachedResearch,
  getRawDataset,
  loadApiKeys,
  loadPendingCheckpoint,
  loadResearchHistory,
  savePendingCheckpoint,
  saveRawDataset,
  saveResearchRecord,
  type PendingAnalysisCheckpoint,
} from '../utils/audienceStorage';
import { filterCommentsByKeywords, normalizeYoutubeInput } from '../utils/commentFilters';
import { fetchYouTubeDatasetViaMonid } from '../services/monidService';
import { analyzeAudienceWithGroq, contextualSearchCommentsWithGroq } from '../services/groqService';
import ApiSetupScreen from '../components/audience/ApiSetupScreen';
import HistorySidebar from '../components/audience/HistorySidebar';
import HistoryDetailModal from '../components/audience/HistoryDetailModal';
import CommentCard from '../components/audience/CommentCard';

type DashboardTab = 'overview' | 'categories' | 'topics' | 'opportunities' | 'finder';

const PRESET_KEYWORDS = ['pricing', 'exposed', 'scam', 'controversy', 'misleading'];

function SupportingCommentsToggle({
  indexes,
  commentsByIndex,
}: {
  indexes: number[];
  commentsByIndex: Map<number, RawComment>;
}) {
  const [open, setOpen] = useState(false);
  const resolved = indexes
    .map((idx) => commentsByIndex.get(idx))
    .filter((c): c is RawComment => Boolean(c));

  if (resolved.length === 0) return null;

  return (
    <div className="mt-3 pt-2.5 border-t border-white/5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-xs font-semibold text-red-400 hover:text-red-300 flex items-center gap-1.5 transition"
      >
        <MessageSquare size={13} />
        {open ? 'Hide' : 'View'} {resolved.length} supporting {resolved.length === 1 ? 'comment' : 'comments'}
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>
      {open && (
        <div className="mt-2.5 space-y-2 max-h-64 overflow-y-auto custom-scrollbar pr-1">
          {resolved.map((c) => (
            <CommentCard key={c.id} comment={c} />
          ))}
        </div>
      )}
    </div>
  );
}

function AudienceIntelligenceInner() {
  const [apiKeys, setApiKeys] = useState<ApiKeysConfig | null>(() => loadApiKeys());
  const [showSetup, setShowSetup] = useState(false);

  const [history, setHistory] = useState<ResearchHistoryRecord[]>(() => loadResearchHistory());
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isInputOpen, setIsInputOpen] = useState(true);
  const [detailModalRecord, setDetailModalRecord] = useState<ResearchHistoryRecord | null>(null);

  // Active Research State
  const [activeRecord, setActiveRecord] = useState<ResearchHistoryRecord | null>(
    () => loadResearchHistory()[0] || null
  );
  const [activeDataset, setActiveDataset] = useState<RawVideoDataset | null>(() => {
    const first = loadResearchHistory()[0];
    return first ? getRawDataset(first.videoId) : null;
  });

  // Form Inputs
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [researchTopic, setResearchTopic] = useState('');
  const [keywordInput, setKeywordInput] = useState('');
  const [analysisLimit, setAnalysisLimit] = useState<number>(50);

  // UI & Tabs
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [selectedCategory, setSelectedCategory] = useState<'all' | CommentCategory>('all');
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedTitleIdx, setCopiedTitleIdx] = useState<number | null>(null);

  // Comment Finder State
  const [finderQuery, setFinderQuery] = useState('');
  const [finderMode, setFinderMode] = useState<'exact' | 'contextual'>('exact');
  const [contextualResult, setContextualResult] = useState<{
    query: string;
    comment_indexes: number[];
    summary: string;
  } | null>(null);
  const [pendingCheckpoint, setPendingCheckpoint] = useState<PendingAnalysisCheckpoint | null>(
    () => loadPendingCheckpoint()
  );

  const commentsByIndex = useMemo(() => {
    const map = new Map<number, RawComment>();
    if (activeDataset?.comments) {
      for (const c of activeDataset.comments) {
        map.set(c.index, c);
      }
    }
    return map;
  }, [activeDataset]);

  const researchMutation = useMutation({
    mutationFn: async ({
      url,
      topic,
      keywords,
      limit,
      forceRerun,
      resumeCheckpoint,
    }: {
      url: string;
      topic: string;
      keywords: string[];
      limit: number;
      forceRerun?: boolean;
      resumeCheckpoint?: PendingAnalysisCheckpoint | null;
    }) => {
      if (!apiKeys) throw new Error('API keys are not configured.');
      const normalized = normalizeYoutubeInput(url);
      if (!normalized) {
        throw new Error('Invalid YouTube URL or Video ID. Please paste a valid YouTube link.');
      }

      const settings: ResearchSettings = {
        researchTopic: topic.trim(),
        keywordFilters: keywords,
        analysisLimit: limit,
      };

      // Check existing dataset first to get datasetVersion
      let dataset = getRawDataset(normalized.videoId);
      const datasetVersion = dataset ? dataset.datasetVersion : 1;
      const cacheKey = buildAnalysisCacheKey(normalized.videoId, datasetVersion, settings);

      // Scenario 1: Same video + same config -> zero API calls (only if completed!)
      if (!forceRerun && !resumeCheckpoint) {
        const cached = findCachedResearch(cacheKey);
        if (cached && cached.status === 'completed' && dataset) {
          clearPendingCheckpoint();
          setPendingCheckpoint(null);
          return {
            record: cached,
            dataset,
            notice: 'Loaded from local research cache (0 API calls used).',
          };
        }
      }

      let notice = '';
      // Scenario 2 vs Scenario 3: Reuse Monid dataset if available
      if (!dataset) {
        dataset = await fetchYouTubeDatasetViaMonid(
          apiKeys.monidApiKey,
          normalized.videoId,
          normalized.normalizedUrl,
          (msg) => setProgressMsg(msg)
        );
        saveRawDataset(dataset);
        notice = `Fetched ${dataset.comments.length} comments via Monid & analyzed with Groq.`;
      } else {
        notice = `Reused ${dataset.comments.length} cached comments (skipped Monid) & ran Groq analysis.`;
      }

      const emptyGroups: Record<CommentCategory, number[]> = {
        positive: [],
        negative: [],
        neutral: [],
        questions: [],
        suggestions: [],
        confusion: [],
        excitement: [],
        frustration: [],
        controversy: [],
      };

      const existingPartial = findCachedResearch(cacheKey);
      const recordId = existingPartial?.id || uuidv4();

      // Save partial record immediately into History right after Monid succeeds
      const initialPartialRecord: ResearchHistoryRecord = {
        id: recordId,
        cacheKey,
        videoId: dataset.videoId,
        normalizedUrl: dataset.normalizedUrl,
        videoInfo: dataset.videoInfo,
        datasetVersion: dataset.datasetVersion,
        researchTopic: settings.researchTopic,
        settings,
        analyzedCount: 0,
        totalCommentsCount: dataset.comments.length,
        groups: resumeCheckpoint?.groqCheckpoint?.groups || existingPartial?.groups || emptyGroups,
        topics: existingPartial?.topics || [],
        opportunities: existingPartial?.opportunities || {
          suggested_titles: [],
          video_concepts: [],
          reaction_angles: [],
          news_commentary: [],
          video_outlines: [],
          community_posts: [],
        },
        overallInsights: existingPartial?.overallInsights || '',
        tokenUsage: resumeCheckpoint?.groqCheckpoint?.tokenUsage || {
          prompt_tokens: 0,
          completion_tokens: 0,
          total_tokens: 0,
        },
        contextualSearches: existingPartial?.contextualSearches || [],
        analyzedAt: Date.now(),
        status: 'partial',
        pendingStepLabel: resumeCheckpoint?.failedStepLabel || 'Classification Batch 1',
        groqCheckpoint: resumeCheckpoint?.groqCheckpoint || existingPartial?.groqCheckpoint || null,
      };

      setHistory(saveResearchRecord(initialPartialRecord));
      setActiveRecord(initialPartialRecord);
      setActiveDataset(dataset);

      // Save pending checkpoint right after Monid succeeds so Monid is never re-called on retry
      const baseCheckpoint: PendingAnalysisCheckpoint = resumeCheckpoint || {
        url: normalized.normalizedUrl,
        videoId: dataset.videoId,
        settings,
        groqCheckpoint: initialPartialRecord.groqCheckpoint || null,
        failedStepLabel: initialPartialRecord.pendingStepLabel || 'Classification Batch 1',
        updatedAt: Date.now(),
      };
      savePendingCheckpoint(baseCheckpoint);
      setPendingCheckpoint(baseCheckpoint);

      const analysis = await analyzeAudienceWithGroq(
        apiKeys.groqApiKey,
        dataset.comments,
        settings.researchTopic,
        settings.analysisLimit,
        apiKeys.groqModel,
        (msg) => setProgressMsg(msg),
        baseCheckpoint.groqCheckpoint || null,
        (groqCp) => {
          const nextLabel =
            groqCp.completedBatches < groqCp.totalBatches
              ? `Batch ${groqCp.completedBatches + 1}/${groqCp.totalBatches}`
              : 'Topics & Ideas';
          const updatedCp: PendingAnalysisCheckpoint = {
            url: normalized.normalizedUrl,
            videoId: dataset!.videoId,
            settings,
            groqCheckpoint: groqCp,
            failedStepLabel: nextLabel,
            updatedAt: Date.now(),
          };
          savePendingCheckpoint(updatedCp);
          setPendingCheckpoint(updatedCp);

          const updatedPartial: ResearchHistoryRecord = {
            ...initialPartialRecord,
            groups: groqCp.groups,
            tokenUsage: groqCp.tokenUsage,
            pendingStepLabel: nextLabel,
            groqCheckpoint: groqCp,
            analyzedAt: Date.now(),
          };
          setHistory(saveResearchRecord(updatedPartial));
          setActiveRecord(updatedPartial);
        }
      );

      const newRecord: ResearchHistoryRecord = {
        ...initialPartialRecord,
        analyzedCount: analysis.analyzedCount,
        groups: analysis.groups,
        topics: analysis.topics,
        opportunities: analysis.opportunities,
        overallInsights: analysis.overallInsights,
        tokenUsage: analysis.tokenUsage,
        analyzedAt: Date.now(),
        status: 'completed',
        pendingStepLabel: undefined,
        groqCheckpoint: null,
      };

      const updatedHistory = saveResearchRecord(newRecord);
      setHistory(updatedHistory);
      clearPendingCheckpoint();
      setPendingCheckpoint(null);

      return { record: newRecord, dataset, notice };
    },
    onSuccess: ({ record, dataset, notice }) => {
      setActiveRecord(record);
      setActiveDataset(dataset);
      setCacheNotice(notice);
      setErrorMsg(null);
      setProgressMsg(null);
      setContextualResult(null);
      setSelectedCategory('all');
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Research failed.');
      setProgressMsg(null);
    },
  });

  const contextualSearchMutation = useMutation({
    mutationFn: async (query: string) => {
      if (!apiKeys || !activeDataset || !activeRecord) {
        throw new Error('Load a video analysis first.');
      }
      const cleanQuery = query.trim();
      if (!cleanQuery) throw new Error('Enter a search query.');

      // Scenario 4: Check contextual search cache first
      const cached = (activeRecord.contextualSearches || []).find(
        (s) => s.query.toLowerCase() === cleanQuery.toLowerCase()
      );
      if (cached) {
        return {
          query: cached.query,
          comment_indexes: cached.comment_indexes,
          summary: `${cached.summary} (Loaded from local search cache)`,
        };
      }

      const res = await contextualSearchCommentsWithGroq(
        apiKeys.groqApiKey,
        activeDataset.comments,
        cleanQuery,
        Math.max(activeRecord.analyzedCount, 100),
        apiKeys.groqModel
      );

      const updatedHistory = appendContextualSearchCache(activeRecord.id, {
        query: cleanQuery,
        comment_indexes: res.comment_indexes,
        summary: res.summary,
        createdAt: Date.now(),
        usage: res.usage,
      });
      setHistory(updatedHistory);
      const updatedActive = updatedHistory.find((r) => r.id === activeRecord.id);
      if (updatedActive) setActiveRecord(updatedActive);

      return { query: cleanQuery, comment_indexes: res.comment_indexes, summary: res.summary };
    },
    onSuccess: (res) => {
      setContextualResult(res);
      setErrorMsg(null);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Contextual search failed.');
    },
  });

  const handleAnalyzeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setCacheNotice(null);
    const keywords = keywordInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    researchMutation.mutate({
      url: youtubeUrl,
      topic: researchTopic,
      keywords,
      limit: analysisLimit,
    });
  };

  const handleSelectHistory = (record: ResearchHistoryRecord) => {
    setActiveRecord(record);
    setActiveDataset(getRawDataset(record.videoId));
    setYoutubeUrl(record.normalizedUrl);
    setResearchTopic(record.researchTopic);
    setKeywordInput(record.settings.keywordFilters.join(', '));
    setAnalysisLimit(record.settings.analysisLimit);
    setContextualResult(null);
    setErrorMsg(null);
    if (record.status === 'partial') {
      const cp: PendingAnalysisCheckpoint = {
        url: record.normalizedUrl,
        videoId: record.videoId,
        settings: record.settings,
        groqCheckpoint: record.groqCheckpoint || null,
        failedStepLabel: record.pendingStepLabel || 'Classification Batch 1',
        updatedAt: record.analyzedAt,
      };
      savePendingCheckpoint(cp);
      setPendingCheckpoint(cp);
      setCacheNotice('Loaded partial Monid comments from history. Click Retry Step to run Groq.');
    } else {
      setCacheNotice('Loaded from research history (0 API calls used).');
    }
  };

  const handleRerunRecord = (record: ResearchHistoryRecord) => {
    setYoutubeUrl(record.normalizedUrl);
    setResearchTopic(record.researchTopic);
    setKeywordInput(record.settings.keywordFilters.join(', '));
    setAnalysisLimit(record.settings.analysisLimit);
    setErrorMsg(null);
    setCacheNotice(null);
    researchMutation.mutate({
      url: record.normalizedUrl,
      topic: record.researchTopic,
      keywords: record.settings.keywordFilters,
      limit: record.settings.analysisLimit,
      forceRerun: true,
    });
  };

  const handleDeleteRecord = (recordId: string) => {
    const remaining = deleteResearchRecord(recordId);
    setHistory(remaining);
    if (activeRecord?.id === recordId) {
      const next = remaining[0] || null;
      setActiveRecord(next);
      setActiveDataset(next ? getRawDataset(next.videoId) : null);
    }
  };

  // Chart Data for Overview
  const chartData = useMemo(() => {
    if (!activeRecord) return [];
    return COMMENT_CATEGORIES.map((cat) => ({
      name: cat.label,
      count: activeRecord.groups[cat.key]?.length || 0,
      color: cat.color,
    }));
  }, [activeRecord]);

  // Comments for selected category tab
  const displayedCategoryComments = useMemo(() => {
    if (!activeDataset || !activeRecord) return [];
    if (selectedCategory === 'all') return activeDataset.comments;
    const idxs = activeRecord.groups[selectedCategory] || [];
    return idxs
      .map((idx) => commentsByIndex.get(idx))
      .filter((c): c is RawComment => Boolean(c));
  }, [activeDataset, activeRecord, selectedCategory, commentsByIndex]);

  // Exact match comments for Comment Finder
  const exactFinderResults = useMemo(() => {
    if (!activeDataset) return [];
    const q = finderQuery.trim();
    if (!q) return activeDataset.comments.slice(0, 30);
    return filterCommentsByKeywords(activeDataset.comments, [q]);
  }, [activeDataset, finderQuery]);

  if (!apiKeys || showSetup) {
    return (
      <ApiSetupScreen
        initialKeys={apiKeys}
        onSave={(keys) => {
          setApiKeys(keys);
          setShowSetup(false);
        }}
        onCancel={apiKeys ? () => setShowSetup(false) : undefined}
      />
    );
  }

  const activeChips = Array.from(
    new Set([
      ...(activeRecord?.settings.keywordFilters || []),
      ...keywordInput
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      ...PRESET_KEYWORDS,
    ])
  ).slice(0, 10);

  return (
    <div className="flex flex-col h-[100dvh] bg-[#0f0f0f] text-white font-sans overflow-hidden">
      {/* SLIM TOP NAVBAR */}
      <header className="h-12 bg-gradient-to-r from-[#181818] via-[#141414] to-[#181818] border-b border-white/10 flex items-center justify-between px-3 md:px-4 shrink-0">
        <div className="flex items-center gap-1.5 md:gap-2 min-w-0">
          <button
            onClick={() => setIsHistoryOpen((v) => !v)}
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/5 transition shrink-0"
            title={isHistoryOpen ? 'Hide History' : 'Show History'}
          >
            {isHistoryOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
          </button>
          <Link
            to="/"
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-white/5 transition shrink-0"
            title="Back to Creator Tools"
          >
            <ArrowLeft size={17} />
          </Link>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-red-600 shadow-[0_0_8px_rgba(255,0,0,0.8)] shrink-0" />
            <span className="font-bold text-sm text-white truncate">
              YouTube <span className="text-red-500">Intelligence</span>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setIsInputOpen((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-[#222] hover:bg-[#2c2c2c] border border-white/10 text-neutral-300 transition"
            title={isInputOpen ? 'Hide Search Bar' : 'Show Search Bar'}
          >
            {isInputOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            <span className="hidden sm:inline">{isInputOpen ? 'Hide Input' : 'New Search'}</span>
          </button>
          <button
            onClick={() => setShowSetup(true)}
            className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-[#222] hover:bg-[#2c2c2c] border border-white/10 text-neutral-200 transition"
            title="API Keys & Model Settings"
          >
            <KeyRound size={14} className="text-red-500" />
            <span className="hidden sm:inline">API Keys</span>
          </button>
        </div>
      </header>

      {/* BODY */}
      <div className="flex flex-1 min-h-0 relative">
        {/* Mobile Slide-over History Drawer */}
        {isHistoryOpen && (
          <div className="md:hidden fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-xs"
              onClick={() => setIsHistoryOpen(false)}
            />
            <div className="relative z-50 h-full">
              <HistorySidebar
                history={history}
                activeRecordId={activeRecord?.id}
                onSelect={handleSelectHistory}
                onInspectDetail={(rec) => setDetailModalRecord(rec)}
                onRerun={handleRerunRecord}
                onDelete={handleDeleteRecord}
                onCloseMobile={() => setIsHistoryOpen(false)}
              />
            </div>
          </div>
        )}

        {/* Desktop Collapsible History Sidebar */}
        {isHistoryOpen && (
          <div className="hidden md:block h-full shrink-0">
            <HistorySidebar
              history={history}
              activeRecordId={activeRecord?.id}
              onSelect={handleSelectHistory}
              onInspectDetail={(rec) => setDetailModalRecord(rec)}
              onRerun={handleRerunRecord}
              onDelete={handleDeleteRecord}
            />
          </div>
        )}

        {/* MAIN WORKSPACE */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-gradient-to-b from-[#121212] to-[#0a0a0a]">
          {/* COLLAPSIBLE RESEARCH INPUT BAR */}
          {isInputOpen && (
            <form
              onSubmit={handleAnalyzeSubmit}
              className="bg-gradient-to-b from-[#1a1a1a] to-[#131313] border-b border-white/10 px-4 py-3 space-y-2.5 shrink-0"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                <div className="sm:col-span-2 lg:col-span-5">
                  <input
                    type="text"
                    required
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="Paste YouTube URL or Video ID..."
                    className="w-full bg-[#0d0d0d] border border-white/10 rounded-lg px-3 py-2 text-xs md:text-sm text-white outline-none focus:border-red-500 transition"
                  />
                </div>

                <div className="lg:col-span-3">
                  <input
                    type="text"
                    value={researchTopic}
                    onChange={(e) => setResearchTopic(e.target.value)}
                    placeholder="Topic (optional, e.g. AI tools)"
                    className="w-full bg-[#0d0d0d] border border-white/10 rounded-lg px-3 py-2 text-xs md:text-sm text-white outline-none focus:border-red-500 transition"
                  />
                </div>

                <div className="lg:col-span-2">
                  <input
                    type="text"
                    value={keywordInput}
                    onChange={(e) => setKeywordInput(e.target.value)}
                    placeholder="Keywords (optional)"
                    className="w-full bg-[#0d0d0d] border border-white/10 rounded-lg px-3 py-2 text-xs md:text-sm text-white outline-none focus:border-red-500 transition"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-2 flex gap-2">
                  <select
                    value={analysisLimit}
                    onChange={(e) => setAnalysisLimit(Number(e.target.value))}
                    className="w-28 lg:w-full bg-[#0d0d0d] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white outline-none focus:border-red-500 transition"
                    title="Comment batch limit"
                  >
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={150}>150</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-neutral-400 min-w-0">
                  {progressMsg && (
                    <span className="flex items-center gap-1.5 text-red-400 truncate">
                      <Loader2 size={13} className="animate-spin shrink-0" /> {progressMsg}
                    </span>
                  )}
                  {!progressMsg && cacheNotice && (
                    <span className="flex items-center gap-1.5 text-emerald-400 truncate">
                      <CheckCircle2 size={13} className="shrink-0" /> {cacheNotice}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  {pendingCheckpoint && (
                    <button
                      type="button"
                      disabled={researchMutation.isPending}
                      onClick={() => {
                        setErrorMsg(null);
                        setCacheNotice(null);
                        setYoutubeUrl(pendingCheckpoint.url);
                        setResearchTopic(pendingCheckpoint.settings.researchTopic);
                        setKeywordInput(pendingCheckpoint.settings.keywordFilters.join(', '));
                        setAnalysisLimit(pendingCheckpoint.settings.analysisLimit);
                        researchMutation.mutate({
                          url: pendingCheckpoint.url,
                          topic: pendingCheckpoint.settings.researchTopic,
                          keywords: pendingCheckpoint.settings.keywordFilters,
                          limit: pendingCheckpoint.settings.analysisLimit,
                          resumeCheckpoint: pendingCheckpoint,
                        });
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-semibold text-xs transition disabled:opacity-50"
                      title={`Retry Step (${pendingCheckpoint.failedStepLabel})`}
                    >
                      <RotateCcw size={13} />
                      <span className="hidden sm:inline">Retry ({pendingCheckpoint.failedStepLabel})</span>
                      <span className="sm:hidden">Retry</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={researchMutation.isPending}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-xs md:text-sm transition disabled:opacity-50 shadow-sm shadow-red-600/30"
                  >
                    {researchMutation.isPending ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Sparkles size={14} />
                    )}
                    <span>Analyze</span>
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-xs text-red-300 flex items-center gap-2">
                  <AlertCircle size={14} className="shrink-0" />
                  <span className="break-words">{errorMsg}</span>
                </div>
              )}
            </form>
          )}

          {/* DASHBOARD CONTENT */}
          {!activeRecord || !activeDataset ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
              <div className="w-12 h-12 rounded-full bg-red-600/15 text-red-500 flex items-center justify-center mb-3">
                <Sparkles size={24} />
              </div>
              <h2 className="text-base font-bold text-white mb-1">
                YouTube Audience Intelligence
              </h2>
              <p className="text-xs md:text-sm text-neutral-400 max-w-md">
                Paste a YouTube video URL above to analyze comments with Monid &amp; Groq AI and uncover topics, questions, and content ideas.
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              {/* SEAMLESS VIDEO INFO + SECTION TABS STRIP */}
              <div className="bg-gradient-to-r from-[#161616] via-[#131313] to-[#161616] border-b border-white/10 px-4 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={activeRecord.videoInfo.thumbnailUrl}
                    alt={activeRecord.videoInfo.title}
                    className="w-20 h-11 rounded object-cover bg-black shrink-0"
                  />
                  <div className="min-w-0">
                    <h2 className="text-xs md:text-sm font-bold text-white truncate">
                      {activeRecord.videoInfo.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-neutral-400 mt-0.5">
                      <span className="truncate max-w-[140px]">{activeRecord.videoInfo.channelName}</span>
                      <span className="text-red-400 font-medium truncate max-w-[140px]">
                        {activeRecord.researchTopic || 'General'}
                      </span>
                      <span className="font-mono text-neutral-500">
                        {activeRecord.analyzedCount}/{activeRecord.totalCommentsCount} comments
                      </span>
                      <span className="hidden sm:inline font-mono text-neutral-500">
                        • {activeRecord.tokenUsage.total_tokens.toLocaleString()} tok
                      </span>
                    </div>
                  </div>
                </div>

                {/* SECTION TABS (Icon-only on small screens, Label on sm+) */}
                <div className="flex items-center gap-1 border-t border-white/5 pt-2 lg:border-t-0 lg:pt-0 shrink-0 overflow-x-auto">
                  {(
                    [
                      { id: 'overview', label: 'Overview', icon: BarChart3 },
                      { id: 'categories', label: 'Categories', icon: MessageSquare },
                      { id: 'topics', label: 'Topics', icon: Lightbulb },
                      { id: 'opportunities', label: 'Ideas', icon: Sparkles },
                      { id: 'finder', label: 'Finder', icon: Search },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        onClick={() => setActiveTab(t.id)}
                        title={t.label}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition shrink-0 ${
                          active
                            ? 'bg-red-600 text-white shadow-sm shadow-red-600/30'
                            : 'text-neutral-400 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        <Icon size={14} />
                        <span className="hidden sm:inline">{t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* FIXED-HEIGHT SCROLLABLE RESULTS AREA */}
              <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                {/* TAB 1: OVERVIEW */}
                {activeTab === 'overview' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/10 min-h-full">
                    <div className="lg:col-span-5 divide-y divide-white/10">
                      <div className="p-4 md:p-5 bg-gradient-to-b from-white/[0.02] to-transparent">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-1.5">
                          Audience Insights
                        </h3>
                        <p className="text-xs md:text-sm text-neutral-200 leading-relaxed">
                          {activeRecord.overallInsights || 'Run Groq analysis to generate audience insights.'}
                        </p>
                      </div>

                      <div className="p-4 md:p-5">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-2.5">
                          Top Discussed Topics
                        </h3>
                        <div className="divide-y divide-white/5 border border-white/5 rounded-lg overflow-hidden">
                          {activeRecord.topics.length === 0 ? (
                            <p className="text-xs text-neutral-500 p-3">No topics extracted yet.</p>
                          ) : (
                            activeRecord.topics.slice(0, 4).map((t, i) => (
                              <button
                                key={i}
                                onClick={() => setActiveTab('topics')}
                                className="w-full text-left bg-[#141414] hover:bg-[#1c1c1c] p-3 transition"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold text-white truncate">{t.title}</span>
                                  <span className="text-[11px] font-mono text-red-400 shrink-0">
                                    {t.comment_indexes.length} refs
                                  </span>
                                </div>
                                <p className="text-[11px] text-neutral-400 mt-0.5 line-clamp-1">{t.reason}</p>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 p-4 md:p-5 flex flex-col">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-3">
                        Comment Categories &amp; Emotions
                      </h3>
                      <div className="flex-1 min-h-[240px]">
                        <ResponsiveContainer width="100%" height={260}>
                          <BarChart data={chartData} margin={{ top: 8, right: 12, left: -20, bottom: 20 }}>
                            <XAxis
                              dataKey="name"
                              stroke="#525252"
                              tick={{ fill: '#a3a3a3', fontSize: 10 }}
                              interval={0}
                              angle={-20}
                              textAnchor="end"
                            />
                            <YAxis stroke="#525252" tick={{ fill: '#a3a3a3', fontSize: 10 }} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#161616',
                                border: '1px solid rgba(255,255,255,0.1)',
                                borderRadius: '8px',
                                color: '#fff',
                                fontSize: '12px',
                              }}
                            />
                            <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                              {chartData.map((entry, idx) => (
                                <Cell key={idx} fill={entry.color} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: COMMENT CATEGORIES */}
                {activeTab === 'categories' && (
                  <div className="flex flex-col h-full">
                    <div className="px-4 py-2.5 border-b border-white/10 bg-[#141414] flex gap-1.5 overflow-x-auto shrink-0">
                      <button
                        onClick={() => setSelectedCategory('all')}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold transition shrink-0 ${
                          selectedCategory === 'all'
                            ? 'bg-red-600 text-white'
                            : 'bg-[#1f1f1f] text-neutral-300 hover:text-white'
                        }`}
                      >
                        All ({activeDataset.comments.length})
                      </button>
                      {COMMENT_CATEGORIES.map((cat) => {
                        const count = activeRecord.groups[cat.key]?.length || 0;
                        return (
                          <button
                            key={cat.key}
                            onClick={() => setSelectedCategory(cat.key)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition shrink-0 ${
                              selectedCategory === cat.key
                                ? 'bg-red-600 text-white'
                                : 'bg-[#1f1f1f] text-neutral-300 hover:text-white'
                            }`}
                          >
                            {cat.label} ({count})
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex-1 overflow-y-auto custom-scrollbar">
                      {displayedCategoryComments.length === 0 ? (
                        <p className="text-xs text-neutral-500 py-10 text-center">
                          No comments in this category.
                        </p>
                      ) : (
                        displayedCategoryComments.map((c) => <CommentCard key={c.id} comment={c} />)
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 3: AUDIENCE TOPICS */}
                {activeTab === 'topics' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-white/5">
                    {activeRecord.topics.length === 0 ? (
                      <div className="md:col-span-2 bg-[#111] p-10 text-center text-xs text-neutral-500">
                        No topics extracted for this run.
                      </div>
                    ) : (
                      activeRecord.topics.map((topic, idx) => {
                        const uniqueCount = new Set(topic.comment_indexes).size;
                        const pct = Math.min(
                          100,
                          Math.round((uniqueCount / Math.max(1, activeRecord.analyzedCount)) * 100)
                        );
                        return (
                          <div
                            key={idx}
                            className="bg-gradient-to-b from-[#161616] to-[#111111] p-4 flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex items-start justify-between gap-2 mb-1.5">
                                <h3 className="text-sm font-bold text-white">{topic.title}</h3>
                                <span className="px-2 py-0.5 rounded bg-red-600/20 text-red-400 text-[11px] font-mono shrink-0">
                                  {uniqueCount} ({pct}%)
                                </span>
                              </div>
                              <p className="text-xs text-neutral-300 leading-relaxed mb-2.5">
                                {topic.reason}
                              </p>
                              {topic.suggested_angle && (
                                <div className="bg-black/30 border-l-2 border-red-500 pl-2.5 py-1 text-xs text-neutral-300">
                                  <span className="font-semibold text-red-400">Angle: </span>
                                  {topic.suggested_angle}
                                </div>
                              )}
                            </div>

                            <SupportingCommentsToggle
                              indexes={topic.comment_indexes}
                              commentsByIndex={commentsByIndex}
                            />
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {/* TAB 4: CONTENT OPPORTUNITIES */}
                {activeTab === 'opportunities' && (
                  <div className="divide-y divide-white/10">
                    {activeRecord.opportunities.suggested_titles.length > 0 && (
                      <div className="p-4 bg-[#141414]">
                        <h3 className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mb-2.5">
                          Suggested Video Titles
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {activeRecord.opportunities.suggested_titles.map((title, i) => (
                            <div
                              key={i}
                              className="flex items-center justify-between gap-2 bg-[#0d0d0d] border border-white/5 rounded-lg px-3 py-2 text-xs text-neutral-200"
                            >
                              <span className="truncate">{title}</span>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(title);
                                  setCopiedTitleIdx(i);
                                  setTimeout(() => setCopiedTitleIdx(null), 1500);
                                }}
                                className="text-neutral-400 hover:text-white shrink-0 p-1"
                                title="Copy title"
                              >
                                {copiedTitleIdx === i ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-white/5">
                      {activeRecord.opportunities.video_concepts.map((c, i) => (
                        <div key={`vc-${i}`} className="bg-[#121212] p-4">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-red-400">
                            Video Concept
                          </span>
                          <h4 className="text-xs md:text-sm font-bold text-white mt-1">{c.title}</h4>
                          <p className="text-xs text-neutral-300 mt-1 leading-relaxed">{c.concept}</p>
                          <SupportingCommentsToggle indexes={c.comment_indexes} commentsByIndex={commentsByIndex} />
                        </div>
                      ))}

                      {activeRecord.opportunities.reaction_angles.map((r, i) => (
                        <div key={`ra-${i}`} className="bg-[#121212] p-4">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-pink-400">
                            Reaction Angle
                          </span>
                          <h4 className="text-xs md:text-sm font-bold text-white mt-1">{r.angle}</h4>
                          <p className="text-xs text-neutral-300 mt-1 leading-relaxed">{r.hook}</p>
                          <SupportingCommentsToggle indexes={r.comment_indexes} commentsByIndex={commentsByIndex} />
                        </div>
                      ))}

                      {activeRecord.opportunities.news_commentary.map((n, i) => (
                        <div key={`nc-${i}`} className="bg-[#121212] p-4">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-emerald-400">
                            News Commentary
                          </span>
                          <h4 className="text-xs md:text-sm font-bold text-white mt-1">{n.headline}</h4>
                          <p className="text-xs text-neutral-300 mt-1 leading-relaxed">{n.angle}</p>
                          <SupportingCommentsToggle indexes={n.comment_indexes} commentsByIndex={commentsByIndex} />
                        </div>
                      ))}

                      {activeRecord.opportunities.video_outlines.map((o, i) => (
                        <div key={`vo-${i}`} className="bg-[#121212] p-4">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-purple-400">
                            Video Outline
                          </span>
                          <h4 className="text-xs md:text-sm font-bold text-white mt-1">{o.title}</h4>
                          <ul className="mt-1.5 space-y-1 text-xs text-neutral-300 list-disc list-inside">
                            {o.bullets.map((b, bi) => (
                              <li key={bi}>{b}</li>
                            ))}
                          </ul>
                          <SupportingCommentsToggle indexes={o.comment_indexes} commentsByIndex={commentsByIndex} />
                        </div>
                      ))}

                      {activeRecord.opportunities.community_posts.map((p, i) => (
                        <div key={`cp-${i}`} className="bg-[#121212] p-4">
                          <span className="text-[10px] uppercase tracking-wider font-bold text-red-400">
                            Community Post Draft
                          </span>
                          <p className="text-xs text-neutral-200 mt-1.5 leading-relaxed whitespace-pre-wrap">
                            {p.draft}
                          </p>
                          <SupportingCommentsToggle indexes={p.comment_indexes} commentsByIndex={commentsByIndex} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* TAB 5: COMMENT FINDER */}
                {activeTab === 'finder' && (
                  <div className="flex flex-col h-full">
                    <div className="p-4 border-b border-white/10 bg-[#141414] space-y-2.5 shrink-0">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="flex-1 relative">
                          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                          <input
                            type="text"
                            value={finderQuery}
                            onChange={(e) => setFinderQuery(e.target.value)}
                            placeholder={
                              finderMode === 'exact'
                                ? 'Search exact keywords...'
                                : 'Describe intent (e.g. "alleging misleading claims")...'
                            }
                            className="w-full bg-[#0d0d0d] border border-white/10 rounded-lg pl-9 pr-3 py-2 text-xs md:text-sm text-white outline-none focus:border-red-500 transition"
                          />
                        </div>

                        <div className="flex gap-1 bg-[#0d0d0d] p-1 rounded-lg border border-white/10 shrink-0">
                          <button
                            type="button"
                            onClick={() => setFinderMode('exact')}
                            className={`px-2.5 py-1 rounded text-xs font-semibold transition ${
                              finderMode === 'exact' ? 'bg-red-600 text-white' : 'text-neutral-400 hover:text-white'
                            }`}
                          >
                            Exact
                          </button>
                          <button
                            type="button"
                            onClick={() => setFinderMode('contextual')}
                            className={`px-2.5 py-1 rounded text-xs font-semibold transition ${
                              finderMode === 'contextual' ? 'bg-red-600 text-white' : 'text-neutral-400 hover:text-white'
                            }`}
                          >
                            AI Context
                          </button>
                        </div>

                        {finderMode === 'contextual' && (
                          <button
                            type="button"
                            disabled={contextualSearchMutation.isPending || !finderQuery.trim()}
                            onClick={() => contextualSearchMutation.mutate(finderQuery)}
                            className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition disabled:opacity-50"
                          >
                            {contextualSearchMutation.isPending ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Sparkles size={13} />
                            )}
                            <span>Search</span>
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeChips.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => setFinderQuery(chip)}
                            className="text-[11px] px-2 py-0.5 rounded bg-[#222] hover:bg-[#2d2d2d] text-neutral-300 border border-white/5 transition"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto custom-scrollbar">
                      {finderMode === 'exact' ? (
                        <div>
                          <p className="text-[11px] text-neutral-400 px-4 py-2 border-b border-white/5 bg-[#111]">
                            {finderQuery.trim()
                              ? `${exactFinderResults.length} exact matches found locally`
                              : `Showing first ${exactFinderResults.length} original comments`}
                          </p>
                          {exactFinderResults.map((c) => (
                            <CommentCard key={c.id} comment={c} highlightQuery={finderQuery} />
                          ))}
                        </div>
                      ) : (
                        <div>
                          <div className="bg-red-500/10 border-b border-red-500/20 px-4 py-2.5 text-xs text-red-200/90">
                            Note: Contextual AI results surface <strong>unverified viewer comments</strong> matching your intent—never treat viewer allegations as established facts.
                          </div>
                          {contextualResult && (
                            <>
                              <div className="bg-[#141414] border-b border-white/10 px-4 py-3 text-xs text-neutral-200">
                                <span className="font-semibold text-red-400">Summary: </span>
                                {contextualResult.summary}
                              </div>
                              {contextualResult.comment_indexes
                                .map((idx) => commentsByIndex.get(idx))
                                .filter((c): c is RawComment => Boolean(c))
                                .map((c) => (
                                  <CommentCard key={c.id} comment={c} />
                                ))}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {detailModalRecord && (
        <HistoryDetailModal
          record={detailModalRecord}
          dataset={getRawDataset(detailModalRecord.videoId)}
          onClose={() => setDetailModalRecord(null)}
          onReopen={handleSelectHistory}
          onRerun={handleRerunRecord}
          onDelete={handleDeleteRecord}
        />
      )}
    </div>
  );
}

class AudienceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-[#121212] text-white p-8 font-sans">
          <div className="max-w-2xl mx-auto bg-[#1e1e1e] border border-red-500/40 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-red-400">Audience Intelligence Render Error</h2>
            <pre className="text-xs bg-black/50 p-4 rounded-xl overflow-auto text-red-200 whitespace-pre-wrap">
              {this.state.error.message}
              {'\n\n'}
              {this.state.error.stack}
            </pre>
            <button
              onClick={() => {
                localStorage.removeItem('yt_ai_pending_checkpoint_v1');
                this.setState({ error: null });
              }}
              className="px-4 py-2 rounded-xl bg-amber-500 text-black text-xs font-bold"
            >
              Reset Pending Checkpoint &amp; Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function AudienceIntelligencePage() {
  return (
    <AudienceErrorBoundary>
      <QueryClientProvider client={audienceQueryClient}>
        <AudienceIntelligenceInner />
      </QueryClientProvider>
    </AudienceErrorBoundary>
  );
}
