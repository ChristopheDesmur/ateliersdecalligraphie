export const prerender = false;

import type { APIRoute } from "astro";
import { parseDocument } from "yaml";
import { authenticateRequest, verifyCsrfToken } from "@/lib/admin/auth";
import { assertSameVersion, computeVersion, loadTextFile, saveTextFile } from "@/lib/admin/store";
import { describeSaveError } from "@/lib/admin/save-errors";
import { PRICE_FIELDS, applyPriceUpdate } from "@/lib/admin/prices";

const PRICES_PATH = "src/data/prices.yaml";

const NO_CACHE_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function unauthorized() {
  return new Response(JSON.stringify({ error: "Accès non autorisé." }), { status: 401, headers: NO_CACHE_HEADERS });
}

export const GET: APIRoute = async ({ request }) => {
  const { session } = authenticateRequest(request);
  if (!session) return unauthorized();

  try {
    const yamlContent = await loadTextFile(PRICES_PATH);
    const doc = parseDocument(yamlContent);
    const values: Record<string, unknown> = {};
    for (const field of PRICE_FIELDS) {
      values[field.path.join(".")] = doc.getIn(field.path);
    }
    return new Response(JSON.stringify({ fields: PRICE_FIELDS, values, version: computeVersion(yamlContent) }), { status: 200, headers: NO_CACHE_HEADERS });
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
    const pricesYaml = await loadTextFile(PRICES_PATH);
    assertSameVersion(pricesYaml, body?.expectedVersion);
    const { yaml, priceChange } = applyPriceUpdate(body, pricesYaml);
    if (!yaml) {
      return new Response(
        JSON.stringify({ error: "Modification importante du tarif à domicile : confirmation requise.", priceChange }),
        { status: 409, headers: NO_CACHE_HEADERS }
      );
    }

    const result = await saveTextFile(PRICES_PATH, yaml, "Mise à jour des tarifs (admin)", body.expectedVersion);
    return new Response(JSON.stringify({ success: true, ...result }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err: any) {
    const { status, body } = describeSaveError(err);
    return new Response(JSON.stringify(body), { status, headers: NO_CACHE_HEADERS });
  }
};
