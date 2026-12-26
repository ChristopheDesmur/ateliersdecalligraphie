// Enregistrements de l’administration face à un faux GitHub en mémoire : aucune
// requête réelle, aucun commit. Seules sessions : celles d’un mot de passe jetable.
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import yaml from "js-yaml";

registerHooks({
  resolve(specifier, context, next) {
    const local = /^\.\.?\//.test(specifier) && context.parentURL?.includes("/src/") && !path.extname(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  },
});

const { assertSameVersion, computeVersion, deleteTextFile, gitBlobSha, loadTextFile, saveBinaryFile, saveTextFile } = await import("../src/lib/admin/store.ts");
const { describeSaveError } = await import("../src/lib/admin/save-errors.ts");
const { applyInterventionAction } = await import("../src/lib/admin/interventions.ts");
const { applyFaqAction } = await import("../src/lib/admin/faq.ts");
const { applyPriceUpdate } = await import("../src/lib/admin/prices.ts");
const { applyContactUpdate } = await import("../src/lib/admin/contact.ts");
const { applyHeroUpdate } = await import("../src/lib/admin/hero.ts");
const { applyVenueAction } = await import("../src/lib/admin/venues.ts");
const { applyTestimonialAction } = await import("../src/lib/admin/testimonials.ts");
const { applyInstitutionAction } = await import("../src/lib/admin/institutions.ts");
const { applyEventAction } = await import("../src/lib/admin/events.ts");
const { applyProductAction } = await import("../src/lib/admin/products.ts");
const { createPageFile, deletePageFile, loadLivePages, savePageFile } = await import("../src/lib/pages/store.ts");
const { deletePages } = await import("../src/lib/pages/bulk-delete.ts");
const { listProductPriceRefs } = await import("../src/data/product-prices.ts");
const { openEditor, openPagesList, openRoutes, openScreen, openSettings } = await import("./aide-ecran.mjs");

const SRC = new URL("../src/", import.meta.url).pathname;
const PRICES = "src/data/prices.yaml";
const AUDIENCES = "src/data/interventions.yaml";
const FAQ = "src/data/faq.yaml";
const CONTACT = "src/data/contact.yaml";
const HERO = "src/data/hero.yaml";
const VENUES = "src/data/venues.yaml";
const TESTIMONIALS = "src/data/testimonials.yaml";
const INSTITUTIONS = "src/data/institutions.yaml";
const EVENTS = "src/content/ateliers.yaml";
const PRODUCTS = "src/data/products.yaml";
const PAGE = "src/content/blog/page-test.md";
const FILES = [PRICES, AUDIENCES, FAQ, CONTACT, HERO, VENUES, TESTIMONIALS, INSTITUTIONS, EVENTS, PRODUCTS];
const original = Object.fromEntries(FILES.map((p) => [p, fs.readFileSync(path.join(SRC, "..", p), "utf8")]));
original[PAGE] = "---\ntitle: Test\n---\n\nUn.\n";
// Une institution qu’aucun événement ne cite, donc supprimable.
original[INSTITUTIONS] += "institution-libre:\n  name: Libre\n";
original[AUDIENCES] += "format-libre:\n  eyebrow: Libre\n  title: Libre\n  description: Libre\n  href: /format-libre\n  price_ref: interventions.ht_heure_standard\n";
// Événements à venir : les événements passés sont verrouillés.
original[EVENTS] += `"2998":\n${[1, 2, 3].map((n) => `  - from: "2998-01-0${n} 10:00"\n    to: "2998-01-0${n} 12:00"\n    titre: "Futur ${n}"\n    lieu: "Lyon"\n`).join("")}`;

const blobSha = (text) => crypto.createHash("sha1").update(`blob ${Buffer.byteLength(text)}\0${text}`).digest("hex");

/** Le strict nécessaire de l’API Git de GitHub, avec son refus « not a fast forward ». */
function fakeGitHub(files) {
  const commits = new Map([["c0", { files, parent: null }]]);
  const trees = new Map([["c0", files]]);
  const gh = { head: "c0", hook: () => {}, publications: 0 };
  let n = 0;
  gh.files = () => commits.get(gh.head).files;
  gh.push = (change) => {
    const sha = `c${++n}`;
    commits.set(sha, { files: { ...gh.files(), ...change }, parent: gh.head });
    trees.set(sha, commits.get(sha).files);
    gh.head = sha;
  };
  gh.fetch = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const route = pathname.replace(/^\/repos\/[^/]+\/[^/]+/, "");
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : {};
    const early = await gh.hook(method, route, searchParams.get("ref"));
    if (early) return early;
    if (route.startsWith("/contents/")) {
      const ref = searchParams.get("ref");
      const content = commits.get(commits.has(ref) ? ref : gh.head).files[route.slice("/contents/".length)];
      if (content === undefined) {
        const dir = `${route.slice("/contents/".length)}/`;
        const entries = Object.entries(gh.files()).filter(([file]) => file.startsWith(dir));
        if (entries.length > 0) return Response.json(entries.map(([file, text]) => ({ type: "file", path: file, sha: blobSha(text) })));
      }
      if (content === undefined) return Response.json({ message: "Not Found" }, { status: 404 });
      return Response.json({ content: Buffer.from(content).toString("base64") });
    }
    if (route.startsWith("/git/ref/")) return Response.json({ object: { sha: gh.head } });
    if (method === "GET") return Response.json({ tree: { sha: route.split("/").pop() } });
    if (route === "/git/blobs") return Response.json({ sha: "image" });
    if (route === "/git/trees") {
      const sha = `t${++n}`;
      const [{ path: file, content, sha: blob }] = body.tree;
      const next = { ...trees.get(body.base_tree), [file]: content ?? `blob ${blob}` };
      if (blob === null) delete next[file];
      trees.set(sha, next);
      return Response.json({ sha });
    }
    if (route === "/git/commits") {
      const sha = `c${++n}`;
      commits.set(sha, { files: trees.get(body.tree), parent: body.parents[0] });
      trees.set(sha, trees.get(body.tree));
      return Response.json({ sha });
    }
    if (method === "PATCH") {
      if (!body.force && commits.get(body.sha).parent !== gh.head) return Response.json({ message: "Update is not a fast forward" }, { status: 422 });
      gh.head = body.sha;
      gh.publications++;
      return Response.json({ object: { sha: gh.head } });
    }
    throw new Error(`requête inattendue ${method} ${route}`);
  };
  return gh;
}

