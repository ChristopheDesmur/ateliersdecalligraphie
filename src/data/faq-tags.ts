// Balises utilisables dans les réponses de la FAQ, et contrôle d’un texte avant
// enregistrement. Module sans lecture de fichier : il sert aussi dans /api/admin.
// Les valeurs sont données par resolveFaqPlaceholders (faq.ts) ; un test vérifie
// que les deux listes sont identiques.

export const FAQ_TAGS = [
  "prices.cours_collectifs.trimestre",
  "prices.cours_collectifs.seances",
  "prices.cours_individuel_domicile.ttc_heure",
  "prices.cours_individuel_domicile.reduction_impot_pct",
  "prices.cours_individuel_domicile.net_heure",
  "prices.interventions.ht_heure_standard",
  "prices.interventions.ht_heure_entreprises",
  "interventions.scolaires.tarif",
  "interventions.entreprises.tarif",
  "contact.coop_a_dom_agrement",
  "contact.mobile",
  "contact.landline",
  "contact.email",
  "venues.dojo.name",
  "venues.dojo-zen-de-lyon.name",
  "venues.dojo.time_start",
  "venues.dojo-zen-de-lyon.time_start",
  "venues.dojo.time_end",
  "venues.dojo-zen-de-lyon.time_end",
  "venues.miroirs.name",
  "venues.miroirs-du-ciel.name",
  "venues.miroirs.time_start",
  "venues.miroirs-du-ciel.time_start",
  "venues.miroirs.time_end",
  "venues.miroirs-du-ciel.time_end",
];

/** Balise calculée : les montants de prices.yaml dont elle dépend. */
const COMPUTED: Record<string, string[]> = {
  "prices.cours_individuel_domicile.net_heure": [
    "prices.cours_individuel_domicile.ttc_heure",
    "prices.cours_individuel_domicile.reduction_impot_pct",
  ],
};

// Pendant le contrôle, une balise valide est remplacée par le caractère \u0000.
const TAG = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
const BROKEN_TAG =
  /\u0000\}|\{\u0000|\{\{[^{}]*\}?|[^{}\s]*\s*\}\}|\{\s*(?:prices|interventions|contact|venues)\.[^{}\s]*\s*\}?|(?:prices|interventions|contact|venues)\.[\w.-]+\s*\}/;

const SP = "(?:\\s|&nbsp;)*";
const START = "(?<![\\p{L}\\d.,])";
const END = "(?![\\p{L}\\d])";
const NUM = "\\d+(?:(?:[.,]|\\s|&nbsp;)\\d+)*";
const NUMBER_WORD =
  "(?:deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingts?|trente|quarante|cinquante|soixante|cents?|mille)";
const YEAR = "(?!(?:19|20)\\d{2}(?!\\d))";

const WITH_CURRENCY = [
  // 60 €, 1 200,50 euros, 60&nbsp;EUR, 60 HT, 80 TTC
  new RegExp(`${NUM}${SP}(?:€|&euro;|(?:euros?|EUR|HT|TTC)${END})`, "iu"),
  // € 60
  new RegExp(`(?:€|&euro;|(?<![\\p{L}])EUR)${SP}\\d+`, "iu"),
  // soixante euros
  new RegExp(`(?<![\\p{L}])${NUMBER_WORD}${SP}euros?${END}`, "iu"),
];

/** Nombres qui ne sont jamais des prix, retirés avant de chercher un montant sans devise. */
const NOT_PRICES = [
  /(?:\+33|(?<!\d)0)(?:\s|&nbsp;|[.-])*\d(?:(?:\s|&nbsp;|[.-])*\d{2}){4}(?!\d)/g, // téléphone
  /(?<!\d)\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}(?!\d)/g, // 12/03/2026
  /(?<!\d)\d{1,2}(?:er)?(?:\s|&nbsp;)+(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)(?:(?:\s|&nbsp;)+\d{4})?/gi,
  /(?<!\d)\d{1,2}(?:\s|&nbsp;)*h(?:(?:\s|&nbsp;)*\d{2})?(?![\p{L}\d])/giu, // 18h30, 2 h
];

const PRICE_WORD =
  "(?<!\\p{L})(?:tarifs?|prix|coûts?|coûte(?:nt|ra|ront)?|montants?|factur\\p{L}*|pay(?:er|ez|ée?s?)|moyennant|cotisations?|forfaits?)(?!\\p{L})";
const UNIT =
  "(?:heures?|h|séances?|cours|leçons?|ateliers?|stages?|sessions?|trimestres?|semestres?|mois|ans?|années?|semaines?|jours?|journées?|demi-journées?|personnes?|participants?|élèves?|enfants?|classes?|groupes?)";
