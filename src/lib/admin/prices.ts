import { parseDocument } from "yaml";
import { detectSubstantialPriceChange, isPriceChangeConfirmed } from "./price-guard";

const HOME_LESSON_TTC = ["cours_individuel_domicile", "ttc_heure"];
const HOME_LESSON_REDUCTION = ["cours_individuel_domicile", "reduction_impot_pct"];

// Chaque champ modifiable du formulaire, avec son chemin dans le YAML, son
// type et le groupe sous lequel il s'affiche. "readOnly" (réduction d'impôt)
// reste affiché pour information mais n'est pas saisi par l'admin : seul le
// prix réel (ttc_heure) s'édite, le prix net affiché aux visiteurs est
// recalculé automatiquement à partir des deux.
export const PRICE_FIELDS = [
  { path: ["cours_collectifs", "trimestre"], label: "Tarif par trimestre", type: "number", group: "Ateliers de groupe", unit: "€" },
  { path: ["cours_collectifs", "seances"], label: "Nombre de séances incluses", type: "number", group: "Ateliers de groupe" },
  { path: ["cours_individuel_domicile", "ttc_heure"], label: "Prix horaire TTC (avant crédit d'impôt)", type: "number", group: "Cours individuel à domicile", unit: "€" },
  { path: ["cours_individuel_domicile", "reduction_impot_pct"], label: "Réduction d'impôt", type: "number", group: "Cours individuel à domicile", unit: "%", readOnly: true },
  { path: ["interventions", "ht_heure_standard"], label: "Écoles, retraites…", type: "number", group: "Cours collectifs", unit: "€ HT / h" },
  { path: ["interventions", "ht_heure_entreprises"], label: "Entreprises / CSE", type: "number", group: "Cours collectifs", unit: "€ HT / h" },
  { path: ["galerie", "sur_demande"], label: "Libellé du prix sur demande", type: "string", group: "Galerie" },
] as const;

type PriceField = (typeof PRICE_FIELDS)[number];

/** Number("") vaut 0 : sans ce contrôle, un champ vidé publierait « 0 € ». */
function parseValue(field: PriceField, raw: unknown): number | string {
  const text = String(raw ?? "").trim();
  if (!text) throw new Error(`Le champ "${field.label}" est vide : aucun tarif n'a été modifié.`);
  if (field.type === "string") return String(raw);
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`Valeur numérique invalide pour "${field.label}".`);
  if (value <= 0) throw new Error(`"${field.label}" doit être supérieur à zéro : aucun tarif n'a été modifié.`);
  return value;
}

/**
 * Applique une saisie de /admin/prices et renvoie le YAML à enregistrer, ou la
 * variation à confirmer. Une seule valeur invalide refuse toute la saisie.
 */
export function applyPriceUpdate(body: any, pricesYaml: string) {
  const values = body?.values || {};
  const doc = parseDocument(pricesYaml);
  const previousTtc = doc.getIn(HOME_LESSON_TTC);

  for (const field of PRICE_FIELDS) {
    const key = field.path.join(".");
    if (!(key in values)) continue;
    const value = parseValue(field, values[key]);
    if ("readOnly" in field && value !== doc.getIn(field.path)) {
      throw new Error(`"${field.label}" n'est pas modifiable ici.`);
    }
    doc.setIn(field.path, value);
  }

  const priceChange = detectSubstantialPriceChange(previousTtc, doc.getIn(HOME_LESSON_TTC), doc.getIn(HOME_LESSON_REDUCTION));
  if (priceChange && !isPriceChangeConfirmed(priceChange, body?.confirmedPriceChange)) return { priceChange };
  return { yaml: doc.toString() };
}