const saved = {};
let gh;
beforeEach(() => {
  Object.assign(saved, { cwd: process.cwd(), fetch: globalThis.fetch, token: process.env.GITHUB_TOKEN, vercel: process.env.VERCEL });
  delete process.env.VERCEL; // défini pendant la construction sur Vercel : les tests choisissent eux-mêmes
  saved.tmp = fs.mkdtempSync(path.join(os.tmpdir(), "admin-"));
  process.chdir(saved.tmp); // jamais dans le dépôt, même si un test se trompe
  process.env.GITHUB_TOKEN = "factice";
  gh = fakeGitHub({ ...original });
  globalThis.fetch = gh.fetch;
});
afterEach(() => {
  globalThis.fetch = saved.fetch;
  if (saved.token === undefined) delete process.env.GITHUB_TOKEN;
  else process.env.GITHUB_TOKEN = saved.token;
  if (saved.vercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = saved.vercel;
  process.chdir(saved.cwd);
  fs.rmSync(saved.tmp, { recursive: true, force: true });
});

const open = async (file) => computeVersion(await loadTextFile(file));
/** Fonction de validation de chaque ressource, et fichiers liés qu’elle consulte. */
const APPLY = {
  [PRICES]: applyPriceUpdate, [AUDIENCES]: applyInterventionAction, [FAQ]: applyFaqAction, [CONTACT]: applyContactUpdate, [HERO]: applyHeroUpdate,
  [VENUES]: applyVenueAction, [TESTIMONIALS]: applyTestimonialAction, [INSTITUTIONS]: applyInstitutionAction, [EVENTS]: applyEventAction, [PRODUCTS]: applyProductAction,
};
const RELATED = { [AUDIENCES]: PRICES, [FAQ]: PRICES, [INSTITUTIONS]: EVENTS, [EVENTS]: INSTITUTIONS, [PRODUCTS]: PRICES };
/** Même enchaînement que les routes : relire, comparer, valider, publier. */
async function submit(file, body) {
  const current = await loadTextFile(file);
  assertSameVersion(current, body.expectedVersion);
  const related = RELATED[file] && (await loadTextFile(RELATED[file]));
  const { yaml: next, usesInstitution } = APPLY[file](body, current, related);
  const pinned = (file === INSTITUTIONS && body.action === "delete") || usesInstitution || (file === PRODUCTS && body.action !== "delete");
  return saveTextFile(file, next, "test", body.expectedVersion, pinned ? { [RELATED[file]]: computeVersion(related) } : {});
}
const isConflict = (err) => {
  const { status, body } = describeSaveError(err);
  return status === 409 && body.conflict === true && /Rien n’a été enregistré/.test(body.error) && /rechargez la page/.test(body.error);
};

const data = Object.fromEntries(FILES.map((f) => [f, yaml.load(original[f])]));
const ids = (file) => Object.keys(data[file]);
const update = (file, key, field, i) => ({ action: "update", originalId: ids(file)[i], [key]: { ...data[file][ids(file)[i]], [field]: `modifié ${i}` } });
const event = (titre, lieu = "Lyon") => ({ from: "2998-02-01 10:00", to: "2998-02-01 12:00", titre, lieu });
const freeInstitutions = ids(INSTITUTIONS).filter((id) => !original[EVENTS].includes(`@institution:${id}`));
const asDocuments = (inst) => ({ ...inst, documents: Object.entries(inst.documents ?? {}).map(([key, url]) => ({ key, url })) });

/** Pour chaque ressource, plusieurs opérations : la première est celle d’Alice, toutes les autres sont essayées par Bob. */
const EDITS = {
  [PRICES]: [{ values: { "interventions.ht_heure_standard": 71 } }, { values: { "interventions.ht_heure_entreprises": 72 } }],
  [AUDIENCES]: [update(AUDIENCES, "intervention", "description", 0), update(AUDIENCES, "intervention", "description", 1), { action: "create", intervention: { ...data[AUDIENCES].colleges, title: "Autre", href: "/autre" } }],
  [FAQ]: [
    { action: "delete", id: ids(FAQ)[0] }, { action: "reorder", items: [{ id: ids(FAQ)[1], order: 9 }] }, update(FAQ, "faq", "answer", 2),
    { action: "create", faq: { category: "T", question: "Q ?", answer: "R." } }, { action: "delete", id: ids(FAQ)[3] },
  ],
  [CONTACT]: [{ values: { mobile: "01 02 03 04 05" } }, { values: { email: "nouveau@example.org" } }],
  [HERO]: [{ hero: { ...data[HERO], title: "Titre d’Alice" } }, { hero: { ...data[HERO], intro: "Intro de Bob" } }],
  [VENUES]: [update(VENUES, "venue", "name", 0), update(VENUES, "venue", "name", 1), { action: "create", venue: { ...data[VENUES][ids(VENUES)[0]], name: "Nouveau" } }, { action: "delete", id: ids(VENUES)[1] }],
  [TESTIMONIALS]: [
    update(TESTIMONIALS, "testimonial", "quote", 0), update(TESTIMONIALS, "testimonial", "quote", 1),
    { action: "create", testimonial: { ...data[TESTIMONIALS][ids(TESTIMONIALS)[0]], author: "Nouvelle personne" } }, { action: "delete", id: ids(TESTIMONIALS)[1] },
  ],
  [INSTITUTIONS]: [
    ...[0, 1].map((i) => ({ action: "update", originalId: ids(INSTITUTIONS)[i], institution: { ...asDocuments(data[INSTITUTIONS][ids(INSTITUTIONS)[i]]), name: `modifié ${i}` } })),
    { action: "create", institution: { name: "Nouvelle institution" } }, { action: "delete", id: freeInstitutions.at(-1) },
  ],
  [EVENTS]: [
    { action: "delete", year: "2998", index: 0 }, { action: "update", originalYear: "2998", originalIndex: 1, event: event("Modifié par Bob") },
    { action: "create", event: event("Nouveau") }, { action: "delete", year: "2998", index: 1 },
  ],
  [PRODUCTS]: [
    ...[0, 1].map((i) => ({ action: "update", originalId: data[PRODUCTS][i].id, product: { ...data[PRODUCTS][i], title: `modifié ${i}` } })),
    { action: "create", product: { ...data[PRODUCTS][0], id: "oeuvre-test" } }, { action: "delete", id: data[PRODUCTS][1].id },
  ],
};

for (const file of FILES) {
  const name = path.basename(file);
  const [alice, ...bobs] = EDITS[file];
  const label = (edit) => edit.action ?? "enregistrement";

  bobs.forEach((bob) => {
    test(`${name} : ${label(bob)} avec une version périmée est refusé, puis passe après rechargement`, async () => {
      const [versionAlice, versionBob] = [await open(file), await open(file)];
      await submit(file, { ...alice, expectedVersion: versionAlice });
      const afterAlice = gh.files()[file];
      assert.notEqual(afterAlice, original[file], "l’enregistrement d’Alice change bien le fichier");

      const attempt = { ...bob, expectedVersion: versionBob };
      const typed = structuredClone(attempt);
      for (let i = 0; i < 2; i++) await assert.rejects(submit(file, attempt), isConflict, "refusé aussi au second essai sans rechargement");
      // Sans la première comparaison, la publication elle-même refuse encore.
      await assert.rejects(saveTextFile(file, "écrasé: 1\n", "test", versionBob), isConflict);
      assert.deepEqual(attempt, typed, "la saisie de Bob n’est pas altérée");
      assert.equal(gh.files()[file], afterAlice, "le travail d’Alice est intact");
      assert.equal(gh.publications, 1);
    });
  });

  test(`${name} : après rechargement, les deux changements sont là`, async () => {
    const bob = bobs[0];
    await submit(file, { ...alice, expectedVersion: await open(file) });
    // Les événements sont repérés par leur rang : celui de Bob a reculé d’une place.
    const reloaded = file === EVENTS ? { ...bob, originalIndex: 0 } : file === HERO ? { hero: { ...yaml.load(gh.files()[HERO]), intro: "Intro de Bob" } } : bob;
    const result = await submit(file, { ...reloaded, expectedVersion: await open(file) });
    assert.equal(result.version, computeVersion(gh.files()[file]));
    const related = original[RELATED[file]];
    const both = APPLY[file](reloaded, APPLY[file](alice, original[file], related).yaml, related).yaml;
    assert.deepEqual(yaml.load(gh.files()[file]), yaml.load(both));
  });

  test(`${name} : un écran sans version est refusé`, async () => {
    await assert.rejects(submit(file, alice), isConflict);
    await assert.rejects(saveTextFile(file, "a: 1\n", "test"), isConflict);
    assert.equal(gh.publications, 0);
  });

  test(`${name} : un changement du même fichier juste avant la publication est détecté`, async () => {
    const other = `${original[file]}\n# modifié ailleurs\n`;
    gh.hook = (method) => { if (method === "PATCH" && gh.head === "c0") gh.push({ [file]: other }); };
    await assert.rejects(submit(file, { ...alice, expectedVersion: await open(file) }), isConflict);
    assert.equal(gh.files()[file], other);
    assert.equal(gh.publications, 0);
  });

  test(`${name} : un changement sans rapport au même moment est conservé, et l’enregistrement passe`, async () => {
    gh.hook = (method) => { if (method === "PATCH" && gh.head === "c0") gh.push({ "README.md": "autre" }); };
    await submit(file, { ...alice, expectedVersion: await open(file) });
    assert.notEqual(gh.files()[file], original[file]);
    assert.equal(gh.files()["README.md"], "autre");
  });

  test(`${name} : un échec de GitHub laisse tout en place et le dit`, async () => {
    for (const [method, route] of [["GET", "/git/ref/"], ["POST", "/git/trees"], ["POST", "/git/commits"], ["PATCH", "/git/refs/"]]) {
      for (const status of [403, 500]) {
        gh = fakeGitHub({ ...original });
        globalThis.fetch = gh.fetch;
        const expectedVersion = await open(file);
        gh.hook = (m, r) => (m === method && r.startsWith(route) ? Response.json({ message: "panne" }, { status }) : undefined);
        const err = await submit(file, { ...alice, expectedVersion }).then(() => null, (e) => e);
        const where = `${method} ${route} ${status}`;
        assert.ok(err, where);
        assert.deepEqual(gh.files(), original, where);
        assert.match(describeSaveError(err).body.error, method === "PATCH" && status === 500 ? /n’a pas confirmé/ : /Rien n’a été publié/, where);
      }
    }
  });
}

test("la version renvoyée permet d’enregistrer deux fois de suite", async () => {
  const { version } = await submit(PRICES, { ...EDITS[PRICES][0], expectedVersion: await open(PRICES) });
  await submit(PRICES, { ...EDITS[PRICES][1], expectedVersion: version });
  assert.deepEqual(yaml.load(gh.files()[PRICES]).interventions, { ht_heure_standard: 71, ht_heure_entreprises: 72 });
});

test("une branche qui avance sans cesse finit en conflit, sans boucle", async () => {
  let i = 0;
  gh.hook = (method) => { if (method === "PATCH") gh.push({ [FAQ]: `autre: ${++i}\n` }); };
  await assert.rejects(submit(PRICES, { ...EDITS[PRICES][0], expectedVersion: await open(PRICES) }), isConflict);
  assert.equal(i, 3);
  assert.equal(gh.files()[PRICES], original[PRICES]);
});

test("une réponse perdue après publication n’est annoncée réussie que si GitHub le confirme", async () => {
  const lose = (publish) => {
    gh = fakeGitHub({ ...original });
    globalThis.fetch = async (url, init) => {
      if (init?.method !== "PATCH") return gh.fetch(url, init);
      if (publish) await gh.fetch(url, init);
      throw new TypeError("fetch failed");
    };
  };
  lose(true);
  const result = await submit(PRICES, { ...EDITS[PRICES][0], expectedVersion: await open(PRICES) });
  assert.equal(result.commitSha, gh.head);
  lose(false);
  await assert.rejects(submit(PRICES, { ...EDITS[PRICES][0], expectedVersion: await open(PRICES) }), /n’a pas confirmé l’enregistrement.*rechargez/);
  assert.equal(gh.files()[PRICES], original[PRICES]);
});

test("en local, un fichier modifié entre-temps n’est pas écrasé", async () => {
  delete process.env.GITHUB_TOKEN;
  fs.writeFileSync("f.yaml", "plus récent");
  await assert.rejects(saveTextFile("f.yaml", "ma version", "test", computeVersion("ancien")), isConflict);
  assert.equal(fs.readFileSync("f.yaml", "utf8"), "plus récent");
});

test("une saisie invalide n’est jamais publiée", async () => {
  const invalid = {
    [CONTACT]: { values: { mobile: "01", email: "pas une adresse" } },
    [HERO]: { hero: { title: "" } },
    [VENUES]: { action: "create", venue: { name: "Sans adresse" } },
    [TESTIMONIALS]: { action: "create", testimonial: { author: "Sans citation" } },
    [INSTITUTIONS]: { action: "create", institution: { name: "" } },
    [EVENTS]: { action: "create", event: event("Lieu disparu", "@institution:inconnue") },
    [PRODUCTS]: { action: "create", product: { id: "Identifiant Invalide" } },
  };
  for (const [file, body] of Object.entries(invalid)) {
    const expectedVersion = await open(file);
    await assert.rejects(submit(file, { ...body, expectedVersion }), (err) => describeSaveError(err).status === 400, file);
    if (body.action) await assert.rejects(submit(file, { action: "inconnue", expectedVersion }), /Action inconnue/, file);
  }
  assert.equal(gh.publications, 0);
  assert.deepEqual(gh.files(), original);
});

test("œuvres : une référence de prix absente, inconnue ou mal écrite est refusée en nommant l’œuvre", async () => {
  const product = data[PRODUCTS][0];
  const cases = [
    [undefined, /n’a pas de référence/], ["", /n’a pas de référence/], ["   ", /n’a pas de référence/],
    ["galerie.disparue", /« galerie\.disparue », qui n’existe pas/], ["constructor.name", /n’existe pas/], ["galerie.sur_demande.length", /n’existe pas/],
    ["galerie..sur_demande", /mal écrite : « galerie\.\.sur_demande »/], ["45 €", /mal écrite/], [{ a: 1 }, /mal écrite/],
    ["galerie", /pas un libellé/], ["interventions.ht_heure_standard", /pas un libellé/],
  ];
  for (const [price_ref, reason] of cases) {
    for (const body of [{ action: "update", originalId: product.id, product: { ...product, price_ref } }, { action: "create", product: { ...product, id: "neuve", price_ref } }]) {
      const typed = structuredClone(body);
      const err = await submit(PRODUCTS, { ...body, expectedVersion: await open(PRODUCTS) }).then(() => null, (e) => e);
      assert.ok(err, `${price_ref}`);
      const { status, body: answer } = describeSaveError(err);
      assert.equal(status, 400);
      assert.match(answer.error, reason);
      assert.ok(answer.error.includes(`« ${product.title} » (${body.product.id})`) && answer.error.includes("Références possibles : galerie.sur_demande"));
      assert.deepEqual(body, typed);
    }
  }
  assert.equal(gh.publications, 0);
  await submit(PRODUCTS, { action: "create", product: { ...product, id: "neuve", price_ref: " galerie.sur_demande " }, expectedVersion: await open(PRODUCTS) });
  assert.equal(yaml.load(gh.files()[PRODUCTS]).at(-1).price_ref, "galerie.sur_demande");
  assert.deepEqual(listProductPriceRefs(data[PRICES]), ["galerie.sur_demande"]);
});

test("œuvres : tarif supprimé entre l’ouverture du formulaire et l’enregistrement, ou pendant", async () => {
  const without = original[PRICES].replace("  sur_demande:", "  autre:");
  assert.notEqual(without, original[PRICES]);
  const edit = { ...EDITS[PRODUCTS][0], expectedVersion: await open(PRODUCTS) };
  gh.hook = (method) => { if (method === "PATCH" && gh.head === "c0") gh.push({ [PRICES]: without }); };
  await assert.rejects(submit(PRODUCTS, edit), isConflict, "supprimé pendant la publication");
  await assert.rejects(submit(PRODUCTS, edit), /« galerie\.sur_demande », qui n’existe pas/, "supprimé avant");
  assert.equal(gh.files()[PRODUCTS], original[PRODUCTS]);
  // Retirer une œuvre reste possible : cela ne dépend d’aucun tarif.
  await submit(PRODUCTS, { action: "delete", id: data[PRODUCTS][0].id, expectedVersion: await open(PRODUCTS) });
});

test("œuvres : la construction du site s’arrête et nomme toutes les références invalides", async () => {
  fs.mkdirSync("src/data", { recursive: true });
  fs.writeFileSync(PRICES, original[PRICES]);
  fs.writeFileSync(PRODUCTS, original[PRODUCTS]);
  const { artworks } = await import("../src/data/artworks.ts?valide");
  assert.ok(artworks.every((a) => a.price === data[PRICES].galerie.sur_demande));
  fs.writeFileSync(PRODUCTS, yaml.dump(data[PRODUCTS].map((p, i) => (i < 2 ? { ...p, price_ref: `galerie.absente_${i}` } : p))));
  await assert.rejects(import("../src/data/artworks.ts?invalide"), (err) => [0, 1].every((i) => err.message.includes(data[PRODUCTS][i].id) && err.message.includes(`galerie.absente_${i}`)));
});

// --- Vrais scripts des écrans : un formulaire ouvert pendant une autre action.

const clone = (value) => structuredClone(value);
/** Écran, champ modifié, lignes, ouverture et suppression d’un élément ; `removed` est supprimé pendant que `edited` est ouvert. */
const byKey = (name, file, field, removed = 0, edited = 1) => ({
  name, file, field, removed, edited,
  rows: (content) => Object.entries(content), value: ([, item]) => item[field],
  open: (screen, [id, item]) => screen.openForm(id, item), remove: (screen, [id, item]) => screen.remove(id, item),
});
const SCREENS = [
  byKey("venues", VENUES, "name"), byKey("testimonials", TESTIMONIALS, "quote"), byKey("faq", FAQ, "answer"),
  byKey("institutions", INSTITUTIONS, "name", ids(INSTITUTIONS).length - 1), byKey("interventions", AUDIENCES, "description", ids(AUDIENCES).length - 1),
  { ...byKey("products", PRODUCTS, "title"), rows: (content) => content, value: (item) => item.title, open: (screen, item) => screen.openForm(item), remove: (screen, item) => screen.remove(item) },
  {
    ...byKey("events", EVENTS, "titre"), rows: (content) => content[2998].map((item, i) => [i, item]),
    open: (screen, [i, item]) => screen.openForm("2998", i, item), remove: (screen, [i, item]) => screen.remove("2998", i, item),
  },
];
const LISTS = { [VENUES]: "venues", [TESTIMONIALS]: "testimonials", [FAQ]: "faqs", [INSTITUTIONS]: "institutions", [AUDIENCES]: "interventions", [PRODUCTS]: "products", [EVENTS]: "years" };
const FILE_OF = Object.fromEntries(SCREENS.map(({ name, file }) => [name, file]));

/** Les routes, sans leur authentification : même lecture, même enchaînement d’enregistrement. */
async function serve(method, name, body) {
  if (name === "auth") return Response.json({ csrfToken: "factice" });
  const file = FILE_OF[name];
  if (method === "GET") {
    const text = await loadTextFile(file);
    return Response.json({ [LISTS[file]]: yaml.load(text), categories: [], priceRefs: [], version: computeVersion(text) });
  }
  try {
    return Response.json({ success: true, ...(await submit(file, body)) });
  } catch (err) {
    const { status, body: answer } = describeSaveError(err);
    return Response.json(answer, { status });
  }
}

const GLOBALS = ["document", "window", "sessionStorage", "confirm", "FormData"];
const nativeFormData = globalThis.FormData;
afterEach(() => { for (const key of GLOBALS) delete globalThis[key]; globalThis.FormData = nativeFormData; });

for (const s of SCREENS) {
  const setup = async (opened = s.edited) => {
    const screen = await openScreen(s.name, serve);
    const rows = clone(s.rows(yaml.load(gh.files()[s.file])));
    s.open(screen, rows[opened]);
    screen.field(s.field).value = "saisie en cours";
    return { screen, rows };
  };
  const now = () => s.rows(yaml.load(gh.files()[s.file]));

  test(`écran ${s.name} : supprimer un autre élément ne bloque plus le formulaire ouvert`, async () => {
    const { screen, rows } = await setup();
    await s.remove(screen, rows[s.removed]);
    assert.equal(gh.publications, 1, screen.status());
    assert.equal(screen.field(s.field).value, "saisie en cours", "la suppression ne touche pas à la saisie");
    await screen.submit();
    assert.equal(gh.publications, 2, screen.status());
    const expected = rows.map(s.value).map((v, i) => (i === s.edited ? "saisie en cours" : v)).filter((_, i) => i !== s.removed);
    assert.deepEqual(now().map(s.value), expected, "le bon élément est modifié, les autres sont intacts");
  });

  test(`écran ${s.name} : supprimer l’élément ouvert ne permet pas de le recréer ni d’en écraser un autre`, async () => {
    const { screen, rows } = await setup(s.removed);
    await s.remove(screen, rows[s.removed]);
    assert.equal(gh.publications, 1, screen.status());
    const after = gh.files()[s.file];
    await screen.submit();
    assert.equal(gh.files()[s.file], after);
    assert.match(screen.status(), /Rien n’a été enregistré/);
    assert.equal(screen.field(s.field).value, "saisie en cours");
  });

  for (const moment of ["avant la suppression", "avant la suppression, liste relue entre les deux,", "juste après la suppression, avant la relecture de la liste", "après la relecture de la liste"]) {
    test(`écran ${s.name} : le changement d’un autre administrateur ${moment} est toujours refusé`, async () => {
      const { screen, rows } = await setup();
      const other = () => gh.push({ [s.file]: `${gh.files()[s.file]}\n# autre administrateur\n` });
      if (moment.startsWith("avant")) other();
      if (moment.includes("liste relue entre")) await screen.load();
      if (moment.startsWith("juste")) {
        const get = globalThis.fetch;
        globalThis.fetch = async (url, init) => {
          const res = await get(url, init);
          if (init?.method === "POST" && String(url).startsWith("/api/") && gh.publications === 1 && !/autre admin/.test(gh.files()[s.file])) other();
          return res;
        };
      }
      await s.remove(screen, rows[s.removed]);
      if (moment.startsWith("après")) other();
      const newer = gh.files()[s.file];
      assert.match(newer, /autre administrateur/);
      for (let i = 0; i < 2; i++) await screen.submit();
      assert.equal(gh.files()[s.file], newer, "rien n’est écrasé");
      assert.match(screen.status(), /Rien n’a été enregistré/);
      assert.equal(screen.field(s.field).value, "saisie en cours", "la saisie reste à l’écran");
    });
  }

  test(`écran ${s.name} : une suppression refusée par GitHub ne change rien au formulaire`, async () => {
    const { screen, rows } = await setup();
    gh.hook = (method) => (method === "PATCH" ? Response.json({ message: "panne" }, { status: 403 }) : undefined);
    await s.remove(screen, rows[s.removed]);
    assert.equal(gh.files()[s.file], original[s.file]);
    assert.match(screen.status(), /Rien n’a été publié/);
    gh.hook = () => {};
    await screen.submit();
    assert.equal(gh.publications, 1, screen.status());
  });
}

test("écran faq : déplacer d’autres questions ne bloque pas le formulaire, déplacer la question ouverte si", async () => {
  const inCategory = Object.entries(Object.groupBy(Object.entries(data[FAQ]), ([, f]) => f.category)).map(([, list]) => list).find((list) => list.length >= 3);
  const [first, second, third] = inCategory.toSorted((a, b) => a[1].order - b[1].order);
  for (const [opened, accepted] of [[third, true], [first, false]]) {
    gh = fakeGitHub({ ...original });
    globalThis.fetch = gh.fetch;
    const screen = await openScreen("faq", serve);
    screen.openForm(...clone(opened));
    screen.field("answer").value = "saisie en cours";
    await screen.moveItem(second[0], -1);
    assert.equal(gh.publications, 1, screen.status());
    await screen.submit();
    assert.equal(gh.publications, accepted ? 2 : 1, screen.status());
  }
});

test("écran events : supprimer plus bas ne décale rien, et le lieu choisi est gardé", async () => {
  const screen = await openScreen("events", serve);
  const rows = data[EVENTS][2998];
  screen.openForm("2998", 0, clone(rows[0]));
  screen.field("titre").value = "saisie en cours";
  await screen.remove("2998", 2, rows[2]);
  assert.equal(screen.field("lieu").value, "Lyon");
  await screen.submit();
  assert.deepEqual(yaml.load(gh.files()[EVENTS])[2998].map((e) => e.titre), ["saisie en cours", "Futur 2"]);
});

test("une institution ne disparaît pas pendant qu’un événement la cite, dans les deux sens", async () => {
  const id = freeInstitutions[0];
  const cites = `${original[EVENTS]}# "@institution:${id}"\n`;
  gh.hook = (method) => { if (method === "PATCH" && gh.head === "c0") gh.push({ [EVENTS]: cites }); };
  await assert.rejects(submit(INSTITUTIONS, { action: "delete", id, expectedVersion: await open(INSTITUTIONS) }), isConflict);
  assert.equal(gh.files()[INSTITUTIONS], original[INSTITUTIONS]);

  gh = fakeGitHub({ ...original });
  globalThis.fetch = gh.fetch;
  gh.hook = (method) => { if (method === "PATCH" && gh.head === "c0") gh.push({ [INSTITUTIONS]: "autre:\n  name: Autre\n" }); };
  const cite = { action: "create", event: event("Cite une institution", `@institution:${id}`) };
  await assert.rejects(submit(EVENTS, { ...cite, expectedVersion: await open(EVENTS) }), isConflict);
  assert.equal(gh.files()[EVENTS], original[EVENTS]);
});

test("pages : modification et suppression refusées si la page a changé ou disparu", async () => {
  const version = await open(PAGE);
  const newer = `${original[PAGE]}Deux.\n`;
  gh.push({ [PAGE]: newer });
  await assert.rejects(savePageFile(PAGE, "écrasé", version, "test"), isConflict);
  await assert.rejects(deletePageFile(PAGE, version, "test"), isConflict);
  await assert.rejects(deleteTextFile(PAGE, "test"), isConflict, "une suppression sans version est refusée");
  assert.equal(gh.files()[PAGE], newer);

  // Le même changement, mais arrivé pendant la suppression.
  gh.hook = (method) => { if (method === "PATCH" && gh.files()[PAGE] === newer) gh.push({ [PAGE]: `${newer}Trois.\n` }); };
  await assert.rejects(deletePageFile(PAGE, computeVersion(newer), "test"), isConflict);
  assert.equal(gh.files()[PAGE], `${newer}Trois.\n`);

  gh.hook = () => {};
  const saved = await savePageFile(PAGE, "a\n\n\n\nb", await open(PAGE), "test");
  await deletePageFile(PAGE, saved.version, "test");
  assert.equal(gh.files()[PAGE], undefined);
  await assert.rejects(savePageFile(PAGE, "recréée par erreur", saved.version, "test"), isConflict);
});

test("pages : une création n’écrase jamais, même si la lecture échoue ou si deux créations se croisent", async () => {
  await assert.rejects(createPageFile(PAGE, "écrasé", "test"), /existe déjà/);
  gh.hook = (method, route) => (route.startsWith("/contents/") ? Response.json({ message: "panne" }, { status: 500 }) : undefined);
  await assert.rejects(createPageFile(PAGE, "écrasé", "test"), (err) => /Rien n’a été publié/.test(describeSaveError(err).body.error));
  const other = "src/content/blog/croisee.md";
  gh.hook = (method) => { if (method === "PATCH" && !gh.files()[other]) gh.push({ [other]: "Alice" }); };
  await assert.rejects(createPageFile(other, "Bob", "test"), /existe déjà/);
  assert.equal(gh.files()[other], "Alice");
  assert.equal(gh.files()[PAGE], original[PAGE]);
  await createPageFile("src/content/blog/libre.md", "ok", "test");
  assert.equal(gh.files()["src/content/blog/libre.md"], "ok");
});

/** Une page complète, une liste ouverte, et la route DELETE. */
const pageText = (change = {}) => {
  const { body = "Corps.", ...meta } = { title: "Titre", draft: false, snippet: "S", publishDate: "2022-11-07 15:39", category: "C", author: "Christophe Desmur", tags: ["a"], showRelated: true, ...change };
  return `---\n${yaml.dump({ ...meta, image: { src: change.src ?? "/a.webp", alt: "A" } })}---\n\n${body}\n`;
};
const BLOG = "src/content/blog";
const rowsOf = ({ pages }) => pages.map(({ file, version }) => ({ file, version, title: path.basename(file), slug: path.basename(file, ".md") }));
const removePage = async ({ file, version }) => {
  try {
    return Response.json({ success: true, ...(await deletePageFile(file, version, "test")) });
  } catch (err) {
    const { status, body } = describeSaveError(err);
    return Response.json(body, { status });
  }
};

test("pages : un changement d’un seul champ, quel qu’il soit, empêche la suppression groupée", async () => {
  const changes = { author: "Autre", publishDate: "2023-01-01 10:00", title: "U", draft: true, snippet: "T", category: "D", tags: ["b"], showRelated: false, src: "/b.webp", body: "Autre corps." };
  for (const [field, value] of Object.entries(changes)) {
    gh = fakeGitHub({ [PAGE]: pageText() });
    globalThis.fetch = gh.fetch;
    const rows = rowsOf(await loadLivePages(BLOG, {}));
    const newer = pageText({ [field]: value });
    assert.notEqual(newer, pageText(), field);
    gh.push({ [PAGE]: newer });
    const { deleted, kept } = await deletePages(rows, removePage);
    assert.deepEqual(deleted, [], field);
    assert.match(kept[0], /« page-test\.md » \(page-test\), non supprimée : Ce contenu a été modifié/, field);
    assert.equal(gh.files()[PAGE], newer, field);
  }
});

test("pages : la liste vient de GitHub, pas du dernier déploiement", async () => {
  const [a, b, c] = ["a", "b", "c"].map((n) => `${BLOG}/${n}.md`);
  const deployed = { [a]: pageText(), [b]: pageText(), [c]: pageText() };
  gh = fakeGitHub({ [a]: pageText(), [b]: pageText({ author: "Modifiée, pas encore déployée" }), [`${BLOG}/neuve.md`]: pageText(), [`${BLOG}/outil.py`]: "x" });
  let reads = 0;
  globalThis.fetch = (url, init) => { reads++; return gh.fetch(url, init); };
  const { pages, errors } = await loadLivePages(BLOG, deployed);
  assert.deepEqual(errors, []);
  assert.deepEqual(Object.fromEntries(pages.map((p) => [p.file, p.version])), Object.fromEntries([a, b, `${BLOG}/neuve.md`].map((f) => [f, computeVersion(gh.files()[f])])));
  assert.equal(reads, 3, "la liste, puis seulement les pages différentes du déploiement");
  assert.equal(gitBlobSha("été\n"), blobSha("été\n"));

  // GitHub injoignable : liste du déploiement, avec un avertissement ; la page modifiée reste protégée.
  globalThis.fetch = async () => Response.json({ message: "panne" }, { status: 500 });
  process.env.VERCEL = "1";
  try {
    const offline = await loadLivePages(BLOG, deployed);
    assert.match(offline.errors[0], /date du dernier déploiement/);
    globalThis.fetch = gh.fetch;
    const { deleted, kept } = await deletePages(rowsOf(offline), removePage);
    assert.deepEqual(deleted.map((p) => p.file), [a]);
    assert.equal(kept.length, 2);
    assert.match(kept[1], /« c\.md ».*a été supprimé depuis/);
  } finally {
    delete process.env.VERCEL;
  }
});

test("pages : suppression groupée mêlant pages intactes, modifiées, supprimées et pannes", async () => {
  const files = Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((n) => [`${BLOG}/${n}.md`, pageText({ title: n })]));
  gh = fakeGitHub({ ...files });
  globalThis.fetch = gh.fetch;
  const rows = rowsOf(await loadLivePages(BLOG, {}));
  const newer = pageText({ title: "b", author: "Autre" });
  gh.push({ [`${BLOG}/b.md`]: newer });
  await deletePageFile(`${BLOG}/c.md`, computeVersion(files[`${BLOG}/c.md`]), "test");
  const during = pageText({ title: "d", publishDate: "2024-01-01" });
  const { deleted, kept, unsure } = await deletePages(rows, async (row) => {
    if (row.slug === "e") throw new TypeError("Failed to fetch");
    // d : modifiée pendant la publication de sa propre suppression.
    gh.hook = (method) => { if (row.slug === "d" && method === "PATCH" && gh.files()[row.file] === files[row.file]) gh.push({ [row.file]: during }); };
    return removePage(row);
  });
  assert.deepEqual(deleted.map((p) => p.slug), ["a", "f"]);
  assert.match(kept[0], /« b\.md ».*modifié depuis/);
  assert.match(kept[1], /« c\.md ».*supprimé depuis/);
  assert.match(kept[2], /« d\.md ».*modifié depuis/);
  assert.equal(kept.length, 3);
  assert.match(unsure[0], /« e\.md ».*on ne sait pas si elle a été supprimée/);
  assert.deepEqual(gh.files(), { [`${BLOG}/b.md`]: newer, [`${BLOG}/d.md`]: during, [`${BLOG}/e.md`]: files[`${BLOG}/e.md`] });

  for (const [method, status] of [["PATCH", 403], ["POST", 500], ["PATCH", 500]]) {
    gh = fakeGitHub({ ...files });
    globalThis.fetch = gh.fetch;
    gh.hook = (m) => (m === method ? Response.json({ message: "panne" }, { status }) : undefined);
    const failed = await deletePages(rows, removePage);
    assert.deepEqual(failed.deleted, []);
    assert.equal(failed[method === "PATCH" && status === 500 ? "unsure" : "kept"].length, 6);
    assert.deepEqual(gh.files(), files);
  }
});

