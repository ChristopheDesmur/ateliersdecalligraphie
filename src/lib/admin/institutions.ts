import { parseDocument } from "yaml";
import { slugify, uniqueSlug } from "./slug";

function sanitizeInstitutionData(input: any): Record<string, unknown> {
  const name = String(input.name || "").trim();
  if (!name) throw new Error("Le nom est obligatoire.");

  const short_name = String(input.short_name || "").trim();

  const documents: Record<string, string> = {};
  for (const row of Array.isArray(input.documents) ? input.documents : []) {
    const key = String(row?.key || "").trim();
    const url = String(row?.url || "").trim();
    if (!key && !url) continue;
    if (!key) throw new Error("Chaque document doit avoir une clé.");
    if (!/^[a-z0-9_-]+$/.test(key)) throw new Error(`La clé de document "${key}" ne doit contenir que des minuscules, chiffres, tirets et underscores.`);
    if (!url) throw new Error(`Le document "${key}" doit avoir une URL.`);
    documents[key] = url;
  }

  const data: Record<string, unknown> = { name };
  if (short_name) data.short_name = short_name;
  if (Object.keys(documents).length) data.documents = documents;
  return data;
}

/** Vérifie si un événement de content/ateliers.yaml référence encore cette institution ("@institution:<id>[:<document>]"). */
function isInstitutionReferenced(id: string, eventsYaml: string): boolean {
  const pattern = new RegExp(`@institution:${id}(:[\\w-]+)?"`);
  return pattern.test(eventsYaml);
}

/** Applique une action de /admin/institutions et renvoie le YAML à enregistrer ; lève une erreur si la saisie est refusée. */
export function applyInstitutionAction(body: any, currentYaml: string, eventsYaml: string) {
  const doc = parseDocument(currentYaml);
  const institutions: Record<string, any> = doc.toJS() || {};
  const action = body?.action;

  let commitMessage: string;

  if (action === "delete") {
    const id = String(body.id || "");
    if (!institutions[id]) throw new Error("Institution introuvable.");
    if (isInstitutionReferenced(id, eventsYaml)) {
      throw new Error("Cette institution est encore référencée par au moins un événement et ne peut pas être supprimée.");
    }
    doc.delete(id);
    commitMessage = `Supprime l'institution "${institutions[id].name}" (admin)`;
  } else if (action === "create") {
    const data = sanitizeInstitutionData(body.institution || {});
    const id = uniqueSlug(slugify(String(data.name)), Object.keys(institutions));
    doc.set(id, data);
    commitMessage = `Ajoute l'institution "${data.name}" (admin)`;
  } else if (action === "update") {
    const originalId = String(body.originalId || "");
    if (!institutions[originalId]) throw new Error("Institution introuvable.");
    const data = sanitizeInstitutionData(body.institution || {});
    doc.set(originalId, data);
    commitMessage = `Modifie l'institution "${data.name}" (admin)`;
  } else {
    throw new Error("Action inconnue.");
  }

  return { yaml: doc.toString(), commitMessage };
}
