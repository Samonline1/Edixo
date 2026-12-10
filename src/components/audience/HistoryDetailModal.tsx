import { X, RefreshCw, Trash2, ExternalLink, MessageSquare, Sparkles } from 'lucide-react';
import { COMMENT_CATEGORIES, type RawVideoDataset, type ResearchHistoryRecord } from '../../types/audience';

interface HistoryDetailModalProps {
  record: ResearchHistoryRecord;
  dataset: RawVideoDataset | null;
  onClose: () => void;
  onReopen: (record: ResearchHistoryRecord) => void;
  onRerun: (record: ResearchHistoryRecord) => void;
  onDelete: (recordId: string) => void;
}

export default function HistoryDetailModal({
  record,
  dataset,
  onClose,
  onReopen,
  onRerun,
  onDelete,
}: HistoryDetailModalProps) {
  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
      <div className="bg-[#1b1b1b] border border-white/10 rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="p-5 border-b border-white/5 flex items-start justify-between gap-4">
          <div className="flex gap-3 min-w-0">
            <img
              src={record.videoInfo.thumbnailUrl}
              alt={record.videoInfo.title}
              className="w-24 h-14 rounded-lg object-cover bg-black shrink-0"
            />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white line-clamp-2">{record.videoInfo.title}</h2>
              <p className="text-xs text-neutral-400 mt-0.5">
                {record.videoInfo.channelName} • Topic: <span className="text-amber-400">{record.researchTopic || 'General'}</span>
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Analyzed {new Date(record.analyzedAt).toLocaleString()} • {record.totalCommentsCount} retrieved ({record.analyzedCount} analyzed)
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-neutral-400 hover:text-white p-1">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 custom-scrollbar">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-2">Overall Insights</h3>
            <p className="text-sm text-neutral-200 bg-[#141414] border border-white/5 rounded-xl p-3.5 leading-relaxed">
              {record.overallInsights || 'No overall summary recorded.'}
            </p>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-2">Categories Breakdown</h3>
            <div className="flex flex-wrap gap-2">
              {COMMENT_CATEGORIES.map((cat) => (
                <span
                  key={cat.key}
                  className="text-xs px-2.5 py-1 rounded-lg bg-[#141414] border border-white/5 text-neutral-300"
                >
                  {cat.label}: <strong className="text-white">{record.groups[cat.key]?.length || 0}</strong>
                </span>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-2">
              Extracted Topics ({record.topics.length})
            </h3>
            <div className="space-y-2">
              {record.topics.map((t, i) => (
                <div key={i} className="bg-[#141414] border border-white/5 rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white">{t.title}</span>
                    <span className="text-[11px] text-amber-400 font-mono">
                      {t.comment_indexes.length} comments
                    </span>
                  </div>
                  <p className="text-xs text-neutral-400 mt-1">{t.reason}</p>
                </div>
              ))}
            </div>
          </div>

          {record.opportunities.suggested_titles.length > 0 && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-2 flex items-center gap-1.5">
                <Sparkles size={13} className="text-amber-400" /> Suggested Titles
              </h3>
              <ul className="space-y-1.5 text-xs text-neutral-300 list-disc list-inside bg-[#141414] border border-white/5 rounded-xl p-3.5">
                {record.opportunities.suggested_titles.map((title, i) => (
                  <li key={i}>{title}</li>
                ))}
              </ul>
            </div>
          )}

          {dataset && (
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-400 mb-2 flex items-center gap-1.5">
                <MessageSquare size={13} /> Sample Original Comments ({dataset.comments.length} total)
              </h3>
              <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                {dataset.comments.slice(0, 8).map((c) => (
                  <div key={c.id} className="text-xs bg-[#141414] border border-white/5 rounded-lg p-2.5 text-neutral-300">
                    <span className="text-neutral-500 font-mono mr-2">#{c.index}</span>
                    <span className="font-semibold text-neutral-200 mr-2">{c.author}:</span>
                    {c.text}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 bg-[#151515]">
          <button
            onClick={() => {
              onDelete(record.id);
              onClose();
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold transition"
          >
            <Trash2 size={14} /> Delete Record &amp; Cache
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onRerun(record);
                onClose();
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#242424] hover:bg-[#2f2f2f] text-neutral-200 text-xs font-semibold transition"
            >
              <RefreshCw size={14} /> Rerun Analysis
            </button>
            <button
              onClick={() => {
                onReopen(record);
                onClose();
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold transition"
            >
              <ExternalLink size={14} /> Open in Dashboard
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
