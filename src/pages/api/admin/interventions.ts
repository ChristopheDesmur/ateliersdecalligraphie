export const prerender = false;

import type { APIRoute } from "astro";
import { parseDocument } from "yaml";
import { authenticateRequest, verifyCsrfToken } from "@/lib/admin/auth";
import { assertSameVersion, computeVersion, loadTextFile, saveTextFile } from "@/lib/admin/store";
import { describeSaveError } from "@/lib/admin/save-errors";
import { applyInterventionAction } from "@/lib/admin/interventions";
import { isAudienceRateRef } from "@/data/audience-rules";

const INTERVENTIONS_PATH = "src/data/interventions.yaml";
const PRICES_PATH = "src/data/prices.yaml";

const NO_CACHE_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function unauthorized() {
  return new Response(JSON.stringify({ error: "Accès non autorisé." }), { status: 401, headers: NO_CACHE_HEADERS });
}

/** Aplatit prices.yaml en liste de chemins pointés ("a.b.c") pour peupler le sélecteur de price_ref du formulaire. */
function collectPriceRefs(node: unknown, prefix: string[] = []): string[] {
  if (node && typeof node === "object" && !Array.isArray(node)) {
    return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) => collectPriceRefs(value, [...prefix, key]));
  }
  return [prefix.join(".")];
}

export const GET: APIRoute = async ({ request }) => {
  const { session } = authenticateRequest(request);
  if (!session) return unauthorized();

  try {
    const [interventionsYaml, pricesYaml] = await Promise.all([loadTextFile(INTERVENTIONS_PATH), loadTextFile(PRICES_PATH)]);
    const interventions = parseDocument(interventionsYaml).toJS() || {};
    const priceRefs = collectPriceRefs(parseDocument(pricesYaml).toJS() || {}).filter(isAudienceRateRef);
    return new Response(JSON.stringify({ interventions, priceRefs, version: computeVersion(interventionsYaml) }), { status: 200, headers: NO_CACHE_HEADERS });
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
    const [interventionsYaml, pricesYaml] = await Promise.all([loadTextFile(INTERVENTIONS_PATH), loadTextFile(PRICES_PATH)]);
    assertSameVersion(interventionsYaml, body?.expectedVersion);
    const { yaml, commitMessage } = applyInterventionAction(body, interventionsYaml, pricesYaml);

    const result = await saveTextFile(INTERVENTIONS_PATH, yaml, commitMessage, body.expectedVersion);
    return new Response(JSON.stringify({ success: true, ...result }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err: any) {
    const { status, body } = describeSaveError(err);
    return new Response(JSON.stringify(body), { status, headers: NO_CACHE_HEADERS });
  }
};