test("images : un envoi n’en remplace jamais une autre et supporte un changement simultané", async () => {
  await assert.rejects(saveBinaryFile(PAGE, Buffer.from("x"), "test"), /existe déjà/);
  gh.hook = (method) => { if (method === "PATCH" && gh.head === "c0") gh.push({ [FAQ]: "autre: 1\n" }); };
  await saveBinaryFile("public/assets/a.webp", Buffer.from("x"), "test");
  assert.equal(gh.files()["public/assets/a.webp"], "blob image");
  assert.equal(gh.files()[FAQ], "autre: 1\n");
});

test("en local, ni suppression ni création n’écrasent un fichier plus récent", async () => {
  delete process.env.GITHUB_TOKEN;
  fs.writeFileSync("f.md", "plus récent");
  await assert.rejects(deleteTextFile("f.md", "test", computeVersion("ancien")), isConflict);
  await assert.rejects(saveTextFile("f.md", "neuf", "test", null), /existe déjà/);
  await assert.rejects(saveBinaryFile("f.md", Buffer.from("x"), "test"), /existe déjà/);
  assert.equal(fs.readFileSync("f.md", "utf8"), "plus récent");
});

// --- Éditeur de pages : vrai script, vraie connexion, vraies routes, faux GitHub.

const HIDDEN = (value) => `---\n# commentaire gardé\ntitle: "Titre"\nreglage_cache: "${value}"\ndraft: false\nsnippet: "S"\nimage: { src: "/a.webp", alt: "A" }\npublishDate: "2022-11-07 15:39"\ncategory: "C"\nauthor: "Christophe Desmur"\ntags: ['a', 'b']\n---\n\nCorps.\n`;
const editPage = async (content = HIDDEN("actuel")) => {
  gh = fakeGitHub({ ...original, [PAGE]: content });
  globalThis.fetch = gh.fetch;
  const routes = await openRoutes();
  const editor = await openEditor(routes, "page-test");
  editor.field("body").value = "\nTexte saisi.\n";
  editor.field("title").value = "Titre saisi";
  return { routes, editor, typed: editor.currentState() };
};
const assertRefused = ({ editor, typed }, live, reason) => {
  assert.equal(gh.files()[PAGE], live, "le contenu en ligne est intact");
  assert.equal(gh.publications, 0);
  assert.match(editor.message(), reason);
  assert.doesNotMatch(editor.message(), /succès/);
  assert.deepEqual(editor.currentState(), typed, "la saisie reste dans l’éditeur");
  assert.ok(editor.canSave(), "la saisie reste signalée comme non enregistrée");
};
const CHANGED = /a été modifié depuis que vous avez ouvert cette page\. Rien n’a été enregistré.*Copiez votre saisie.*rechargez la page/;

