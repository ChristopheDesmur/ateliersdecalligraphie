export const prerender = false;

import type { APIRoute } from "astro";
import { parseDocument } from "yaml";
import { authenticateRequest, verifyCsrfToken } from "@/lib/admin/auth";
import { assertSameVersion, computeVersion, loadTextFile, saveTextFile } from "@/lib/admin/store";
import { describeSaveError } from "@/lib/admin/save-errors";
import { listProductPriceRefs } from "@/data/product-prices";
import { applyProductAction } from "@/lib/admin/products";

const PRODUCTS_PATH = "src/data/products.yaml";
const PRICES_PATH = "src/data/prices.yaml";

const NO_CACHE_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function unauthorized() {
  return new Response(JSON.stringify({ error: "Accès non autorisé." }), { status: 401, headers: NO_CACHE_HEADERS });
}

export const GET: APIRoute = async ({ request }) => {
  const { session } = authenticateRequest(request);
  if (!session) return unauthorized();

  try {
    const [productsYaml, pricesYaml] = await Promise.all([loadTextFile(PRODUCTS_PATH), loadTextFile(PRICES_PATH)]);
    const products = parseDocument(productsYaml).toJS() || [];
    const priceRefs = listProductPriceRefs(parseDocument(pricesYaml).toJS() || {});
    return new Response(JSON.stringify({ products, priceRefs, version: computeVersion(productsYaml) }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || "Erreur de lecture." }), { status: 500, headers: NO_CACHE_HEADERS });
  }
};

export const POST: APIRoute = async ({ request }) => {
  const { session, sessionToken } = authenticateRequest(request);
  if (!session || !sessionToken) return unauthorized();

  const csrfHeader = request.headers.get("x-csrf-token");
  if (!verifyCsrfToken(csrfHeader, sessionToken)) {
    return new Response(JSON.stringify({ error: "Jeton CSRF invalide. Rechargez la page." }), { status: 403, headers: NO_CACHE_HEADERS });
  }

  try {
    const body = await request.json();
    const current = await loadTextFile(PRODUCTS_PATH);
    assertSameVersion(current, body?.expectedVersion);
    const pricesYaml = await loadTextFile(PRICES_PATH);
    const { yaml, commitMessage } = applyProductAction(body, current, pricesYaml);

    const result = await saveTextFile(
      PRODUCTS_PATH, yaml, commitMessage, body.expectedVersion,
      // Le tarif vérifié ne doit pas disparaître pendant l'enregistrement.
      body.action === "delete" ? {} : { [PRICES_PATH]: computeVersion(pricesYaml) }
    );
    return new Response(JSON.stringify({ success: true, ...result }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err: any) {
    const { status, body } = describeSaveError(err);
    return new Response(JSON.stringify(body), { status, headers: NO_CACHE_HEADERS });
  }
};
