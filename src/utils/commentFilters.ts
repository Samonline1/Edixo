import { extractVideoData } from '../utils';
import type { RawComment } from '../types/audience';

export function normalizeYoutubeInput(input: string): {
  videoId: string;
  normalizedUrl: string;
} | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Allow direct 11-char video ID or full URL
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return {
      videoId: trimmed,
      normalizedUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }

  const { id } = extractVideoData(trimmed);
  if (!id) return null;

  return {
    videoId: id,
    normalizedUrl: `https://www.youtube.com/watch?v=${id}`,
  };
}

export function filterCommentsByKeywords(
  comments: RawComment[],
  keywords: string[]
): RawComment[] {
  const cleanKeywords = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (cleanKeywords.length === 0) return comments;

  return comments.filter((c) => {
    const textLower = c.text.toLowerCase();
    const authorLower = c.author.toLowerCase();
    return cleanKeywords.some((kw) => textLower.includes(kw) || authorLower.includes(kw));
  });
}

/**
 * Deduplicates comments by normalized text and prepares compact indexed payloads
 * for Groq token optimization.
 */
export function prepareCompactCommentsForAI(
  comments: RawComment[],
  limit: number,
  maxCharsPerComment = 320
): { index: number; text: string }[] {
  const seen = new Set<string>();
  const compact: { index: number; text: string }[] = [];

  for (const c of comments) {
    if (compact.length >= limit) break;
    const norm = c.text.replace(/\s+/g, ' ').trim();
    if (!norm) continue;
    const dedupeKey = norm.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    compact.push({
      index: c.index,
      text: norm.length > maxCharsPerComment ? `${norm.slice(0, maxCharsPerComment)}…` : norm,
    });
  }

  return compact;
}

export function sanitizeValidIndexes(
  indexes: unknown,
  maxValidIndex: number
): number[] {
  if (!Array.isArray(indexes)) return [];
  const unique = new Set<number>();
  for (const item of indexes) {
    const num = typeof item === 'number' ? item : Number(item);
    if (Number.isInteger(num) && num >= 0 && num <= maxValidIndex) {
      unique.add(num);
    }
  }
  return Array.from(unique);
}
