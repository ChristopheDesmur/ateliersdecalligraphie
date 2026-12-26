import { parseDocument } from "yaml";
import { resolveProductPrice } from "../../data/product-prices";
import { slugify, uniqueSlug } from "./slug";

function sanitizeProduct(input: any, generatedId?: string): Record<string, unknown> {
  const id = String(input.id || generatedId || "").trim();
  if (!id) throw new Error("L'identifiant (id) est obligatoire.");
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error("L'identifiant ne doit contenir que des minuscules, chiffres et tirets.");

  const required = (field: string) => {
    const v = String(input[field] || "").trim();
    if (!v) throw new Error(`Le champ "${field}" est obligatoire.`);
    return v;
  };

  const width = Number(input.photo?.width);
  const height = Number(input.photo?.height);
  if (!Number.isFinite(width) || width <= 0) throw new Error("La largeur de la photo doit être un nombre positif.");
  if (!Number.isFinite(height) || height <= 0) throw new Error("La hauteur de la photo doit être un nombre positif.");

  const photoSrc = String(input.photo?.src || "").trim();
  if (!photoSrc) throw new Error("Le chemin de la photo est obligatoire.");
  const photoAlt = String(input.photo?.alt || "").trim();
  if (!photoAlt) throw new Error("Le texte alternatif de la photo est obligatoire.");

  const availability = input.availability === "Vendue" ? "Vendue" : "Disponible";

  return {
    id,
    title: required("title"),
    character: required("character"),
    ...(input.pinyin ? { pinyin: String(input.pinyin).trim() } : {}),
    frenchMeaning: required("frenchMeaning"),
    category: required("category"),
    ...(input.style ? { style: String(input.style).trim() } : {}),
    photo: { src: photoSrc, width, height, alt: photoAlt },
    description: required("description"),
    ...(input.extendedDescription ? { extendedDescription: String(input.extendedDescription).trim() } : {}),
    price_ref: String(input.price_ref ?? "").trim(),
    availability,
    technique: required("technique"),
    medium: required("medium"),
    artist: required("artist"),
  };
}

/**
 * Applique une action de /admin/products et renvoie le YAML à enregistrer ; lève une
 * erreur si la saisie est refusée, notamment si le prix n’existe pas dans les tarifs.
 */
export function applyProductAction(body: any, currentYaml: string, pricesYaml: string) {
  const doc = parseDocument(currentYaml);
  const products: any[] = doc.toJS() || [];
  const action = body?.action;

  const validProduct = (generatedId: string) => {
    const product = sanitizeProduct(body.product || {}, generatedId);
    resolveProductPrice(product, parseDocument(pricesYaml).toJS());
    return product;
  };

  let commitMessage: string;

  if (action === "delete") {
    const id = String(body.id || "");
    const index = products.findIndex((p) => p.id === id);
    if (index === -1) throw new Error("Œuvre introuvable.");
    const removed = products[index];
    doc.deleteIn([index]);
    commitMessage = `Supprime l'œuvre "${removed.title}" (admin)`;
  } else if (action === "create") {
    let id = String(body.product?.id || "").trim();
    if (!id) {
      const pinyin = String(body.product?.pinyin || "").trim();
      const frenchMeaning = String(body.product?.frenchMeaning || "").trim();
      const title = String(body.product?.title || "").trim();
      const rawBase = pinyin ? `${pinyin} ${frenchMeaning || title}` : (frenchMeaning || title);
      const baseSlug = slugify(rawBase).slice(0, 50).replace(/-+$/, "") || "oeuvre";
      const existingIds = products.map((p: any) => p.id);
      id = uniqueSlug(baseSlug, existingIds);
    }
    const product = validProduct(id);
    if (products.some((p: any) => p.id === product.id)) {
      throw new Error(`Une œuvre avec l'identifiant "${product.id}" existe déjà.`);
    }
    doc.add(product);
    commitMessage = `Ajoute l'œuvre "${product.title}" (admin)`;
  } else if (action === "update") {
    const originalId = String(body.originalId || "");
    const index = products.findIndex((p: any) => p.id === originalId);
    if (index === -1) throw new Error("Œuvre introuvable.");
    const product = validProduct(originalId);
    if (product.id !== originalId && products.some((p: any) => p.id === product.id)) {
      throw new Error(`Une œuvre avec l'identifiant "${product.id}" existe déjà.`);
    }
    doc.setIn([index], product);
    commitMessage = `Modifie l'œuvre "${product.title}" (admin)`;
  } else {
    throw new Error("Action inconnue.");
  }

  return { yaml: doc.toString(), commitMessage };
}