test("éditeur de pages : une page inchangée s’enregistre, deux fois de suite, réglages cachés compris", async () => {
  const { editor } = await editPage();
  await editor.handleSave();
  assert.match(editor.message(), /succès/);
  assert.equal(gh.files()[PAGE], HIDDEN("actuel").replace('title: "Titre"', 'title: "Titre saisi"').replace("tags: ['a', 'b']\n", "tags: [ 'a', 'b' ]\nshowRelated: false\n").replace("Corps.", "Texte saisi."));
  editor.field("body").value = "Second.\n\n\n\nFin.\n";
  await editor.handleSave();
  editor.field("body").value = "Troisième.\n";
  await editor.handleSave();
  assert.equal(gh.publications, 3, editor.message());
  assert.match(gh.files()[PAGE], /reglage_cache: "actuel"[\s\S]*Troisième\./);
});

test("éditeur de pages : une copie périmée ne peut pas republier d’anciens réglages cachés", async () => {
  const session = await editPage();
  // GitHub ressert une copie d’avant l’ouverture pour la branche ; le commit, lui, est à jour.
  gh.hook = (method, route, ref) => (route === `/contents/${PAGE}` && ref === "main" ? Response.json({ content: Buffer.from(HIDDEN("ancien")).toString("base64") }) : undefined);
  await session.editor.handleSave();
  assertRefused(session, HIDDEN("actuel"), CHANGED);
  // La copie redevenue à jour, la même saisie passe sans rien perdre.
  gh.hook = () => {};
  await session.editor.handleSave();
  assert.match(gh.files()[PAGE], /reglage_cache: "actuel"[\s\S]*Texte saisi\./);
});

