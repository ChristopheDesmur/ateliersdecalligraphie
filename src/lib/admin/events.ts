import { YAMLSeq, parseDocument } from "yaml";

function yearFromDate(dateStr: string): string {
  const match = /^(\d{4})-/.exec(dateStr.trim());
  if (!match) throw new Error(`Date invalide : "${dateStr}". Format attendu : AAAA-MM-JJ HH:mm.`);
  return match[1];
}

/** Un événement dont la date de fin est dépassée devient un registre historique : verrouillé, quelle que soit son année. */
function isLockedPastEvent(toDate: string): boolean {
  const parsed = new Date(String(toDate).trim().replace(" ", "T"));
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() < Date.now();
}

function sanitizeEvent(input: any): { year: string; event: Record<string, unknown> } {
  const required = (field: string, label: string) => {
    const v = String(input[field] || "").trim();
    if (!v) throw new Error(`Le champ "${label}" est obligatoire.`);
    return v;
  };

  const from = required("from", "Début");
  const to = required("to", "Fin");
  const titre = required("titre", "Titre");
  const lieu = required("lieu", "Lieu");
  const details = String(input.details || "").trim();
  const href = String(input.href || "").trim();

  const event: Record<string, unknown> = { from, to, titre, lieu };
  if (details) event.details = details;
  if (href) event.href = href;

  return { year: yearFromDate(from), event };
}

/**
 * Applique une action de /admin/events et renvoie le YAML à enregistrer ; lève une
 * erreur si la saisie est refusée. `usesInstitution` : le lieu cite une institution,
 * qui ne doit donc pas disparaître pendant l'enregistrement.
 */
export function applyEventAction(body: any, currentYaml: string, institutionsYaml: string) {
  const doc = parseDocument(currentYaml);
  const data: Record<string, any[]> = doc.toJS() || {};
  const action = body?.action;
  let usesInstitution = false;

  const validEvent = () => {
    const result = sanitizeEvent(body.event || {});
    const reference = /^@institution:([\w-]+)/.exec(String(result.event.lieu));
    if (reference) {
      usesInstitution = true;
      if (!(parseDocument(institutionsYaml).toJS() || {})[reference[1]]) {
        throw new Error(`L'institution choisie comme lieu ("${reference[1]}") n'existe plus. Rechargez la page et choisissez un autre lieu.`);
      }
    }
    return result;
  };

  let commitMessage: string;

  // Retire une année devenue vide de l'arbre YAML plutôt que de laisser
  // trainer une clé "AAAA: []" après la suppression de son dernier événement.
  const pruneIfEmpty = (year: string) => {
    const remaining = doc.getIn([year]) as unknown as { items?: unknown[] } | undefined;
    if (remaining && Array.isArray((remaining as any).items) && (remaining as any).items.length === 0) {
      doc.delete(year);
    }
  };

  if (action === "delete") {
    const year = String(body.year || "");
    const index = Number(body.index);
    const list = data[year];
    if (!list || !list[index]) throw new Error("Cours introuvable.");
    const removed = list[index];
    if (isLockedPastEvent(removed.to)) {
      throw new Error("Cet événement est passé et ne peut plus être supprimé.");
    }
    doc.deleteIn([year, index]);
    pruneIfEmpty(year);
    commitMessage = `Supprime l'événement "${removed.titre}" — ${removed.from} (admin)`;
  } else if (action === "create") {
    const { year, event } = validEvent();
    if (!doc.has(year)) doc.set(year, new YAMLSeq());
    doc.addIn([year], event);
    commitMessage = `Ajoute l'événement "${event.titre}" — ${event.from} (admin)`;
  } else if (action === "update") {
    const originalYear = String(body.originalYear || "");
    const originalIndex = Number(body.originalIndex);
    const existingList = data[originalYear];
    if (!existingList || !existingList[originalIndex]) throw new Error("Cours introuvable.");
    if (isLockedPastEvent(existingList[originalIndex].to)) {
      throw new Error("Cet événement est passé et ne peut plus être modifié.");
    }

    const { year: newYear, event } = validEvent();

    if (newYear === originalYear) {
      doc.setIn([originalYear, originalIndex], event);
    } else {
      doc.deleteIn([originalYear, originalIndex]);
      pruneIfEmpty(originalYear);
      if (!doc.has(newYear)) doc.set(newYear, new YAMLSeq());
      doc.addIn([newYear], event);
    }
    commitMessage = `Modifie l'événement "${event.titre}" — ${event.from} (admin)`;
  } else {
    throw new Error("Action inconnue.");
  }

  return { yaml: doc.toString(), commitMessage, usesInstitution };
}
