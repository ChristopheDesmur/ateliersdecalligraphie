// Garde-fou du noir pur des œuvres de la galerie. Lancé à la fin de chaque
// build : une vignette avec perte ou une encre grise fait échouer le build.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import sharp from "sharp";
import yaml from "js-yaml";

const ASSETS = new URL("../public/assets/", import.meta.url);
const THUMBS = new URL("../dist/client/galerie/images/", import.meta.url);

// Œuvres corrigées. L’empreinte porte sur les pixels colorés et clairs (sceaux,
// papier), pas sur le fichier : le recompresser sans perte ne la change pas.
// Si une œuvre est volontairement retouchée, reprendre l’empreinte affichée.
const PROTECTED = {
  "FUKU-Bonheur.webp": "a8092752cb1eade6",
  "SO-la-posture-c2g.webp": "e78da59b1f744e9c",
  "art-energetique-chinois-1.webp": "e5d6799c02af4cd2",
  "cours-calligraphie-colleges.webp": "6a6bb830d469c95c",
  "cours-calligraphie-universites-grandes-ecoles.webp": "07db680eaef9f730",
  "cours-de-chinois.webp": "4dddda6f7993e92b",
  "entreprises.webp": "278d9c1f021529b7",
  "mushotoku-c2g.webp": "fdd19337c40eda3b",
};

const raw = (image) => image.removeAlpha().raw().toBuffer({ resolveWithObject: true });

// VP8L : flux WebP sans perte ; « VP8 » (avec espace) : flux avec perte.
function isLossless(file) {
  for (let at = 12; at + 8 <= file.length; ) {
    const type = file.toString("latin1", at, at + 4);
    if (type === "VP8L") return true;
    if (type === "VP8 ") return false;
    const size = file.readUInt32LE(at + 4);
    at += 8 + size + (size % 2);
  }
  return false;
}

// Encre pleine : pixel neutre plus sombre que `limit`, comme tout son voisinage
// 5 × 5. Les bords et le pinceau sec gardent leurs gris et ne sont pas concernés.
function solidInk({ data, info: { width, height } }, limit) {
  const dark = new Uint8Array(width * height);
  for (let i = 0; i < dark.length; i++) {
    const [r, g, b] = data.subarray(3 * i, 3 * i + 3);
    const max = Math.max(r, g, b);
    dark[i] = max < limit && max - Math.min(r, g, b) < 40 ? 1 : 0;
  }
  const pixels = [];
  for (let y = 2; y < height - 2; y++) {
    next: for (let x = 2; x < width - 2; x++) {
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++)
          if (!dark[(y + dy) * width + x + dx]) continue next;
      pixels.push(y * width + x);
    }
  }
  return pixels;
}

function protectedColours({ data }) {
  const hash = createHash("sha256");
  for (let i = 0; i < data.length; i += 3) {
    const [r, g, b] = data.subarray(i, i + 3);
    if (Math.max(r, g, b) >= 224 || r - Math.max(g, b) >= 60) hash.update(`${i}:${r},${g},${b};`);
  }
  return hash.digest("hex").slice(0, 16);
}

for (const [name, colours] of Object.entries(PROTECTED)) {
  test(`${name} : encre pleine en #000000, sceaux et papier intacts`, async () => {
    const file = fs.readFileSync(new URL(name, ASSETS));
    assert.ok(isLossless(file), "l’image doit rester en WebP sans perte");
    const image = await raw(sharp(file, { ignoreIcc: true }));
    const { width } = image.info;
    const isBlack = (i) => !(image.data[3 * i] || image.data[3 * i + 1] || image.data[3 * i + 2]);

    const ink = solidInk(image, 50);
    assert.ok(ink.length > 0, "aucune encre pleine trouvée");
    const grey = ink.filter((i) => !isBlack(i));
    assert.equal(grey.length, 0, `${grey.length} pixels d’encre pleine ne sont pas #000000`);

    // Un éclat clair de pinceau sec touche toujours du noir ; un aplat gris, non.
    const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => dy * width + dx));
    const patches = solidInk(image, 110).filter((i) => !around.some((o) => isBlack(i + o)));
    assert.equal(patches.length, 0, `${patches.length} pixels forment un aplat gris dans l’encre`);

    assert.equal(protectedColours(image), colours, "couleurs des sceaux ou du papier modifiées");
  });
}

test("vignettes du build : sans perte et fidèles aux images corrigées", async () => {
  assert.ok(fs.existsSync(THUMBS), "vignettes absentes : lancer d’abord le build");
  const products = yaml.load(fs.readFileSync(new URL("../src/data/products.yaml", import.meta.url), "utf8"));
  const corrected = products.filter((p) => Object.hasOwn(PROTECTED, p.photo.src.replace("/assets/", "")));
  for (const { id, photo } of corrected) {
    const files = fs.readdirSync(THUMBS).filter((f) => f === `${id}-vignette.webp` || f === `${id}-vue.webp`);
    assert.ok(files.includes(`${id}-vignette.webp`), `vignette absente pour ${id}`);
    for (const f of files) {
      const file = fs.readFileSync(new URL(f, THUMBS));
      assert.ok(isLossless(file), `${f} est compressée avec perte`);
      const output = await raw(sharp(file));
      const max = Math.max(output.info.width, output.info.height);
      const source = sharp(fs.readFileSync(new URL(`../public${photo.src}`, import.meta.url)));
      const expected = await raw(source.resize({ width: max, height: max, fit: "inside" }));
      assert.ok(output.data.equals(expected.data), `${f} diffère de l’image corrigée réduite`);
    }
  }
});