test("éditeur de pages : un changement fait après l’ouverture est refusé, même invisible dans l’éditeur", async () => {
  const newer = { "texte": HIDDEN("actuel").replace("Corps.", "Autre."), "réglage caché": HIDDEN("nouveau"), "commentaire": HIDDEN("actuel").replace("gardé", "changé"), "réglage ajouté": HIDDEN("actuel").replace("draft:", "neuf: 1\ndraft:") };
  for (const [what, content] of Object.entries(newer)) {
    assert.notEqual(content, HIDDEN("actuel"), what);
    const session = await editPage();
    gh.push({ [PAGE]: content });
    for (let i = 0; i < 2; i++) await session.editor.handleSave();
    assertRefused(session, content, CHANGED);
    // Rechargée, la page s’enregistre sans perdre le changement de l’autre.
    await session.editor.loadPage(true);
    session.editor.field("title").value = "Titre saisi";
    await session.editor.handleSave();
    assert.equal(gh.publications, 1, session.editor.message());
    if (what === "réglage caché") assert.match(gh.files()[PAGE], /reglage_cache: "nouveau"/);
  }
  const session = await editPage();
  gh.hook = (method) => { if (method === "PATCH" && gh.head === "c0") gh.push({ [PAGE]: HIDDEN("nouveau") }); };
  await session.editor.handleSave();
  assertRefused(session, HIDDEN("nouveau"), CHANGED);
});

test("éditeur de pages : une panne de GitHub n’est jamais annoncée comme un succès", async (t) => {
  process.env.VERCEL = "1"; // comme en ligne : aucun repli sur le disque
  t.after(() => { delete process.env.VERCEL; });
  for (const [method, route] of [["GET", "/contents/"], ["GET", "/git/ref/"], ["POST", "/git/trees"], ["POST", "/git/commits"], ["PATCH", "/git/refs/"]]) {
    for (const status of [403, 500]) {
      const session = await editPage();
      gh.hook = (m, r) => (m === method && r.startsWith(route) ? Response.json({ message: "panne" }, { status }) : undefined);
      await session.editor.handleSave();
      assertRefused(session, HIDDEN("actuel"), method === "PATCH" && status === 500 ? /n’a pas confirmé/ : /Rien n’a été publié/);
    }
  }
});

test("routes des pages : accès, version obligatoire, création et suppression", async () => {
  const { routes } = await editPage();
  const page = await (await routes.send("GET", "pages/file?collection=blog&slug=page-test")).json();
  const body = { collection: "blog", slug: "page-test", frontmatter: page.frontmatter, body: page.body, expectedVersion: page.version };
  const create = { collection: "blog", title: "Neuve", imageSrc: "/a.webp" };
  for (const [method, target, payload] of [["POST", "pages/file", body], ["DELETE", "pages/file", body], ["POST", "pages/create", create]]) {
    assert.equal((await routes.anonymous(method, target, payload)).status, 401);
    assert.equal((await routes.anonymous(method, target, payload, { cookie: routes.cookie })).status, 403);
  }
  for (const method of ["POST", "DELETE"]) {
    assert.equal((await routes.send(method, "pages/file", { ...body, expectedVersion: undefined })).status, 400);
    const res = await routes.send(method, "pages/file", { ...body, expectedVersion: computeVersion("autre") });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).conflict, true);
  }
  assert.equal((await routes.send("POST", "pages/create", { ...create, slug: "page-test" })).status, 409);
  assert.equal(gh.publications, 0);
  assert.equal(gh.files()[PAGE], HIDDEN("actuel"));

  // Créée, ouverte, modifiée puis supprimée, avant tout déploiement.
  assert.equal((await routes.send("POST", "pages/create", create)).status, 200);
  const file = "src/content/blog/neuve.md";
  const editor = await openEditor(routes, "neuve");
  editor.field("body").value = "Contenu.\n";
  await editor.handleSave();
  assert.match(gh.files()[file], /title: Neuve[\s\S]*Contenu\./);
  assert.equal((await routes.send("DELETE", "pages/file", { collection: "blog", slug: "neuve", expectedVersion: computeVersion(gh.files()[file]) })).status, 200);
  assert.equal(gh.files()[file], undefined);
});

