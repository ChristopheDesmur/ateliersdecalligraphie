// Règles communes au site et à l’administration sur les tarifs par public.
// Module sans lecture de fichier : il sert aussi dans les routes /api/admin.

export interface AudienceLink {
  title: string;
  href: string;
  price_ref: string;
}

/**
 * Pages publiques qui affichent le tarif d’un public. Tant qu’une page figure
 * ici, sa fiche dans interventions.yaml ne peut pas être supprimée. Pour retirer
 * un public : retirer d’abord la page et ses usages d’`audienceRates`, puis sa
 * ligne ci-dessous, puis la fiche dans l’administration.
 */
export const AUDIENCE_PAGES = {
  ecolesPrimaires: { href: "/ecoles-primaires", alsoOn: ["/tarifs", "/faq"] },
  colleges: { href: "/colleges", alsoOn: ["/tarifs", "/faq"] },
  lycees: { href: "/formats-atelier-pour-les-lycees", alsoOn: ["/tarifs", "/faq"] },
  universites: { href: "/universites-et-grandes-ecoles", alsoOn: ["/tarifs", "/faq"] },
  entreprises: { href: "/comites-entreprise", alsoOn: ["/tarifs"] },
  seniors: { href: "/maisons-de-retraite", alsoOn: ["/tarifs"] },
} as const;

export type AudienceKey = keyof typeof AUDIENCE_PAGES;
type AudiencePage = (typeof AUDIENCE_PAGES)[AudienceKey];

/** Même page quelle que soit l’écriture du lien : « /colleges/ », « /colleges#prix », URL complète du site. */
export function normalizeHref(href: string): string {
  const path = href.trim().replace(/^https?:\/\/(?:www\.)?ateliersdecalligraphie\.com/i, "").replace(/[?#].*$/, "");
  return `/${path.replace(/^\/+|\/+$/g, "")}`.toLowerCase();
}

/** La fiche qui porte le tarif d’une page est celle dont le lien y mène ; assertUniquePages garantit qu’il n’y en a qu’une. */
export function findAudience<T extends AudienceLink>(audiences: Record<string, T>, page: AudiencePage): T | undefined {
  return Object.values(audiences).find((a) => normalizeHref(a.href) === page.href);
}

/** Refuse deux fiches liées à la même page : la seconde pourrait y contredire le tarif affiché. */
export function assertUniquePages(audiences: Record<string, AudienceLink>): void {
  const seen = new Map<string, AudienceLink>();
  for (const item of Object.values(audiences)) {
    const page = normalizeHref(item.href);
    const other = seen.get(page);
    if (other) {
      const rates =
        other.price_ref === item.price_ref
          ? `même tarif, « ${item.price_ref} »`
          : `tarifs différents : « ${other.price_ref} » et « ${item.price_ref} »`;
      throw new Error(
        `Les formats « ${other.title} » et « ${item.title} » sont liés à la même page ${page} (${rates}). ` +
          "Une page ne peut avoir qu’un seul format : modifiez le format existant ou choisissez une autre page."
      );
    }
    seen.set(page, item);
  }
}

/**
 * Un public se facture à l’heure, hors taxes : seuls les tarifs `interventions.ht_heure_*`
 * conviennent. Le nom de la clé suffit à porter l’unité : une nouvelle clé demande de toute
 * façon une ligne dans PRICE_FIELDS (lib/admin/prices.ts), et un test compare les deux.
 */
export function isAudienceRateRef(ref: string): boolean {
  return /^interventions\.ht_heure_\w+$/.test(ref);
}

/** Renvoie le montant horaire, ou explique pourquoi la référence ne convient pas. */
export function resolveAudienceRate(ref: string, prices: unknown): number {
  if (!isAudienceRateRef(ref)) {
    const reason = ref.startsWith("cours_collectifs.")
      ? "c’est un tarif au trimestre, réservé aux Ateliers de groupe"
      : ref.startsWith("cours_individuel_domicile.")
        ? "il est réservé aux cours individuels à domicile"
        : "ce n’est pas un tarif horaire de cours collectif";
    throw new Error(
      `Le tarif « ${ref} » ne peut pas être affecté à un public : ${reason}. ` +
        "Les cours collectifs sont affichés en « € HT / heure » : choisissez une référence « interventions.ht_heure_… »."
    );
  }
  const value = ref
    .split(".")
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], prices);
  if (typeof value !== "number") {
    throw new Error(`price_ref introuvable dans prices.yaml : "${ref}"`);
  }
  return value;
}

/** Refuse un changement qui laisserait une page publique sans tarif. */
export function assertPagesKeepRate(before: Record<string, AudienceLink>, after: Record<string, AudienceLink>): void {
  for (const page of Object.values(AUDIENCE_PAGES)) {
    if (!findAudience(before, page) || findAudience(after, page)) continue;
    throw new Error(
      `Impossible : la page ${page.href} affiche encore le tarif de ce format (repris aussi sur ${page.alsoOn.join(" et ")}). ` +
        `Il faut d’abord retirer la page ${page.href} et adapter ${page.alsoOn.join(" et ")} dans le code du site. ` +
        "Pour changer seulement le tarif, utilisez « Modifier » sans toucher au lien de la page."
    );
  }
}
