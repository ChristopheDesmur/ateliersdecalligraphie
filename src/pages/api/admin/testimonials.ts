export const prerender = false;

import type { APIRoute } from "astro";
import { parseDocument } from "yaml";
import { authenticateRequest, verifyCsrfToken } from "@/lib/admin/auth";
import { assertSameVersion, computeVersion, loadTextFile, saveTextFile } from "@/lib/admin/store";
import { describeSaveError } from "@/lib/admin/save-errors";
import { applyTestimonialAction } from "@/lib/admin/testimonials";

const TESTIMONIALS_PATH = "src/data/testimonials.yaml";

const NO_CACHE_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

function unauthorized() {
  return new Response(JSON.stringify({ error: "Accès non autorisé." }), { status: 401, headers: NO_CACHE_HEADERS });
}

export const GET: APIRoute = async ({ request }) => {
  const { session } = authenticateRequest(request);
  if (!session) return unauthorized();

  try {
    const yamlContent = await loadTextFile(TESTIMONIALS_PATH);
    const testimonials = parseDocument(yamlContent).toJS() || {};
    return new Response(JSON.stringify({ testimonials, version: computeVersion(yamlContent) }), { status: 200, headers: NO_CACHE_HEADERS });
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
    const current = await loadTextFile(TESTIMONIALS_PATH);
    assertSameVersion(current, body?.expectedVersion);
    const { yaml, commitMessage } = applyTestimonialAction(body, current);

    const result = await saveTextFile(TESTIMONIALS_PATH, yaml, commitMessage, body.expectedVersion);
    return new Response(JSON.stringify({ success: true, ...result }), { status: 200, headers: NO_CACHE_HEADERS });
  } catch (err: any) {
    const { status, body } = describeSaveError(err);
    return new Response(JSON.stringify(body), { status, headers: NO_CACHE_HEADERS });
  }
};