// --- Messages : dire ce qui a été enregistré, ce qui ne l’a pas été, et ce que l’on ignore.

const TECHNICAL = /Unexpected token|not valid JSON|Failed to fetch|fetch failed|object Object|undefined|GitHub API|\/repos\/|\/contents\/|Bad credentials/;
const page504 = () => new Response("<!DOCTYPE html><html>504</html>", { status: 504, headers: { "Content-Type": "text/html" } });
const LOST = {
  "réseau coupé": () => { throw new TypeError("Failed to fetch"); },
  "page HTML": page504,
  "page HTML en 200": () => new Response("<html></html>"),
  "erreur JSON de l’hébergeur": () => Response.json({ error: { code: "504", message: "FUNCTION_INVOCATION_TIMEOUT" } }, { status: 504 }),
};

for (const s of SCREENS) {
  for (const [what, fail] of Object.entries({ ...LOST, "erreur du serveur": () => Response.json({ error: "GitHub est en panne." }, { status: 500 }) })) {
    test(`écran ${s.name} : enregistré ou supprimé, mais liste non relue (${what}) : le succès reste affiché`, async () => {
      for (const action of ["submit", "remove"]) {
        gh = fakeGitHub({ ...original });
        globalThis.fetch = gh.fetch;
        let broken = false;
        const screen = await openScreen(s.name, (method, name, body) => (method === "GET" && broken ? (async () => fail())() : serve(method, name, body)));
        const rows = clone(s.rows(yaml.load(gh.files()[s.file])));
        s.open(screen, rows[s.edited]);
        screen.field(s.field).value = "saisie en cours";
        broken = true;
        await (action === "submit" ? screen.submit() : s.remove(screen, rows[s.removed]));
        const where = `${action} : ${screen.status()}`;
        assert.equal(gh.publications, 1, where);
        assert.match(screen.status(), /(enregistré|supprimé)e? et site republié.*ne (le|la) refaites pas.*liste n’a pas pu être/, where);
        assert.doesNotMatch(screen.status(), TECHNICAL, where);
        // Le bouton relit seulement la liste : rien n’est renvoyé, et la saisie en cours reste.
        await screen.reloadButton().listeners.click();
        assert.match(screen.status(), /ne (le|la) refaites pas/, "toujours en panne");
        broken = false;
        await screen.reloadButton().listeners.click();
        assert.match(screen.status(), /^[^.]*et site republié\.$/);
        assert.equal(gh.publications, 1);
        if (action === "submit") continue;
        assert.equal(screen.field(s.field).value, "saisie en cours");
        await screen.submit();
        assert.equal(gh.publications, 2, screen.status());
      }
    });
  }

  test(`écran ${s.name} : une réponse illisible n’est annoncée ni comme un succès, ni comme un échec`, async () => {
    for (const [what, fail] of Object.entries(LOST)) {
      for (const published of [true, false]) {
        gh = fakeGitHub({ ...original });
        globalThis.fetch = gh.fetch;
        const screen = await openScreen(s.name, async (method, name, body) => {
          if (method === "GET") return serve(method, name, body);
          if (published) await serve(method, name, body);
          return fail();
        });
        const rows = clone(s.rows(yaml.load(gh.files()[s.file])));
        s.open(screen, rows[s.edited]);
        screen.field(s.field).value = "saisie en cours";
        for (const action of [() => screen.submit(), () => s.remove(screen, rows[s.removed])]) {
          await action();
          assert.match(screen.status(), /On ne sait pas si l’opération a abouti.*rechargez la page/, what);
          assert.doesNotMatch(screen.status(), TECHNICAL, what);
          assert.doesNotMatch(screen.status(), /Rien n’a été|republié/, what);
          assert.ok(screen.isOpen(), "le formulaire reste ouvert");
          assert.equal(screen.field(s.field).value, "saisie en cours");
        }
        assert.equal(gh.publications, published ? 1 : 0, "renvoyer la même saisie ne publie pas deux fois");
      }
    }
  });

  test(`écran ${s.name} : une demande refusée avant d’arriver est annoncée comme non enregistrée`, async () => {
    const screen = await openScreen(s.name, (method, name, body) => (method === "GET" ? serve(method, name, body) : new Response("<html>", { status: 403 })));
    s.open(screen, clone(s.rows(yaml.load(gh.files()[s.file])))[s.edited]);
    await screen.submit();
    assert.match(screen.status(), /Rien n’a été enregistré/);
    assert.ok(screen.isOpen());
  });

  test(`écran ${s.name} : une première lecture impossible propose de recharger`, async () => {
    let broken = true;
    const screen = await openScreen(s.name, (method, name, body) => (broken ? page504() : serve(method, name, body))).catch((err) => assert.fail(`erreur non traitée : ${err.message}`));
    assert.match(screen.status(), /liste n’a pas pu être chargée/);
    assert.doesNotMatch(screen.status(), TECHNICAL);
    broken = false;
    await screen.reloadButton().listeners.click();
    assert.equal(screen.status(), "");
  });
}

test("écran faq : un déplacement enregistré n’est pas annoncé en échec si la liste n’est pas relue", async () => {
  let broken = false;
  const screen = await openScreen("faq", (method, name, body) => (method === "GET" && broken ? page504() : serve(method, name, body)));
  const list = Object.values(Object.groupBy(Object.entries(data[FAQ]), ([, f]) => f.category)).find((l) => l.length >= 2).toSorted((a, b) => a[1].order - b[1].order);
  broken = true;
  await screen.moveItem(list[1][0], -1);
  assert.equal(gh.publications, 1);
  assert.match(screen.status(), /^Ordre enregistré.*ne le refaites pas/);
});

test("jeton GitHub sans accès : le message parle de l’accès, jamais d’une suppression, et rien n’est perdu", async (t) => {
  process.env.VERCEL = "1"; // comme en ligne : aucun repli sur le disque
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args.join(" ")));
  t.after(() => { delete process.env.VERCEL; });
  const denied = {
    "expiré": () => Response.json({ message: "Bad credentials" }, { status: 401 }),
    "sans droit": () => Response.json({ message: "Resource not accessible by personal access token" }, { status: 403 }),
    "dépôt invisible": () => Response.json({ message: "Not Found" }, { status: 404 }),
  };
  for (const [what, answer] of Object.entries(denied)) {
    for (const when of ["dès la lecture", "à la publication"]) {
      const where = `${what}, ${when}`;
      const blocked = (method, route) => (when === "dès la lecture" ? true : method === "PATCH" || route === "/git/trees");
      const check = (message) => {
        assert.match(message, /accès/, where);
        assert.match(message, /GITHUB_TOKEN/, where);
        assert.match(message, /Rien n’a été publié/, where);
        assert.doesNotMatch(message, /supprimé|n’existe/, where);
        assert.doesNotMatch(message, TECHNICAL, where);
      };
      gh = fakeGitHub({ ...original });
      globalThis.fetch = gh.fetch;
      const screen = await openScreen("venues", serve);
      screen.openForm(...clone(Object.entries(data[VENUES])[0]));
      screen.field("name").value = "saisie en cours";
      gh.hook = (method, route) => (blocked(method, route) ? answer() : undefined);
      await screen.submit();
      check(screen.status());
      assert.ok(screen.isOpen(), where);
      assert.equal(screen.field("name").value, "saisie en cours");
      assert.equal(gh.publications, 0);

      const session = await editPage();
      gh.hook = (method, route) => (blocked(method, route) ? answer() : undefined);
      await session.editor.handleSave();
      if (when === "à la publication") check(session.editor.message());
      assertRefused(session, HIDDEN("actuel"), /accès/);
      assert.doesNotMatch(session.editor.message(), /supprimé/);
    }
  }
  assert.ok(logged.some((line) => /401.*\/contents\/.*Bad credentials/.test(line)), "le détail technique reste dans les journaux");
  assert.ok(logged.some((line) => /404.*\/git\/ref/.test(line)));

  // À l’inverse, un fichier vraiment absent d’un dépôt accessible est bien dit introuvable.
  gh = fakeGitHub({});
  globalThis.fetch = gh.fetch;
  await assert.rejects(loadTextFile(VENUES), (err) => err.status === 404 && !/accès/.test(err.message));
  // Une limite de débit n’est pas un problème de jeton.
  gh.hook = () => Response.json({ message: "You have exceeded a secondary rate limit" }, { status: 403 });
  await assert.rejects(loadTextFile(VENUES), (err) => /quelques minutes/.test(err.message) && !/GITHUB_TOKEN/.test(err.message));
});

test("GitHub qui répond autre chose que du JSON n’est jamais cité tel quel", async (t) => {
  t.mock.method(console, "error", () => {});
  process.env.VERCEL = "1";
  t.after(() => { delete process.env.VERCEL; });
  for (const at of ["GET", "POST", "PATCH"]) {
    for (const status of [200, 502]) {
      gh = fakeGitHub({ ...original });
      globalThis.fetch = gh.fetch;
      const expectedVersion = await open(VENUES);
      gh.hook = (method) => (method === at ? new Response("<html>", { status }) : undefined);
      const { status: answer, body } = await submit(VENUES, { ...EDITS[VENUES][0], expectedVersion }).then(() => assert.fail(), describeSaveError);
      assert.equal(answer, 502);
      assert.doesNotMatch(body.error, TECHNICAL);
      assert.match(body.error, at === "PATCH" ? /n’a pas confirmé/ : /Rien n’a été publié/);
      assert.equal(body.uncertain, at === "PATCH" ? true : undefined);
    }
  }
});

