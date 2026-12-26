// Garde-fou du noir pur des œuvres de la galerie. Lancé à la fin de chaque
// build : une vignette avec perte ou une encre grise fait échouer le build.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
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

// Un éclat clair de pinceau sec touche toujours du noir ; un aplat gris, non.
function assertNoGreyPatch(image, name) {
  const { data, info: { width } } = image;
  const isBlack = (i) => !(data[3 * i] || data[3 * i + 1] || data[3 * i + 2]);
  const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => dy * width + dx));
  const ink = solidInk(image, 110);
  assert.ok(ink.some(isBlack), `${name} : aucune encre pleine en #000000`);
  const patches = ink.filter((i) => !around.some((o) => isBlack(i + o)));
  assert.equal(patches.length, 0, `${name} : ${patches.length} pixels forment un aplat gris dans l’encre`);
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
    const isBlack = (i) => !(image.data[3 * i] || image.data[3 * i + 1] || image.data[3 * i + 2]);

    const ink = solidInk(image, 50);
    assert.ok(ink.length > 0, "aucune encre pleine trouvée");
    const grey = ink.filter((i) => !isBlack(i));
    assert.equal(grey.length, 0, `${grey.length} pixels d’encre pleine ne sont pas #000000`);

    assertNoGreyPatch(image, name);
    assert.equal(protectedColours(image), colours, "couleurs des sceaux ou du papier modifiées");
  });
}

test("versions réduites du build : sans perte et fidèles aux images sources", async () => {
  assert.ok(fs.existsSync(THUMBS), "vignettes absentes : lancer d’abord le build");
  const products = yaml.load(fs.readFileSync(new URL("../src/data/products.yaml", import.meta.url), "utf8"));
  const built = fs.readdirSync(THUMBS);
  for (const { id, photo } of products.filter((p) => p.photo.src.startsWith("/assets/"))) {
    const source = fs.readFileSync(new URL(`../public${photo.src}`, import.meta.url));
    for (const [variant, max] of [["vignette", 200], ["vue", 1600]]) {
      const name = `${id}-${variant}.webp`;
      if (Math.max(photo.width, photo.height) <= max) continue;
      assert.ok(built.includes(name), `${name} absente du build`);
      await assertFaithful(fs.readFileSync(new URL(name, THUMBS)), source, max, name);
    }
  }
});

// --- Téléversement et versions réduites : les vraies routes sont exécutées ---

/** Sortie sans perte, identique pixel pour pixel à la source (réduite à `max` si
 * fourni), donc mêmes sceaux et même papier, avec des aplats d’encre en #000000. */
async function assertFaithful(output, source, max, name) {
  assert.ok(isLossless(output), `${name} est compressée avec perte`);
  let expected = sharp(source).rotate();
  if (max) expected = expected.resize({ width: max, height: max, fit: "inside", withoutEnlargement: true });
  const [got, want] = await Promise.all([raw(sharp(output)), raw(expected)]);
  assert.deepEqual([got.info.width, got.info.height], [want.info.width, want.info.height], `${name} : dimensions`);
  assert.ok(got.data.equals(want.data), `${name} : pixels différents de la source`);
  assert.ok(solidInk(got, 1).length > 0, `${name} : aucun aplat d’encre en #000000`);
  return got;
}

// Alias « @/ » et imports sans extension d’Astro. Seul l’enregistrement
// (commit GitHub ou git local) est remplacé : rien n’est écrit dans le dépôt.
const SRC = new URL("../src/", import.meta.url);
const saved = [];
globalThis.__savedArtworks = saved;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/admin/store") {
      const stub = "export const saveBinaryFile = async (path, buffer) => (globalThis.__savedArtworks.push({ path, buffer }), { mode: 'local' });";
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
    }
    const local = specifier.startsWith("@/") ? new URL(specifier.slice(2), SRC)
      : specifier.startsWith("./") && context.parentURL?.startsWith(SRC.href) ? new URL(specifier, context.parentURL)
      : null;
    if (local && !path.extname(local.pathname)) return next(`${local.href}.ts`, context);
    return next(specifier, context);
  },
});

