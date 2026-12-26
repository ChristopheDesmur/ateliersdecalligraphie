import { getCollection } from 'astro:content';
import { PAGE_COLLECTIONS, getPageCollection, DEDICATED_PAGE_SLUGS, type PageCollectionConfig } from './collections.ts';
import { loadLivePages, loadPageFile } from './store.ts';
import { splitFrontmatter } from './frontmatter.ts';
import { parseDocument } from 'yaml';

export interface DiscoveredPage {
  collection: string;
  collectionLabel: string;
  slug: string;
  file: string;
  title: string;
  snippet: string;
  category: string;
  draft: boolean;
  publishDate: string;
  url: string;
  /** Version of the live file this row was built from, required to delete it. */
  version: string;
}

/**
 * Astro's content entries don't reliably carry their file extension on
 * `id` (confirmed empirically here via .astro/data-store.json: a real
 * "blog" entry has id "calligraphie-zen" but filePath
 * "src/content/blog/calligraphie-zen.md") — building a GitHub path from
 * `${dir}/${id}` silently breaks for every entry. `filePath` (relative to
 * the project root) is the reliable source; the slug used by THIS admin is
 * derived from filePath's own basename too, so it never depends on
 * whichever id/slug format a given collection type happens to expose.
 */
function resolveFilePath(col: PageCollectionConfig, entry: { id: string; filePath?: string }): string {
  if (entry.filePath) {
    const normalized = entry.filePath.replace(/\\/g, '/');
    const marker = 'src/content/';
    const idx = normalized.indexOf(marker);
    return idx >= 0 ? normalized.slice(idx) : normalized;
  }
  return `${col.dir}/${entry.id}`;
}

function slugFromFilePath(filePath: string): string {
  const basename = filePath.split('/').pop() || filePath;
  return basename.replace(/\.(md|mdx)$/, '');
}

/** Exact file contents this build was made from, bundled at build time. */
const DEPLOYED: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>('/src/content/**/*.{md,mdx}', { query: '?raw', import: 'default', eager: true })).map(([file, content]) => [file.slice(1), content])
);

/**
 * Lists every editable page as it is on GitHub now, not as last deployed: a page
 * edited, created or deleted since then shows its current state, and each row
 * carries the version of what it shows. Entries whose slug is in
 * DEDICATED_PAGE_SLUGS are skipped (see that constant for why).
 */
export async function listPages(): Promise<{ pages: DiscoveredPage[]; errors: string[] }> {
  const pages: DiscoveredPage[] = [];
  const errors: string[] = [];

  for (const col of PAGE_COLLECTIONS) {
    const live = await loadLivePages(col.dir, DEPLOYED);
    errors.push(...live.errors);
    for (const { file, content, version } of live.pages) {
      const slug = slugFromFilePath(file);
      if (DEDICATED_PAGE_SLUGS.has(slug)) continue;

      let data: Record<string, any> = {};
      try {
        data = parseDocument(splitFrontmatter(content).frontmatterText).toJS() || {};
      } catch (err: any) {
        errors.push(`${file} : ${err.message}`);
      }
      const date = new Date(data.publishDate);
      pages.push({
        collection: col.id,
        collectionLabel: col.label,
        slug,
        file,
        title: String(data.title || slug),
        snippet: String(data.snippet || ''),
        category: String(data.category || ''),
        draft: Boolean(data.draft),
        publishDate: Number.isNaN(date.getTime()) ? String(data.publishDate || '') : date.toISOString(),
        url: `/${slug}/`,
        version,
      });
    }
  }

  pages.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  return { pages, errors };
}

export interface ResolvedPage {
  col: PageCollectionConfig;
  entry: { id: string; data: Record<string, any>; filePath?: string };
  filePath: string;
}

/**
 * Resolves a (collection, slug) pair to a real content entry — also the
 * security boundary: a caller can only ever reach a file that is (a)
 * inside an allowlisted collection and (b) already known to Astro's
 * content layer as one of that collection's real entries. There is no
 * path concatenation from client input anywhere else, so path traversal
 * and arbitrary-repo-file access are not reachable. Dedicated-page slugs
 * are refused here too, for the same reason they're excluded from the list.
 */
export async function resolvePage(collectionId: string, slug: string): Promise<ResolvedPage | null> {
  if (DEDICATED_PAGE_SLUGS.has(slug)) return null;
  const col = getPageCollection(collectionId);
  if (!col) return null;
  const entries = await getCollection(collectionId as any);
  for (const entry of entries as any[]) {
    const filePath = resolveFilePath(col, entry);
    if (slugFromFilePath(filePath) === slug) {
      return { col, entry, filePath };
    }
  }
  return null;
}

// A slug that can be safely joined onto a fixed collection directory:
// alphanumeric segments separated by single "-" or "/", nothing else — in
// particular no "..", no leading/trailing/doubled separators.
const SAFE_SLUG_RE = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/i;

/**
 * Live-GitHub fallback for a page resolvePage() can't find yet: getCollection()
 * reflects the deployment currently running, not the live GitHub HEAD, so a
 * page created moments ago (create.ts commits straight to GitHub) is
 * invisible to it until the deploy that commit triggers finishes and goes
 * live — otherwise the editor 404s on a page that was just successfully
 * created. Only ever checks the one exact path create.ts itself would have
 * written (`<collection dir>/<slug>.md`), for an already-allowlisted
 * collection and a slug matching the safe-slug pattern, so this can't be
 * used to probe arbitrary repository paths.
 */
export async function resolvePageLive(collectionId: string, slug: string): Promise<ResolvedPage | null> {
  if (DEDICATED_PAGE_SLUGS.has(slug)) return null;
  const col = getPageCollection(collectionId);
  if (!col || !SAFE_SLUG_RE.test(slug)) return null;

  const filePath = `${col.dir}/${slug}.md`;
  try {
    await loadPageFile(filePath);
  } catch (err: any) {
    // Only a missing file means "no such page"; a GitHub failure must be reported as one.
    if (err.status === 404 || err.message?.startsWith('Fichier introuvable')) return null;
    throw err;
  }

  return { col, entry: { id: `${slug}.md`, data: {}, filePath }, filePath };
}