// --- Suppression groupée : vrai script de la liste, vraies routes, faux GitHub.

const openBulk = async (intercept) => {
  const files = Object.fromEntries(["a", "b", "c", "d"].map((n) => [`${BLOG}/${n}.md`, pageText({ title: n.toUpperCase() })]));
  gh = fakeGitHub({ ...files });
  globalThis.fetch = gh.fetch;
  const rows = Object.entries(files).map(([file, text]) => ({ collection: "blog", slug: path.basename(file, ".md"), file, title: path.basename(file, ".md").toUpperCase(), url: "/x", category: "C", publishDate: "", version: computeVersion(text) }));
  const panel = await openPagesList(await openRoutes(), rows, intercept);
  return { panel, left: () => Object.keys(gh.files()).map((f) => path.basename(f, ".md")).join("") };
};

test("suppression groupée : annuler avant de confirmer ne supprime rien", async () => {
  const { panel, left } = await openBulk();
  panel.cancel();
  assert.equal(panel.isOpen(), false);
  assert.deepEqual([panel.sent, left()], [[], "abcd"]);
});

test("suppression groupée : annuler pendant une suppression n’en lance plus aucune, et dit ce qui est fait", async () => {
  for (const how of ["cancel", "cancel deux fois"]) {
    let panel;
    const session = await openBulk(async (next, body) => {
      if (body?.slug === "b") {
        panel.cancel(); // la demande pour « b » est déjà partie
        if (how !== "cancel") panel.cancel();
        assert.ok(panel.isOpen(), "la fenêtre reste ouverte tant qu’une suppression est en cours");
        assert.match(panel.progress(), /Arrêt demandé.*déjà envoyée/);
      }
      return next();
    });
    panel = session.panel;
    await panel.confirm();
    assert.deepEqual(panel.sent, ["a", "b"], "c et d ne sont jamais envoyées");
    assert.equal(session.left(), "cd");
    assert.equal(panel.isOpen(), false);
    assert.match(panel.report(), /arrêtée.*2 page\(s\) supprimée\(s\).*2 page\(s\) non traitée\(s\)/);
    assert.match(panel.report(), /« A » \(a\) : supprimée.*« B » \(b\) : supprimée.*« C » \(c\) : conservée.*« D » \(d\) : conservée/s);
    assert.match(panel.report(), /ne sont pas annulées/);
    assert.deepEqual([...panel.selected], ["blog:c", "blog:d"]);
  }
});

test("suppression groupée : annuler entre deux suppressions, ou pendant la dernière", async () => {
  let panel;
  let session = await openBulk(async (next, body) => {
    const res = await next();
    if (body?.slug === "a") panel.cancel(); // « a » est faite, « b » pas encore partie
    return res;
  });
  panel = session.panel;
  await panel.confirm();
  assert.deepEqual([panel.sent, session.left()], [["a"], "bcd"]);

  session = await openBulk((next, body) => { if (body?.slug === "d") panel.cancel(); return next(); });
  panel = session.panel;
  await panel.confirm();
  assert.equal(session.left(), "");
  assert.match(panel.report(), /4 page\(s\) supprimée\(s\)/);
  assert.doesNotMatch(panel.report(), /non traitée|conservée/);
});

test("suppression groupée : annuler pendant une demande dont la réponse se perd reste honnête", async () => {
  let panel;
  const session = await openBulk(async (next, body) => {
    if (body?.slug !== "b") return next();
    panel.cancel();
    await next(); // supprimée, mais la réponse n’arrive pas
    return page504();
  });
  panel = session.panel;
  await panel.confirm();
  assert.equal(session.left(), "cd");
  assert.match(panel.report(), /1 page\(s\) supprimée\(s\).*1 page\(s\) à vérifier.*2 page\(s\) non traitée\(s\)/);
  assert.match(panel.report(), /« B » \(b\) : on ne sait pas si elle a été supprimée/);
  assert.doesNotMatch(panel.report(), TECHNICAL);
});

test("suppression groupée : ni double envoi, ni fermeture par erreur pendant la suppression", async () => {
  let panel;
  const session = await openBulk((next, body) => {
    if (body?.slug === "a") {
      panel.type("SUPPRIMER"); // réactivait le bouton
      panel.confirm();
      panel.clickOutside();
      assert.ok(panel.isOpen());
      assert.equal(panel.get("bulk-delete-confirm").disabled, true);
    }
    return next();
  });
  panel = session.panel;
  await panel.confirm();
  assert.deepEqual(panel.sent, ["a", "b", "c", "d"]);
  assert.equal(session.left(), "");
  assert.equal(panel.report(), "", "tout est supprimé : rien à signaler");
});

test("suppression groupée : une suppression que GitHub n’a pas confirmée n’est pas dite « non supprimée »", async (t) => {
  t.mock.method(console, "error", () => {});
  const { panel } = await openBulk();
  gh.hook = (method) => (method === "PATCH" && gh.publications === 1 ? Response.json({ message: "panne" }, { status: 500 }) : undefined);
  await panel.confirm();
  assert.match(panel.report(), /1 page\(s\) supprimée\(s\).*3 page\(s\) à vérifier/);
  assert.doesNotMatch(panel.report(), /non supprimée/);
});

// --- Saisie pendant un enregistrement : seule la version envoyée est enregistrée.

const SETTINGS = [
  { name: "contact", file: CONTACT, field: "mobile", values: ["01 01 01 01 01", "02 02 02 02 02"], saved: () => yaml.load(gh.files()[CONTACT]).mobile },
  { name: "prices", file: PRICES, field: "interventions.ht_heure_standard", values: ["71", "72"], saved: () => String(yaml.load(gh.files()[PRICES]).interventions.ht_heure_standard) },
  { name: "hero", file: HERO, field: "title", values: ["Un", "Deux"], saved: () => yaml.load(gh.files()[HERO]).title },
];
/** Les trois routes de réglages, sans leur authentification. `during` s’exécute quand la demande est partie. */
const serveSettings = (s, during = () => {}) => async (method, name, body) => {
  if (name === "auth") return Response.json({ csrfToken: "factice" });
  if (method === "GET") return settingsReply(s, await loadTextFile(s.file));
  const early = await during(body);
  if (early) return early;
  try {
    return Response.json({ success: true, ...(await submit(s.file, body)) });
  } catch (err) {
    const { status, body: answer } = describeSaveError(err);
    return Response.json(answer, { status });
  }
};
const settingsReply = (s, text) => {
  const content = yaml.load(text);
  const version = computeVersion(text);
  if (s.name === "hero") return Response.json({ hero: content, version });
  if (s.name === "contact") return Response.json({ fields: Object.keys(content).filter((k) => typeof content[k] !== "object").map((key) => ({ key, label: key })), values: content, version });
  return Response.json({ fields: [{ path: ["interventions", "ht_heure_standard"], label: "Standard", group: "Cours collectifs" }], values: { "interventions.ht_heure_standard": content.interventions.ht_heure_standard }, version });
};

for (const s of SETTINGS) {
  const [first, second] = s.values;

  test(`écran ${s.name} : ce qui est saisi pendant l’enregistrement reste « non enregistré », puis s’enregistre`, async () => {
    let screen;
    let sends = 0;
    screen = await openSettings(s.name, serveSettings(s, async () => {
      if (++sends > 1) return;
      assert.equal(screen.canSave(), false);
      screen.type(s.field, second);
      assert.equal(screen.canSave(), false, "pas de second envoi tant que le premier est en cours");
      assert.equal(screen.canCancel(), false, "« Annuler » ne laisse pas croire que l’envoi s’arrête");
      assert.match(screen.saveStatus(), /Enregistrement…/);
      assert.ok(screen.warnsBeforeLeaving());
      await screen.submit(); // touche Entrée
    }));
    const before = screen.values()[s.field];
    assert.equal(screen.warnsBeforeLeaving(), false);
    screen.type(s.field, first);
    assert.match(screen.saveStatus(), /non enregistrées/);
    await screen.submit();
    assert.equal(sends, 1);
    assert.equal(s.saved(), first, "seule la version envoyée est enregistrée");
    assert.equal(screen.values()[s.field], second, "la saisie reste");
    assert.match(screen.saveStatus(), /Enregistré.*pas encore enregistrées/);
    assert.ok(screen.canSave());
    assert.ok(screen.warnsBeforeLeaving());

    await screen.submit();
    assert.equal(s.saved(), second, screen.message());
    assert.match(screen.saveStatus(), /^Enregistré ✓$/);
    assert.equal(screen.canSave(), false);
    assert.equal(screen.warnsBeforeLeaving(), false);

    // Juste après : une nouvelle saisie est signalée, et « Annuler » revient à la dernière version enregistrée.
    screen.type(s.field, first);
    assert.match(screen.saveStatus(), /non enregistrées/);
    screen.cancel();
    assert.equal(screen.values()[s.field], second);
    assert.notEqual(before, second);
  });

  test(`écran ${s.name} : revenir à l’ancienne valeur pendant l’enregistrement n’est pas « à jour »`, async () => {
    let screen;
    let old;
    screen = await openSettings(s.name, serveSettings(s, () => {
      screen.type(s.field, old);
      assert.match(screen.saveStatus(), /Enregistrement…/);
      assert.ok(screen.warnsBeforeLeaving());
    }));
    old = screen.values()[s.field];
    screen.type(s.field, first);
    await screen.submit();
    assert.equal(s.saved(), first);
    assert.match(screen.saveStatus(), /Enregistré.*pas encore enregistrées/);
    assert.ok(screen.canSave());
  });

  test(`écran ${s.name} : un échec ou une réponse illisible garde la saisie, et le changement d’un autre est refusé`, async () => {
    for (const [what, answer] of Object.entries({ ...LOST, "refus": () => Response.json({ error: "Rien n’a été publié. Refus." }, { status: 502 }) })) {
      let screen;
      screen = await openSettings(s.name, serveSettings(s, async () => { screen.type(s.field, second); return answer(); }));
      screen.type(s.field, first);
      await screen.submit();
      assert.equal(screen.values()[s.field], second, what);
      assert.match(screen.message(), what === "refus" ? /Rien n’a été publié/ : /On ne sait pas si/, what);
      assert.doesNotMatch(screen.message(), TECHNICAL, what);
      assert.doesNotMatch(screen.saveStatus(), /Enregistré ✓|…/, what);
      assert.ok(screen.canSave(), what);
    }
    const screen = await openSettings(s.name, serveSettings(s));
    screen.type(s.field, first);
    const newer = `${gh.files()[s.file]}\n# autre administrateur\n`;
    gh.push({ [s.file]: newer });
    for (let i = 0; i < 2; i++) await screen.submit();
    assert.equal(gh.files()[s.file], newer);
    assert.match(screen.message(), /Rien n’a été enregistré/);
    assert.equal(screen.values()[s.field], first);
  });

  test(`écran ${s.name} : une première lecture impossible est dite clairement`, async () => {
    const screen = await openSettings(s.name, () => page504()).catch((err) => assert.fail(`erreur non traitée : ${err.message}`));
    assert.equal(screen.canSave() && screen.warnsBeforeLeaving(), false);
  });
}