async function upload(file, name, fields = { usage: "artwork" }) {
  process.env.ADMIN_SESSION_SECRET ??= "secret-de-test";
  const auth = await import(new URL("lib/admin/auth.ts", SRC));
  const { POST } = await import(new URL("pages/api/admin/upload-image.ts", SRC));
  const token = auth.createSessionToken();
  const body = new FormData();
  body.append("file", new File([file], name, { type: `image/${path.extname(name).slice(1)}` }));
  body.append("nameHint", "oeuvre-test");
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  const response = await POST({
    request: new Request("http://localhost/api/admin/upload-image", {
      method: "POST",
      headers: { cookie: `${auth.SESSION_COOKIE_NAME}=${token}`, "x-csrf-token": auth.createCsrfToken(token) },
      body,
    }),
  });
  return { status: response.status, ...(await response.json()) };
}

/** Une œuvre réelle agrandie : aplats noirs, pinceau sec, sceaux et papier. */
const large = (name, size) => sharp(fs.readFileSync(new URL(name, ASSETS))).resize({ width: size, height: size, fit: "inside" });

test("téléversement d’une œuvre : pixels et dimensions d’origine, puis re-téléversement identique", async () => {
  // Au-delà de 2400 px, limite des autres photos du site
  const source = await large("cours-de-chinois.webp", 2600).png().toBuffer();
  const first = await upload(source, "oeuvre.png");
  assert.equal(first.status, 200, first.error);
  assert.deepEqual([Math.max(first.width, first.height), first.path], [2600, `/${saved.at(-1).path.replace("public/", "")}`]);
  await assertFaithful(saved.at(-1).buffer, source, null, "œuvre téléversée");

  const again = await upload(saved.at(-1).buffer, "oeuvre.webp");
  assert.equal(again.status, 200, again.error);
  await assertFaithful(saved.at(-1).buffer, source, null, "œuvre re-téléversée");
  assert.ok(!fs.existsSync(new URL(`../${saved.at(-1).path}`, import.meta.url)), "un fichier existant serait remplacé");
});

test("re-téléversement des œuvres corrigées : aucun pixel modifié", async () => {
  for (const name of Object.keys(PROTECTED)) {
    const source = fs.readFileSync(new URL(name, ASSETS));
    const result = await upload(source, name);
    assert.equal(result.status, 200, result.error);
    const output = await assertFaithful(saved.at(-1).buffer, source, null, name);
    assert.equal(protectedColours(output), PROTECTED[name], `${name} : sceaux ou papier modifiés`);
  }
});

test("téléversement d’une photo JPEG orientée : aucune perte ajoutée, orientation appliquée", async () => {
  const source = await large("SO-la-posture-c2g.webp", 1700).jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer();
  const result = await upload(source, "oeuvre.jpeg");
  assert.equal(result.status, 200, result.error);
  await assertFaithful(saved.at(-1).buffer, source, null, "photo JPEG");
});

test("téléversement d’une œuvre tronquée : refusé, rien n’est enregistré", async () => {
  const source = await large("entreprises.webp", 800).jpeg().toBuffer();
  const before = saved.length;
  assert.equal((await upload(source.subarray(0, source.length / 2), "oeuvre.jpeg")).status, 400);
  assert.equal(saved.length, before);
});

test("le formulaire de la galerie signale bien une œuvre", () => {
  const form = fs.readFileSync(new URL("pages/admin/products.astro", SRC), "utf8");
  assert.match(form, /fd\.append\("usage", "artwork"\)/);
});

test("œuvre de plus de 1600 px : toutes les versions réduites sont sans perte", async () => {
  const { VARIANTS, needsVariant, artworkImage } = await import(new URL("data/artwork-images.ts", SRC));
  const { GET } = await import(new URL("pages/galerie/images/[file].webp.ts", SRC));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oeuvre-"));
  const cwd = process.cwd();
  try {
    fs.mkdirSync(path.join(root, "public/assets"), { recursive: true });
    const source = await large("FUKU-Bonheur.webp", 2000).webp({ lossless: true }).toBuffer();
    fs.writeFileSync(path.join(root, "public/assets/grande.webp"), source);
    const { width, height } = await sharp(source).metadata();
    const artwork = { slug: "grande", src: "/assets/grande.webp", width, height };
    process.chdir(root); // la route lit ./public
    for (const [variant, { max }] of Object.entries(VARIANTS)) {
      assert.ok(needsVariant(artwork, variant), variant);
      assert.equal(artworkImage(artwork, variant), `/galerie/images/grande-${variant}.webp`);
      const response = await GET({ props: { src: artwork.src, variant } });
      const output = Buffer.from(await response.arrayBuffer());
      await assertFaithful(output, source, max, variant);
    }
  } finally {
    process.chdir(cwd);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
