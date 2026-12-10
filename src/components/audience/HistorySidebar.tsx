import { Trash2, RefreshCw, Calendar, MessageSquare, Eye, X } from 'lucide-react';
import type { ResearchHistoryRecord } from '../../types/audience';

interface HistorySidebarProps {
  history: ResearchHistoryRecord[];
  activeRecordId?: string;
  onSelect: (record: ResearchHistoryRecord) => void;
  onInspectDetail: (record: ResearchHistoryRecord) => void;
  onRerun: (record: ResearchHistoryRecord) => void;
  onDelete: (recordId: string) => void;
  onCloseMobile?: () => void;
}

export default function HistorySidebar({
  history,
  activeRecordId,
  onSelect,
  onInspectDetail,
  onRerun,
  onDelete,
  onCloseMobile,
}: HistorySidebarProps) {
  return (
    <aside className="w-72 md:w-76 bg-gradient-to-b from-[#161616] to-[#0f0f0f] border-r border-white/10 flex flex-col shrink-0 h-full">
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-200">
            History
          </h2>
          <p className="text-[11px] text-neutral-500">
            {history.length} saved
          </p>
        </div>
        {onCloseMobile && (
          <button
            onClick={onCloseMobile}
            className="md:hidden p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 transition"
            title="Close History"
          >
            <X size={16} />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-white/5 custom-scrollbar">
        {history.length === 0 ? (
          <div className="text-center text-xs text-neutral-500 py-10 px-4">
            No saved research yet.
          </div>
        ) : (
          history.map((item) => {
            const isActive = item.id === activeRecordId;
            return (
              <div
                key={item.id}
                onClick={() => {
                  onSelect(item);
                  onCloseMobile?.();
                }}
                className={`p-3 transition cursor-pointer group border-l-2 ${
                  isActive
                    ? 'bg-gradient-to-r from-red-600/15 to-transparent border-red-500'
                    : 'border-transparent hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex gap-2.5">
                  <img
                    src={item.videoInfo.thumbnailUrl}
                    alt={item.videoInfo.title}
                    className="w-18 h-11 rounded object-cover bg-black shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-xs font-semibold text-white line-clamp-2 leading-snug">
                      {item.videoInfo.title}
                    </h3>
                    <p className="text-[10px] text-neutral-400 truncate mt-0.5">
                      {item.videoInfo.channelName}
                    </p>
                  </div>
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded bg-white/5 text-red-400 truncate max-w-[110px]">
                      {item.researchTopic || 'General'}
                    </span>
                    {item.status === 'partial' && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold shrink-0">
                        Monid Done
                      </span>
                    )}
                  </div>
                  <span className="flex items-center gap-1 shrink-0">
                    <MessageSquare size={10} /> {item.totalCommentsCount}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between text-[10px] text-neutral-500">
                  <span className="flex items-center gap-1">
                    <Calendar size={10} />
                    {new Date(item.analyzedAt).toLocaleDateString()}
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => onInspectDetail(item)}
                      className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white transition"
                      title="Open History Detail"
                    >
                      <Eye size={12} />
                    </button>
                    <button
                      onClick={() => onRerun(item)}
                      className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-red-400 transition"
                      title="Rerun Analysis (reuses cached comments)"
                    >
                      <RefreshCw size={12} />
                    </button>
                    <button
                      onClick={() => onDelete(item.id)}
                      className="p-1 rounded hover:bg-red-500/20 text-neutral-400 hover:text-red-400 transition"
                      title="Delete Record & Cache"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
