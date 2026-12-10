import { ThumbsUp, MessageSquare } from 'lucide-react';
import type { RawComment } from '../../types/audience';

interface CommentCardProps {
  comment: RawComment;
  highlightQuery?: string;
}

export default function CommentCard({ comment, highlightQuery }: CommentCardProps) {
  const renderText = () => {
    if (!highlightQuery?.trim()) return comment.text;
    const escaped = highlightQuery.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = comment.text.split(regex);
    return parts.map((part, idx) =>
      idx % 2 === 1 ? (
        <mark key={idx} className="bg-red-500/30 text-red-200 px-0.5 rounded">
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  return (
    <div className="bg-gradient-to-r from-[#1a1a1a] to-[#141414] border-b border-white/5 px-4 py-3 hover:from-[#222] hover:to-[#181818] transition">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-neutral-400 shrink-0">
            #{comment.index}
          </span>
          <span className="text-xs font-semibold text-neutral-200 truncate">{comment.author}</span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-neutral-500 shrink-0">
          <span className="flex items-center gap-1">
            <ThumbsUp size={11} /> {comment.likeCount}
          </span>
          {typeof comment.replyCount === 'number' && comment.replyCount > 0 && (
            <span className="flex items-center gap-1">
              <MessageSquare size={11} /> {comment.replyCount}
            </span>
          )}
        </div>
      </div>
      <p className="text-sm text-neutral-300 leading-relaxed whitespace-pre-wrap break-words">
        {renderText()}
      </p>
    </div>
  );
}
