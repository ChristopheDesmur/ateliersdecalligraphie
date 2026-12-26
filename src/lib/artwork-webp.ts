import type { Sharp } from "sharp";

/** Seul encodage des photos d’œuvres, du téléversement aux versions réduites.
 * Toujours sans perte : une compression avec perte ramène l’encre noire
 * (#000000) à un gris foncé. */
export function artworkWebp(image: Sharp): Promise<Buffer> {
  return image.webp({ lossless: true }).toBuffer();
}
