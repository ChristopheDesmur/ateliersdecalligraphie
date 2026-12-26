export interface DeletablePage {
  title: string;
  slug: string;
}

/**
 * Supprime les pages une par une. `send` transmet la version affichée dans la liste :
 * le serveur la compare au fichier sur GitHub et refuse si la page a changé. Un refus
 * n’arrête pas les suivantes ; chaque page conservée est nommée avec sa raison.
 */
export async function deletePages<T extends DeletablePage>(
  pages: T[],
  send: (page: T) => Promise<Response>,
  onProgress: (position: number) => void = () => {}
): Promise<{ deleted: T[]; skipped: string[] }> {
  const deleted: T[] = [];
  const skipped: string[] = [];
  for (const [i, page] of pages.entries()) {
    onProgress(i + 1);
    const name = `« ${page.title} » (${page.slug})`;
    let res: Response;
    try {
      res = await send(page);
    } catch {
      skipped.push(`${name} : pas de réponse du serveur. Actualisez la liste pour voir si la page a été supprimée.`);
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) deleted.push(page);
    else skipped.push(`${name}, non supprimée : ${data.error || `réponse inattendue du serveur (${res.status}).`}`);
  }
  return { deleted, skipped };
}