test("écran prices : refuser la confirmation d’un gros écart rend la main sans rien publier, l’accepter enregistre", async () => {
  const s = SETTINGS[1];
  const change = { previousTtc: 90, nextTtc: 45, previousNet: 45, nextNet: 23 };
  let screen;
  screen = await openSettings("prices", serveSettings(s, (body) => {
    if (body.confirmedPriceChange) return;
    setTimeout(() => screen.dialog().close(answer));
    return Response.json({ error: "à confirmer", priceChange: change }, { status: 409 });
  }));
  let answer = "";
  screen.type(s.field, "71");
  await screen.submit();
  assert.equal(gh.publications, 0);
  assert.ok(screen.canSave());
  assert.match(screen.saveStatus(), /^Modifications non enregistrées$/);
  answer = "confirm";
  await screen.submit();
  assert.equal(gh.publications, 1, screen.message());
  assert.equal(screen.saveStatus(), "Enregistré ✓");
});

test("éditeur de pages : saisie pendant l’enregistrement gardée comme non enregistrée ; annuler revient à la version enregistrée", async () => {
  const { editor } = await editPage();
  const get = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (init?.method === "POST" && url === "/api/admin/pages/file") editor.field("body").value = "Tapé pendant.\n";
    return get(url, init);
  };
  await editor.handleSave();
  globalThis.fetch = get;
  assert.match(gh.files()[PAGE], /Texte saisi\./);
  assert.equal(editor.field("body").value, "Tapé pendant.\n");
  assert.ok(editor.canSave(), "la suite reste à enregistrer");
  editor.reset();
  assert.match(editor.field("body").value, /Texte saisi\./, "annuler revient à ce qui vient d’être enregistré");
  assert.equal(editor.canSave(), false);
  editor.field("body").value = "Suite.\n";
  await editor.handleSave();
  assert.match(gh.files()[PAGE], /reglage_cache: "actuel"[\s\S]*Suite\./);
});

test("éditeur de pages : une réponse illisible n’est annoncée ni comme un succès, ni comme un échec", async () => {
  for (const [what, fail] of Object.entries(LOST)) {
    const { editor, typed } = await editPage();
    const get = globalThis.fetch;
    globalThis.fetch = async (url, init) => (init?.method === "POST" && url === "/api/admin/pages/file" ? (await get(url, init), fail()) : get(url, init));
    for (let i = 0; i < 2; i++) await editor.handleSave();
    assert.equal(gh.publications, 1, "renvoyer la même saisie ne publie pas deux fois");
    globalThis.fetch = get;
    assert.match(editor.message(), /On ne sait pas si l’opération a abouti/, what);
    assert.doesNotMatch(editor.message(), TECHNICAL, what);
    assert.deepEqual(editor.currentState(), typed);
    assert.ok(editor.canSave());
  }
});

// --- Code des routes et des écrans : lu, faute de pouvoir les exécuter sans session.

const read = (file) => fs.readFileSync(path.join(SRC, file), "utf8");
const listFiles = (dir) => fs.readdirSync(path.join(SRC, dir), { recursive: true }).map((f) => path.join(dir, f));
const ROUTES = ["contact", "events", "faq", "hero", "institutions", "interventions", "prices", "products", "testimonials", "venues"];

test("aucune route ni aucun module n’écrit en dehors du mécanisme commun", () => {
  const writing = listFiles("pages").filter((f) => f.endsWith(".ts") && /export const (POST|PUT|PATCH|DELETE|ALL)\b/.test(read(f)));
  const expected = [
    ...ROUTES.map((r) => `pages/api/admin/${r}.ts`),
    "pages/api/admin/auth.ts", // session seulement, aucun fichier
    "pages/api/admin/upload-image.ts", // toujours un nouveau fichier
    "pages/api/admin/pages/create.ts", // toujours un nouveau fichier
    "pages/api/admin/pages/file.ts",
  ];
  assert.deepEqual(writing.sort(), expected.sort(), "nouvelle route d’écriture : la protéger, puis l’ajouter ici");
  const direct = listFiles(".").filter((f) => /\.(ts|astro)$/.test(f) && /api\.github\.com|writeFile|unlink|execFile|child_process/.test(read(f)));
  assert.deepEqual(direct, ["lib/admin/store.ts"]);
  assert.equal(read("lib/admin/store.ts").match(/method: "PATCH"/g).length, 1, "un seul endroit publie");
});

for (const route of ROUTES) {
  test(`route ${route} : version donnée, comparée, puis exigée à la publication`, () => {
    const code = read(`pages/api/admin/${route}.ts`);
    const at = (text) => { const i = code.indexOf(text); assert.ok(i >= 0, `${route} : ${text}`); return i; };
    assert.match(code, /version: computeVersion\(\w+\)/);
    assert.equal(code.match(/saveTextFile\(/g).length, 1);
    assert.match(code, /await saveTextFile\(\s*[A-Z_]+, yaml, [^\n]*body\.expectedVersion[,)]/);
    const post = at("export const POST");
    const order = ["authenticateRequest(request)", "verifyCsrfToken(csrfHeader", "assertSameVersion(", "= apply", "await saveTextFile(", "success: true", "describeSaveError(err)"].map((text) => code.indexOf(text, post));
    if (route === "products") assert.match(code, /body\.action === "delete" \? \{\} : \{ \[PRICES_PATH\]: computeVersion\(pricesYaml\) \}/);
    assert.ok(order.every((i) => i > 0) && order.every((i, n) => n === 0 || i > order[n - 1]), `${route} : ordre ${order}`);
  });

  test(`écran ${route} : chaque envoi porte la version ouverte, et un refus garde la saisie`, () => {
    const code = read(`pages/admin/${route}.astro`);
    const sends = [...code.matchAll(new RegExp(`sendChange\\("/api/admin/${route}", \\{[\\s\\S]*?\\n      \\}\\)|sendChange\\("/api/admin/${route}", \\{[\\s\\S]*?\\n    \\}\\)`, "g"))].map((m) => m[0]);
    assert.ok(sends.length > 0);
    for (const send of sends) assert.match(send, /expectedVersion: (version|formVersion|sent)\b/);
    assert.match(code, /version = \w+\.version \|\| ""/);
    if (/function openForm\(/.test(code)) {
      assert.match(code, /function openForm\([^\n]*\n[^\n]*return;\n    formVersion = version;/);
      const changes = [...code.matchAll(/formVersion = (?!"")([^\n]*)/g)].map((m) => m[1]).filter((to) => to !== "version;");
      assert.ok(changes.length > 0 && changes.every((to) => to === "next;" || to.startsWith("versionAfterOwnChange(formVersion, sent, data.version, ")), "jamais depuis la liste relue");
      assert.equal(code.match(/const sent = version;/g).length, code.match(/expectedVersion: sent\b/g).length);
      assert.match(code, /expectedVersion: formVersion\b/);
    } else {
      assert.match(code, /version = data\.version \|\| version;/);
    }
    assert.match(code, /scrollIntoView\(\{ block: "center" \}\)/);
    const refusals = [...code.matchAll(/catch \(err: any\) \{([\s\S]*?)\n    \}/g)].map((m) => m[1]);
    assert.ok(refusals.some((c) => /show(Status|Error)\(err\.message/.test(c)));
    for (const c of refusals) assert.doesNotMatch(c, /closeForm|load\(|refreshList|loadFields|\.reset\(|restoreSaved|location\.reload/);
  });
}

test("pages : l’éditeur et la suppression groupée portent la version vue", () => {
  const editor = read("components/admin/PagesEditorForm.astro");
  assert.equal(editor.match(/expectedVersion: loaded\.version/g).length, 2);
  const list = read("components/admin/PagesListPanel.astro");
  assert.match(list, /expectedVersion: row\.version \}/);
  assert.doesNotMatch(list, /pages\/file\?collection/, "la version n’est jamais relue juste avant de supprimer");
  const route = read("pages/api/admin/pages/file.ts");
  assert.match(route, /savePageFile\(resolved\.filePath, newContent, expectedVersion, /);
  assert.match(route, /deletePageFile\(resolved\.filePath, expectedVersion, /);
  assert.equal(route.match(/describeSaveError\(err\)/g).length, 2);
});
