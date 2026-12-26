import { parseDocument } from "yaml";

/** Applique une saisie de /admin/hero et renvoie le YAML à enregistrer ; lève une erreur si la saisie est refusée. */
export function applyHeroUpdate(body: any, currentYaml: string) {
  const heroInput = body?.hero;
  if (!heroInput || typeof heroInput !== "object") {
    throw new Error("Données de l'En-tête invalides.");
  }

  const eyebrow = String(heroInput.eyebrow ?? "").trim();
  const title = String(heroInput.title ?? "").trim();
  const intro = String(heroInput.intro ?? "").trim();

  if (!eyebrow) throw new Error("Le sur-titre ne peut pas être vide.");
  if (!title) throw new Error("Le titre ne peut pas être vide.");
  if (!intro) throw new Error("Le texte d'introduction ne peut pas être vide.");

  const primary_cta = {
    label: String(heroInput.primary_cta?.label ?? "").trim(),
    url: String(heroInput.primary_cta?.url ?? "").trim(),
  };
  const secondary_cta = {
    label: String(heroInput.secondary_cta?.label ?? "").trim(),
    url: String(heroInput.secondary_cta?.url ?? "").trim(),
  };

  const imageInput = heroInput.image;
  let imageObj: Record<string, unknown> | null = null;
  if (imageInput && typeof imageInput === "object" && String(imageInput.src ?? "").trim()) {
    imageObj = {
      src: String(imageInput.src).trim(),
      alt: String(imageInput.alt ?? "").trim(),
      caption: String(imageInput.caption ?? "").trim(),
      location: String(imageInput.location ?? "").trim(),
      width: Number(imageInput.width) || 1536,
      height: Number(imageInput.height) || 1024,
    };
  }

  const doc = parseDocument(currentYaml);

  doc.set("eyebrow", eyebrow);
  doc.set("title", title);
  doc.set("intro", intro);
  doc.set("primary_cta", primary_cta);
  doc.set("secondary_cta", secondary_cta);

  if (imageObj) {
    doc.set("image", imageObj);
  } else {
    doc.delete("image");
  }

  return { yaml: doc.toString(), commitMessage: "Mise à jour de l'En-tête de la page d'accueil (admin)", hero: doc.toJSON() };
}
