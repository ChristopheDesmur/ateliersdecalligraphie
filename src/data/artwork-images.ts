import type { Artwork } from "./artworks";

// Versions réduites des photos d’œuvres, produites au build par
// src/pages/galerie/images/[file].webp.ts à partir des fichiers de
// public/assets. Une version n’existe que si l’original est plus grand :
// sinon l’original est servi tel quel, sans recompression.
export const VARIANTS = {
  /** Vignette de 80 px, écrans haute densité compris ; sans perte, pour que
      l’encre reste d’un noir pur (#000000) */
  vignette: { max: 200, webp: { lossless: true } },
  /** Vue principale ; l’original reste réservé à l’agrandissement */
  vue: { max: 1600, webp: { quality: 92 } },
} as const;

export type Variant = keyof typeof VARIANTS;

export function needsVariant(artwork: Artwork, variant: Variant): boolean {
  return artwork.src.startsWith("/assets/")
    && Math.max(artwork.width, artwork.height) > VARIANTS[variant].max;
}

export function artworkImage(artwork: Artwork, variant: Variant): string {
  return needsVariant(artwork, variant)
    ? `/galerie/images/${artwork.slug}-${variant}.webp`
    : artwork.src;
}
