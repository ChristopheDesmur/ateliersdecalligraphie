export const prerender = false;

import type { APIRoute } from "astro";
import { parseDocument } from "yaml";
import { authenticateRequest, verifyCsrfToken } from "@/lib/admin/auth";
import { assertSameVersion, computeVersion, loadTextFile, saveTextFile } from "@/lib/admin/store";
import { describeSaveError } from "@/lib/admin/save-errors";
import { applyHeroUpdate } from "@/lib/admin/hero";

const HERO_PATH = "src/data/hero.yaml";
const NO_CACHE_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function unauthorized() {
  return new Response(JSON.stringify({ error: "Accès non autorisé." }), { status: 401, headers: NO_CACHE_HEADERS });
}

export const GET: APIRoute = async ({ request }) => {
  const { session } = authenticateRequest(request);
  if (!session) return unauthorized();

  try {
    const yamlContent = await loadTextFile(HERO_PATH);
    const doc = parseDocument(yamlContent);
    return new Response(JSON.stringify({ hero: doc.toJSON(), version: computeVersion(yamlContent) }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message || "Erreur de lecture de l'En-tête." }), { status: 500, headers: NO_CACHE_HEADERS });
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
    const current = await loadTextFile(HERO_PATH);
    assertSameVersion(current, body?.expectedVersion);
    const { yaml, commitMessage, hero } = applyHeroUpdate(body, current);

    const result = await saveTextFile(HERO_PATH, yaml, commitMessage, body.expectedVersion);
    return new Response(JSON.stringify({ success: true, hero, ...result }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err: any) {
    const { status, body } = describeSaveError(err);
    return new Response(JSON.stringify(body), { status, headers: NO_CACHE_HEADERS });
  }
};
