import { ServerError, readReply } from '../admin/client';

export interface DeletablePage {
  title: string;
  slug: string;
}

/** `kept` : refusées, avec la raison ; `unsure` : peut-être supprimées ; `remaining` : jamais envoyées. */
export interface BulkResult<T> {
  deleted: T[];
  kept: string[];
  unsure: string[];
  remaining: T[];
}

export const pageName = (page: DeletablePage): string => `« ${page.title} » (${page.slug})`;

/**
 * Supprime les pages une par une. `send` transmet la version affichée dans la liste :
 * le serveur la compare au fichier sur GitHub et refuse si la page a changé. Un refus
 * n’arrête pas les suivantes ; chaque page conservée est nommée avec sa raison.
 * `isStopped` est consulté juste avant chaque envoi : une suppression déjà envoyée, elle,
 * va à son terme, car couper la connexion ne l’annulerait pas.
 */
export async function deletePages<T extends DeletablePage>(
  pages: T[],
  send: (page: T) => Promise<Response>,
  onProgress: (position: number) => void = () => {},
  isStopped: () => boolean = () => false
): Promise<BulkResult<T>> {
  const result: BulkResult<T> = { deleted: [], kept: [], unsure: [], remaining: [] };
  for (const [i, page] of pages.entries()) {
    if (isStopped()) {
      result.remaining = pages.slice(i);
      break;
    }
    onProgress(i + 1);
    const unsure = () => result.unsure.push(`${pageName(page)} : on ne sait pas si elle a été supprimée. Actualisez la liste pour le voir.`);
    let res: Response;
    try {
      res = await send(page);
    } catch {
      unsure();
      continue;
    }
    try {
      const { ok, data } = await readReply(res);
      if (ok) result.deleted.push(page);
      else if (data.uncertain) unsure();
      else result.kept.push(`${pageName(page)}, non supprimée : ${data.error}`);
    } catch (err) {
      if (!(err instanceof ServerError) || err.uncertain) unsure();
      else result.kept.push(`${pageName(page)}, non supprimée : ${err.message}`);
    }
  }
  return result;
}
