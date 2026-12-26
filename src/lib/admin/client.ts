// Échanges des écrans d’administration avec le serveur. Un message dit toujours ce que
// l’on sait : enregistré, pas enregistré, ou impossible à savoir.

const UNSURE = "On ne sait pas si l’opération a abouti. Copiez votre saisie si besoin, puis rechargez la page pour vérifier avant de recommencer.";

/** Échec dont le message est écrit pour l’administrateur. `uncertain` : l’opération a peut-être abouti. */
export class ServerError extends Error {
  uncertain: boolean;
  constructor(message: string, uncertain = false) {
    super(message);
    this.name = "ServerError";
    this.uncertain = uncertain;
  }
}

const readObject = async (res: Response): Promise<any> => {
  const data = await res.json().catch(() => null);
  return data && typeof data === "object" ? data : null;
};

/**
 * Réponse à une demande de changement. Nos routes répondent `success: true` ou un texte
 * dans `error` ; tout le reste vient de l’hébergeur, qui a pu couper une demande déjà
 * exécutée. Seule une erreur 4xx prouve que la demande n’a pas été traitée.
 */
export async function readReply(res: Response): Promise<{ ok: boolean; status: number; data: any }> {
  const data = await readObject(res);
  if (res.ok ? data?.success === true : typeof data?.error === "string") return { ok: res.ok, status: res.status, data };
  if (res.status === 413) throw new ServerError("Rien n’a été enregistré : l’envoi est trop volumineux.");
  if (res.status >= 400 && res.status < 500 && res.status !== 408) {
    throw new ServerError(`Rien n’a été enregistré : le serveur a refusé la demande (erreur ${res.status}). Copiez votre saisie si besoin, rechargez la page, puis recommencez.`);
  }
  throw new ServerError(`Le serveur n’a pas répondu correctement. ${UNSURE}`, true);
}

/** Envoie un changement (enregistrement, suppression, image). */
export async function sendChange(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; data: any }> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ServerError(`Pas de réponse du serveur. ${UNSURE}`, true);
  }
  return readReply(res);
}

/** Lit des données, sans rien changer. */
export async function readData(url: string, init?: RequestInit): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ServerError("Pas de réponse du serveur. Vérifiez votre connexion, puis réessayez.");
  }
  const data = await readObject(res);
  if (res.ok && data) return data;
  throw new ServerError(typeof data?.error === "string" ? data.error : "Le serveur n’a pas répondu correctement. Réessayez dans quelques minutes.");
}

/**
 * Charge la liste d’un écran. Après un changement réussi, `done` est son message : si la
 * liste ne peut pas être relue, le succès reste annoncé et un bouton la relit, elle seule.
 * La liste affichée garde alors sa version : agir dessus est refusé par le serveur.
 */
export async function refreshList(load: () => Promise<void>, statusEl: HTMLElement | null, done = "", listEl: HTMLElement | null = null): Promise<void> {
  try {
    await load();
  } catch (err) {
    if (!statusEl) return;
    const reason = err instanceof ServerError ? ` ${err.message}` : "";
    if (!done && listEl) listEl.innerHTML = "";
    statusEl.className = "mb-4 astro-notice astro-notice-warning";
    statusEl.textContent = done
      ? `${done} Ce changement est bien enregistré : ne le refaites pas. Seule la liste n’a pas pu être actualisée.${reason} `
      : `La liste n’a pas pu être chargée.${reason} `;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "astro-btn astro-btn-secondary text-xs";
    button.textContent = "Recharger la liste";
    button.addEventListener("click", async () => {
      button.disabled = true;
      statusEl.textContent = "Chargement de la liste…";
      await refreshList(load, statusEl, done, listEl);
      if (statusEl.textContent !== "Chargement de la liste…") return;
      statusEl.textContent = done;
      statusEl.className = done ? "mb-4 astro-notice astro-notice-success text-[#00a32a] dark:text-[#4ac26b]" : "hidden";
    });
    statusEl.appendChild(button);
    statusEl.scrollIntoView({ block: "center" });
  }
}
