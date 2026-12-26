// Réponse d’erreur commune à tous les enregistrements : dit toujours si quelque chose
// a été publié, et quoi faire ensuite. Le détail technique va dans les journaux (store.ts).
import { ContentConflictError, GitHubError, UnconfirmedSaveError } from "./store";

export function describeSaveError(err: any): { status: number; body: { error: string; conflict?: true; uncertain?: true } } {
  if (err instanceof ContentConflictError) return { status: 409, body: { error: err.message, conflict: true } };
  if (err instanceof UnconfirmedSaveError) return { status: 502, body: { error: err.message, uncertain: true } };
  if (err instanceof GitHubError) return { status: 502, body: { error: `Rien n’a été publié. ${err.message}` } };
  return { status: 400, body: { error: err?.message || "Erreur lors de l'enregistrement." } };
}
