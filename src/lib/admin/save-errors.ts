// Réponse d’erreur commune aux enregistrements tarifs, publics et FAQ : dit
// toujours si quelque chose a été publié, et quoi faire ensuite.
import { ContentConflictError, UnconfirmedSaveError } from "./store";

export function describeSaveError(err: any): { status: number; body: { error: string; conflict?: true } } {
  if (err instanceof ContentConflictError) return { status: 409, body: { error: err.message, conflict: true } };
  if (err instanceof UnconfirmedSaveError) return { status: 502, body: { error: err.message } };

  // githubRequest pose `status` ; un échec réseau de fetch est un TypeError.
  const status = err?.status;
  if (typeof status === "number" || (err instanceof TypeError && /fetch/i.test(err.message))) {
    const advice =
      status === 401 || status === 403
        ? "L’accès à GitHub est refusé : vérifiez le jeton GITHUB_TOKEN dans Vercel."
        : status === 404
          ? "Ce contenu est introuvable, il a peut-être été supprimé : rechargez la page."
          : "GitHub n’a pas répondu correctement : réessayez dans quelques minutes.";
    return { status: 502, body: { error: `Rien n’a été publié. ${advice} (${err.message})` } };
  }
  return { status: 400, body: { error: err?.message || "Erreur lors de l'enregistrement." } };
}