/** « 200 par trimestre », « 60 / h », « 60 de l’heure », « soixante la séance ». */
const PER_UNIT = new RegExp(
  `(?:${START}${YEAR}${NUM}|(?<![\\p{L}]|pour${SP})${NUMBER_WORD}(?!\\p{L}))${SP}(?:(?:par|chaque)${SP}|/${SP}|(?:de${SP})?l['’]|(?:la|le)(?:\\s|&nbsp;)+)${UNIT}${END}`,
  "iu"
);
/** « Le tarif est de 200. », « coûte 60 pour… » : un nombre sans unité, annoncé par un mot de prix. */
const AFTER_PRICE_WORD = new RegExp(
  `${PRICE_WORD}(?:[^\\d.!?;\\u0000\\u0001]{0,40}?(?:(?<!\\p{L})(?:de|à|est|sont|environ)|[:=]))?${SP}` +
    `${START}${YEAR}${NUM}(?:${SP}(?:à|ou|[-–])${SP}${NUM})?` +
    `(?=${SP}(?:$|[.!?;)»"]|,(?!${SP}\\d)|(?:par|pour|la|chaque|nets?|hors|seulement)${END}|l['’]|/))`,
  "iu"
);
const HAS_PRICE_WORD = new RegExp(PRICE_WORD, "iu");

/** Frais sans rapport avec les tarifs du site (« frais de port : 15 € »), acceptés si la phrase ne parle de rien d’autre. */
const OTHER_COSTS = /livraison|expédition|frais (?:de port|d['’]envoi)|stationnement|parking|(?<!\p{L})(?:tickets?|billets?|timbres?)(?!\p{L})/iu;
const OWN_OFFER = /cours|ateliers?|séances?|leçons?|stages?|heures?|trimestres?|interventions?|écoles?|collèges?|lycées?|entreprises?|calligraphies?|œuvres?/iu;

/** Montant écrit à la main (et non par une balise), ou null. `sure` est faux si ce peut être une simple quantité. */
export function findManualAmount(text: string): { amount: string; sure: boolean } | null {
  for (const sentence of text.replace(TAG, "\u0000").split(/(?<=[.!?;])\s+/)) {
    if (OTHER_COSTS.test(sentence) && !OWN_OFFER.test(sentence)) continue;

    for (const re of WITH_CURRENCY) {
      const m = sentence.match(re);
      if (m) return { amount: m[0].trim(), sure: true };
    }
    const bare = NOT_PRICES.reduce((s, re) => s.replace(re, "\u0001"), sentence);
    const announced = bare.match(AFTER_PRICE_WORD);
    if (announced) return { amount: announced[0].trim(), sure: true };
    const perUnit = bare.match(PER_UNIT);
    if (perUnit) return { amount: perUnit[0].trim(), sure: HAS_PRICE_WORD.test(bare) };
  }
  return null;
}

/** Lève une erreur explicite si `text` contient un montant saisi à la main ou une balise invalide. */
export function assertFaqText(text: string, label: string, prices: unknown): void {
  const read = (tag: string) =>
    tag.split(".").slice(1).reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], prices);
  const help = "Utilisez « + Insérer une variable de prix/contact ».";

  for (const [whole, tag] of text.matchAll(TAG)) {
    if (!FAQ_TAGS.includes(tag)) {
      throw new Error(`${label} : la balise ${whole} n’existe pas ; elle s’afficherait telle quelle sur le site. ${help}`);
    }
    if (tag.startsWith("prices.") && (COMPUTED[tag] ?? [tag]).some((t) => typeof read(t) !== "number")) {
      throw new Error(`${label} : la balise ${whole} ne correspond à aucun montant de la grille des tarifs. ${help}`);
    }
  }

  const broken = text.replace(TAG, "\u0000").match(BROKEN_TAG);
  if (broken) {
    throw new Error(`${label} : la balise « ${broken[0].replace(/\u0000/g, "…").trim()} » est mal écrite ; la forme attendue est {{nom.de.la.balise}}. ${help}`);
  }

  const found = findManualAmount(text);
  if (found?.sure) {
    throw new Error(
      `${label} : le montant « ${found.amount} » est saisi à la main et ne suivrait pas une mise à jour des tarifs. ` +
        `Remplacez le nombre par une balise, par exemple {{interventions.scolaires.tarif}} €. ${help}`
    );
  }
  if (found) {
    throw new Error(
      `${label} : « ${found.amount} » peut être un prix ou une quantité. Si c’est un prix, remplacez le nombre par une balise. ` +
        `Sinon, précisez ce qui est compté, par exemple « 10 séances par trimestre ». ${help}`
    );
  }
}
