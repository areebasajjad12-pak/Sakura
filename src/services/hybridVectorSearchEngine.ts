import type { MemoryItem } from '../types';

/**
 * Local client-side hybrid memory filter for instant UI responsiveness while typing
 * before hitting the authoritative server/Go BM25+cosine ranker.
 */
export function localHybridFilter(items: MemoryItem[], query: string): MemoryItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const terms = q.split(/\s+/).filter((t) => t.length >= 2);
  return items
    .map((item) => {
      const hay = `${item.content} ${item.tags.join(' ')} ${item.category}`.toLowerCase();
      let hits = 0;
      for (const term of terms) {
        if (hay.includes(term)) hits++;
      }
      const exact = hay.includes(q) ? 0.35 : 0;
      const ratio = terms.length > 0 ? hits / terms.length : 0;
      const score = Math.min(1, ratio * 0.55 + exact + item.importance * 0.15);
      return { ...item, score, lexical: ratio };
    })
    .filter((i) => i.lexical > 0 || i.content.toLowerCase().includes(q))
    .sort((a, b) => b.score - a.score);
}
