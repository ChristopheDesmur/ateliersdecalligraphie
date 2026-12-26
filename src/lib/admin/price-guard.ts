// Garde-fou du tarif horaire à domicile. Le prix net (après crédit d'impôt) a
// été saisi deux fois par erreur dans le champ du prix TTC, ce qui divisait par
// deux tous les montants du site. Une variation importante doit être confirmée.

/** Variation, à la hausse ou à la baisse, à partir de laquelle on demande confirmation. */
export const SUBSTANTIAL_CHANGE_RATIO = 0.3;

export interface HomeLessonPriceChange {
  previousTtc: number;
  nextTtc: number;
  previousNet: number;
  nextNet: number;
  reductionPct: number;
}

/** Décrit la variation si elle est importante, sinon renvoie null. */
export function detectSubstantialPriceChange(previousTtc: unknown, nextTtc: unknown, reductionPct: unknown): HomeLessonPriceChange | null {
  const previous = Number(previousTtc);
  const next = Number(nextTtc);
  const pct = Number(reductionPct);
  if (previousTtc == null || !Number.isFinite(previous) || !Number.isFinite(next) || previous === next) return null;
  if (previous > 0 && Math.abs(next - previous) / previous < SUBSTANTIAL_CHANGE_RATIO) return null;

  // Même calcul que netHeureDomicile (src/data/prices.ts)
  const net = (ttc: number) => Math.round(ttc * (1 - pct / 100));
  return { previousTtc: previous, nextTtc: next, previousNet: net(previous), nextNet: net(next), reductionPct: pct };
}

/** La confirmation ne vaut que pour la variation exacte qui a été montrée. */
export function isPriceChangeConfirmed(change: HomeLessonPriceChange, confirmed: any): boolean {
  return confirmed?.previousTtc === change.previousTtc && confirmed?.nextTtc === change.nextTtc;
}
