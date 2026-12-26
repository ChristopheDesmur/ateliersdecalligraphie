/**
 * Read/write for a single Pages (MD/MDX) file, layered on top of the
 * existing generic text-file GitHub publisher in `@/lib/admin/store`. This
 * module adds optimistic-concurrency conflict detection, required so that
 * two admins (or an admin and a direct GitHub edit) can't silently clobber
 * one another's changes.
 */
import { FileExistsError, computeVersion, gitBlobSha, listFiles, loadTextFile, saveTextFile, deleteTextFile } from '../admin/store';

export { computeVersion };

export async function loadPageFile(relativePath: string): Promise<{ content: string; version: string }> {
  const content = await loadTextFile(relativePath);
  return { content, version: computeVersion(content) };
}

export class PageAlreadyExistsError extends Error {
  constructor(relativePath: string) {
    super(`Une page existe déjà à cet emplacement : ${relativePath}`);
    this.name = 'PageAlreadyExistsError';
  }
}

type PageSaveResult = { commitSha?: string; commitUrl?: string; version?: string };

/** Refuses (ContentConflictError) if the file changed since the editor loaded `expectedVersion`; the store checks it on the commit it builds upon. */
export async function savePageFile(relativePath: string, newContent: string, expectedVersion: string, commitMessage: string): Promise<PageSaveResult> {
  return saveTextFile(relativePath, newContent, commitMessage, expectedVersion);
}

/** Creates a brand-new file. Refuses to clobber one that already exists there. */
export async function createPageFile(relativePath: string, content: string, commitMessage: string): Promise<PageSaveResult> {
  try {
    return await saveTextFile(relativePath, content, commitMessage, null);
  } catch (err) {
    if (err instanceof FileExistsError) throw new PageAlreadyExistsError(relativePath);
    throw err;
  }
}

/** Same conflict check as savePageFile, but removes the file instead of writing it. */
export async function deletePageFile(relativePath: string, expectedVersion: string, commitMessage: string): Promise<PageSaveResult> {
  return deleteTextFile(relativePath, commitMessage, expectedVersion);
}

export interface LivePage {
  file: string;
  content: string;
  version: string;
}

/**
 * The pages of a directory as they are on GitHub now, each with the version a delete must
 * present. `deployed` (file → content bundled in this build) only saves requests: it is used
 * where GitHub reports the very same bytes; edited, new or removed pages always come from GitHub.
 * If GitHub can't be listed, the deployed pages are returned with a warning; deleting stays
 * safe, since the store compares the version with GitHub again.
 */
export async function loadLivePages(dir: string, deployed: Record<string, string>): Promise<{ pages: LivePage[]; errors: string[] }> {
  const toPage = (file: string, content: string): LivePage => ({ file, content, version: computeVersion(content) });
  const isPage = (file: string) => /\.mdx?$/.test(file);
  let live: Record<string, string>;
  try {
    live = await listFiles(dir);
  } catch (err: any) {
    const pages = Object.entries(deployed).filter(([file]) => file.startsWith(`${dir}/`) && isPage(file)).map(([file, content]) => toPage(file, content));
    return { pages, errors: [`GitHub n’a pas pu être lu : cette liste date du dernier déploiement. Une page modifiée depuis ne pourra pas être supprimée d’ici. ${err.message}`] };
  }

  const errors: string[] = [];
  const pages = await Promise.all(
    Object.entries(live).filter(([file]) => isPage(file)).map(async ([file, sha]) => {
      const known = deployed[file];
      if (known !== undefined && gitBlobSha(known) === sha) return toPage(file, known);
      try {
        return toPage(file, await loadTextFile(file));
      } catch (err: any) {
        errors.push(`${file} : ${err.message}`);
        return null;
      }
    })
  );
  return { pages: pages.filter((page) => page !== null), errors };
}
