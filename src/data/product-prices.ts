// Règle commune au site et à l’administration sur le prix des œuvres.
// Module sans lecture de fichier : il sert aussi dans les routes /api/admin.

export interface PricedProduct {
  id?: string;
  title?: string;
  price_ref?: unknown;
}

/** Références utilisables pour une œuvre : les libellés de prices.yaml (un montant nu n’a ni unité ni symbole). */
export function listProductPriceRefs(prices: unknown, prefix = ""): string[] {
  if (typeof prices === "string") return [prefix];
  if (!prices || typeof prices !== "object") return [];
  return Object.entries(prices).flatMap(([key, value]) => listProductPriceRefs(value, prefix ? `${prefix}.${key}` : key));
}

/** Renvoie le libellé de prix d’une œuvre, ou explique quelle œuvre et quelle référence posent problème. */
export function resolveProductPrice(product: PricedProduct, prices: unknown): string {
  const ref = product.price_ref;
  const refuse = (reason: string): never => {
    throw new Error(
      `L’œuvre « ${product.title || "sans titre"} » (${product.id || "sans identifiant"}) ${reason}. ` +
        `Références possibles : ${listProductPriceRefs(prices).join(", ") || "aucune"}.`
    );
  };

  if (ref === undefined || ref === null || ref === "") return refuse("n’a pas de référence de prix");
  if (typeof ref !== "string" || !/^[\w-]+(\.[\w-]+)*$/.test(ref)) return refuse(`a une référence de prix mal écrite : « ${ref} »`);

  // hasOwn : « constructor.name » donnerait sinon un texte qui n’est pas dans prices.yaml.
  const value = ref
    .split(".")
    .reduce<unknown>((node, key) => (node && typeof node === "object" && Object.hasOwn(node, key) ? (node as Record<string, unknown>)[key] : undefined), prices);
  if (value === undefined) return refuse(`utilise la référence de prix « ${ref} », qui n’existe pas dans les tarifs`);
  if (typeof value !== "string" || !value.trim()) return refuse(`utilise la référence « ${ref} », qui n’est pas un libellé de prix`);
  return value;
}

/** Dernier garde-fou, à la construction du site : signale d’un coup toutes les œuvres au prix introuvable. */
export function assertProductPrices(products: PricedProduct[], prices: unknown): void {
  const problems = products.flatMap((product) => {
    try {
      resolveProductPrice(product, prices);
      return [];
    } catch (err: any) {
      return [err.message];
    }
  });
  if (problems.length > 0) throw new Error(problems.join("\n"));
}
