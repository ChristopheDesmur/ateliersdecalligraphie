import { parseDocument } from "yaml";

export const CONTACT_FIELDS = [
  { key: "mobile", label: "Téléphone mobile" },
  { key: "landline", label: "Téléphone fixe" },
  { key: "email", label: "E-mail" },
  { key: "coop_a_dom_agrement", label: "Numéro d'agrément Coop A Dom" },
] as const;

/** Applique une saisie de /admin/contact et renvoie le YAML à enregistrer ; une seule valeur invalide refuse tout. */
export function applyContactUpdate(body: any, currentYaml: string) {
  const values = body?.values || {};
  const doc = parseDocument(currentYaml);

  for (const field of CONTACT_FIELDS) {
    if (!(field.key in values)) continue;
    const value = String(values[field.key] ?? "").trim();
    if (!value) throw new Error(`Le champ "${field.label}" ne peut pas être vide.`);
    if (field.key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      throw new Error("L'adresse e-mail n'est pas valide.");
    }
    doc.set(field.key, value);
  }

  return { yaml: doc.toString(), commitMessage: "Mise à jour des coordonnées de contact (admin)" };
}
