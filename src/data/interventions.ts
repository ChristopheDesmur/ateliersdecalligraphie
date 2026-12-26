import fs from "node:fs";
import yaml from "js-yaml";
import { prices } from "./prices";
import { AUDIENCE_PAGES, assertUniquePages, findAudience, resolveAudienceRate, type AudienceKey } from "./audience-rules";

export interface InterventionEntry {
  eyebrow: string;
  title: string;
  description: string;
  href: string;
  price_ref: string;
}

export interface Intervention extends InterventionEntry {
  id: string;
  rate: number;
}

const raw = yaml.load(
  fs.readFileSync("./src/data/interventions.yaml", "utf8")
) as Record<string, InterventionEntry>;

assertUniquePages(raw);

export const interventions: Intervention[] = Object.entries(raw).map(([id, entry]) => ({
  id,
  ...entry,
  rate: resolveAudienceRate(entry.price_ref, prices),
}));

/**
 * Tarif horaire de chaque public, tel qu’affecté dans interventions.yaml
 * (/admin/interventions). Les pages passent par ici plutôt que par
 * `prices.interventions.*`, pour suivre aussi un changement d’affectation.
 */
export const audienceRates = Object.fromEntries(
  Object.entries(AUDIENCE_PAGES).map(([key, page]) => {
    const entry = findAudience(raw, page);
    if (!entry) {
      throw new Error(`Aucun tarif pour la page ${page.href} : aucune fiche de interventions.yaml n’y est liée`);
    }
    return [key, resolveAudienceRate(entry.price_ref, prices)];
  })
) as Record<AudienceKey, number>;

/** « 60 », ou « 60 à 90 » quand les publics regroupés n’ont pas le même tarif. */
export function formatRates(...rates: number[]): string {
  const low = Math.min(...rates);
  const high = Math.max(...rates);
  return low === high ? String(low) : `${low} à ${high}`;
}

export const schoolRates = formatRates(
  audienceRates.ecolesPrimaires,
  audienceRates.colleges,
  audienceRates.lycees,
  audienceRates.universites
);
