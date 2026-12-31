export function extractWikiLinks(markdown: string): string[] {
  const seen = new Set<string>();
  const matches = markdown.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g);
  for (const m of matches) {
    const clean = m[1].trim();
    if (clean) seen.add(clean);
  }
  return Array.from(seen);
}

export function extractTags(markdown: string): string[] {
  const seen = new Set<string>();
  const matches = markdown.matchAll(/(?:^|\s)#([a-zA-Z][a-zA-Z0-9_-]{1,30})/g);
  for (const m of matches) {
    seen.add(m[1].toLowerCase());
  }
  return Array.from(seen);
}

export function slugifyNoteTitle(title: string): string {
  return title
    .replace(/[\\/:*?"<>|]/g, '')
    .trim()
    .slice(0, 80) || 'Untitled Note';
}
