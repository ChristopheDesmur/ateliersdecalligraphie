import { parseDocument } from "yaml";
import { slugify, uniqueSlug } from "./slug";

function sanitizeTestimonialData(input: any): Record<string, unknown> {
  const required = (field: string, label: string) => {
    const v = String(input[field] || "").trim();
    if (!v) throw new Error(`Le champ "${label}" est obligatoire.`);
    return v;
  };

  const href = String(input.href || "").trim();
  const linkText = String(input.linkText || "").trim();
  if (href && !linkText) throw new Error('Le champ "Texte du lien" est obligatoire si un lien est renseigné.');
  if (linkText && !href) throw new Error('Le champ "Lien" est obligatoire si un texte de lien est renseigné.');

  const date = String(input.date || "").trim();
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Le champ "Date" doit être au format AAAA-MM-JJ.');
  }

  const photo = String(input.photo || "").trim();

  return {
    quote: required("quote", "Citation"),
    author: required("author", "Auteur"),
    role: required("role", "Fonction / rôle"),
    source: required("source", "Source"),
    badge: required("badge", "Badge"),
    ...(href ? { href, linkText } : {}),
    ...(photo ? { photo } : {}),
    ...(date ? { date } : {}),
  };
}

/** Applique une action de /admin/testimonials et renvoie le YAML à enregistrer ; lève une erreur si la saisie est refusée. */
export function applyTestimonialAction(body: any, currentYaml: string) {
  const doc = parseDocument(currentYaml);
  const testimonials: Record<string, any> = doc.toJS() || {};
  const action = body?.action;

  let commitMessage: string;

  if (action === "delete") {
    const id = String(body.id || "");
    if (!testimonials[id]) throw new Error("Témoignage introuvable.");
    doc.delete(id);
    commitMessage = `Supprime le témoignage de "${testimonials[id].author}" (admin)`;
  } else if (action === "create") {
    const data = sanitizeTestimonialData(body.testimonial || {});
    const id = uniqueSlug(slugify(String(data.author)), Object.keys(testimonials));
    doc.set(id, data);
    commitMessage = `Ajoute le témoignage de "${data.author}" (admin)`;
  } else if (action === "update") {
    const originalId = String(body.originalId || "");
    if (!testimonials[originalId]) throw new Error("Témoignage introuvable.");
    const data = sanitizeTestimonialData(body.testimonial || {});
    doc.set(originalId, data);
    commitMessage = `Modifie le témoignage de "${data.author}" (admin)`;
  } else {
    throw new Error("Action inconnue.");
  }

  return { yaml: doc.toString(), commitMessage };
}
