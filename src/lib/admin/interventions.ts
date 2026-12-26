import { parseDocument } from "yaml";
import { assertPagesKeepRate, assertUniquePages, resolveAudienceRate } from "../../data/audience-rules";
import { slugify, uniqueSlug } from "./slug";

function sanitizeInterventionData(input: any) {
  const required = (field: string, label: string) => {
    const v = String(input[field] || "").trim();
    if (!v) throw new Error(`Le champ "${label}" est obligatoire.`);
    return v;
  };

  return {
    eyebrow: required("eyebrow", "Sur-titre"),
    title: required("title", "Titre"),
    description: required("description", "Description"),
    href: required("href", "Lien de la page"),
    price_ref: required("price_ref", "Référence de prix"),
  };
}

/**
 * Applique une action de /admin/interventions et renvoie le YAML à enregistrer.
 * Lève une erreur, donc rien n’est enregistré, si le tarif n’est pas horaire, si
 * deux fiches visent la même page ou si une page publique perdait son tarif.
 */
export function applyInterventionAction(body: any, interventionsYaml: string, pricesYaml: string) {
  const doc = parseDocument(interventionsYaml);
  const interventions: Record<string, any> = doc.toJS() || {};
  const action = body?.action;

  const validData = () => {
    const data = sanitizeInterventionData(body.intervention || {});
    resolveAudienceRate(data.price_ref, parseDocument(pricesYaml).toJS());
    return data;
  };

  let commitMessage: string;

  if (action === "delete") {
    const id = String(body.id || "");
    if (!interventions[id]) throw new Error("Format introuvable.");
    doc.delete(id);
    commitMessage = `Supprime le format d'atelier "${interventions[id].title}" (admin)`;
  } else if (action === "create") {
    const data = validData();
    const id = uniqueSlug(slugify(data.title), Object.keys(interventions));
    doc.set(id, data);
    commitMessage = `Ajoute le format d'atelier "${data.title}" (admin)`;
  } else if (action === "update") {
    const originalId = String(body.originalId || "");
    if (!interventions[originalId]) throw new Error("Format introuvable.");
    const data = validData();
    doc.set(originalId, data);
    commitMessage = `Modifie le format d'atelier "${data.title}" (admin)`;
  } else {
    throw new Error("Action inconnue.");
  }

  const updated = doc.toJS() || {};
  assertUniquePages(updated);
  assertPagesKeepRate(interventions, updated);
  return { yaml: doc.toString(), commitMessage };
}
