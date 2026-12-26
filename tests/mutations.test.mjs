// Retire un par un chaque contrôle de version, dans une copie temporaire, et
// vérifie que tests/enregistrement.test.mjs échoue alors. Hors du build :
// npm run test:mutations
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const ROOT = new URL("..", import.meta.url).pathname;
const run = promisify(execFile);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mutations-"));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const STORE = "src/lib/admin/store.ts";
const CLIENT = "src/lib/admin/client.ts";
const BULK = "src/lib/pages/bulk-delete.ts";
const PANEL = "src/components/admin/PagesListPanel.astro";
const PAGES = "src/lib/pages/store.ts";
const mutations = [
  ["comparaison de version", STORE, "if (computeVersion(content) !== expectedVersion) throw new ContentConflictError();", ""],
  ["vérification sur le commit de base", STORE, "    assertExpected(cleanPath, await readAt(cleanPath, latestCommitSha), expected);\n", ""],
  ["fichier supprimé entre-temps", STORE, "if (current === null) {", "if (current === null) return;\n  if (current === null) {"],
  ["création sur un fichier existant", STORE, "if (current !== null) throw new FileExistsError(cleanPath);", ""],
  ["erreur de lecture prise pour une absence", STORE, "if (err.status === 404) return null;", "return null;"],
  ["fichiers liés", STORE, "current === null || computeVersion(current) !== version", "false"],
  ["publication forcée", STORE, "force: false", "force: true"],
  ["branche déplacée", STORE, /const branchMoved = [^\n]*/, "const branchMoved = false;"],
  ["nouvel essai", STORE, "if (attempt < MAX_ATTEMPTS) continue;", ""],
  ["confirmation de GitHub", STORE, "if ((await readHead().catch(() => null)) !== newCommitSha)", "if (false)"],
  ["contrôle local à l’enregistrement", STORE, "const fullPath = assertExpectedOnDisk(cleanPath, expected);", "const fullPath = path.join(process.cwd(), cleanPath);"],
  ["contrôle local à la suppression", STORE, "const fullPath = assertExpectedOnDisk(cleanPath, expectedVersion);", "const fullPath = path.join(process.cwd(), cleanPath);"],
  ["image existante", STORE, "{ sha: blobData.sha }, commitMessage, null)", "{ sha: blobData.sha }, commitMessage, undefined as any)"],
  ["suppression d’une page", STORE, "{ sha: null }, commitMessage, expectedVersion)", "{ sha: null }, commitMessage, computeVersion(await loadTextFile(cleanPath)))"],
  ["enregistrement d’une page", PAGES, "commitMessage, expectedVersion);", "commitMessage, computeVersion(await loadTextFile(relativePath)));"],
  ["éditeur de pages : copie de base comparée", "src/pages/api/admin/pages/file.ts", "    assertSameVersion(currentContent, expectedVersion);\n", ""],
  ["éditeur de pages : version à la publication", "src/pages/api/admin/pages/file.ts", "newContent, expectedVersion, commitMessage", "newContent, computeVersion(newContent), commitMessage"],
  ["création d’une page", PAGES, "commitMessage, null);", "commitMessage, computeVersion(await loadTextFile(relativePath)));"],
  ["suppression groupée : version de la liste", "src/components/admin/PagesListPanel.astro", "expectedVersion: row.version", "expectedVersion: undefined"],
  ["liste des pages : comparaison avec GitHub", PAGES, "gitBlobSha(known) === sha", "true"],
  ["liste des pages : panne de GitHub signalée", PAGES, /errors: \[`GitHub[^\n]*\] \};/, "errors: [] };"],
  ["suppression groupée : raison du refus", "src/lib/pages/bulk-delete.ts", "if (ok) result", "if (true) result"],
  ["prix d’une œuvre à l’enregistrement", "src/lib/admin/products.ts", /    resolveProductPrice\([^\n]*\n/, ""],
  ["prix d’une œuvre épinglé, route", "src/pages/api/admin/products.ts", "{ [PRICES_PATH]: computeVersion(pricesYaml) }", "{}"],
  ["prix d’une œuvre à la construction", "src/data/artworks.ts", "assertProductPrices(products, prices);", ""],
  ["référence héritée", "src/data/product-prices.ts", 'node && typeof node === "object" && Object.hasOwn(node, key)', "node"],
  ["référence sans libellé", "src/data/product-prices.ts", 'typeof value !== "string" || !value.trim()', "false"],
  ["formulaire : élément touché", "src/lib/admin/form-version.ts", "touchesForm || ", ""],
  ["formulaire : même point de départ", "src/lib/admin/form-version.ts", " || formVersion !== sentVersion", ""],
  ["formulaire : décalage des événements", "src/pages/admin/events.astro", "if (editing && sameYear && next !== formVersion)", "if (false)"],
  ["formulaire : lieu gardé", "src/pages/admin/events.astro", "if (lieuSelect && lieu) lieuSelect.value = lieu;", ""],
  ["écran faq : question ouverte déplacée", "src/pages/admin/faq.astro", "updates.some((u) => u.id === editing)", "false"],
  ["message : succès gardé si la liste n’est pas relue", CLIENT, "statusEl.textContent = done\n      ?", "statusEl.textContent = false\n      ?"],
  ["message : réponse illisible = résultat inconnu", CLIENT, "throw new ServerError(`Le serveur n’a pas répondu correctement. ${UNSURE}`, true);", "throw new ServerError(\"Rien n’a été enregistré.\");"],
  ["message : réseau coupé = résultat inconnu", CLIENT, "throw new ServerError(`Pas de réponse du serveur. ${UNSURE}`, true);", "throw new ServerError(\"Rien n’a été enregistré.\");"],
  ["message : succès seulement si le serveur le dit", CLIENT, "data?.success === true", "true"],
  ["message : dépôt inaccessible pris pour un fichier absent", STORE, "    if (err.status === 404) await githubRequest(target, `${repo}/git/ref/heads/${branch}`);\n", ""],
  ["message : publication non confirmée signalée", "src/lib/admin/save-errors.ts", ", uncertain: true }", " }"],
  ["suppression groupée : arrêt", BULK, "if (isStopped()) {", "if (false) {"],
  ["suppression groupée : résultat inconnu", BULK, "else if (data.uncertain) unsure();", ""],
  ["suppression groupée : fenêtre pendant l’arrêt", PANEL, "if (!deleting) {", "if (true) {"],
  ["suppression groupée : double envoi", PANEL, "disabled = deleting || ", "disabled = "],
  ["éditeur de pages : seule la version envoyée est enregistrée", "src/components/admin/PagesEditorForm.astro", "savedSnapshot = JSON.stringify(state);", "savedSnapshot = JSON.stringify(currentState());"],
  ...["contact", "prices", "hero"].flatMap((name) => [
    [`écran ${name} : seule la version envoyée est enregistrée`, `src/pages/admin/${name}.astro`, "savedSnapshot = submitted;", "savedSnapshot = formSnapshot();"],
    [`écran ${name} : un seul envoi à la fois`, `src/pages/admin/${name}.astro`, ' || saveStatus.dataset.state === "saving") return;', ") return;"],
  ]),
];
for (const route of ["contact", "events", "faq", "hero", "institutions", "interventions", "prices", "products", "testimonials", "venues"]) {
  const api = `src/pages/api/admin/${route}.ts`;
  const screen = `src/pages/admin/${route}.astro`;
  mutations.push(
    [`route ${route} : comparaison`, api, /    assertSameVersion\([^\n]*\n/, ""],
    [`route ${route} : version à la publication`, api, /(yaml, [^\n]*)body\.expectedVersion/, "$1computeVersion(await loadTextFile(PATH))"],
    [`route ${route} : version fournie`, api, /, version: computeVersion\(\w+\)/, ""]
  );
  const source = fs.readFileSync(path.join(ROOT, screen), "utf8");
  source.match(/,\s*expectedVersion: \w+/g).forEach((_, n) => mutations.push([`écran ${route} : envoi ${n + 1}`, screen, (s) => { let i = 0; return s.replace(/,\s*expectedVersion: \w+/g, (m) => (i++ === n ? "" : m)); }]));
  // Se fier à la liste relue plutôt qu’à la réponse, ou oublier que l’élément ouvert est touché.
  if (source.includes("versionAfterOwnChange(")) {
    mutations.push([`écran ${route} : version de la liste relue`, screen, /(      await refreshList\(load, [^\n]*\n)(    \} catch)/, "$1      formVersion = version;\n$2"]);
    mutations.push([`écran ${route} : élément ouvert supprimé`, screen, /data\.version, (editing === [\w.]+|sameYear && [^\n]*index)\)/, "data.version, false)"]);
  }
  if (source.includes("formVersion")) mutations.push([`écran ${route} : version à l’ouverture`, screen, "    formVersion = version;\n", ""]);
}

/** Une copie par exécutant, remise en état après chaque mutation. */
const free = [];
function copy() {
  const dir = fs.mkdtempSync(path.join(tmp, "c-"));
  for (const entry of ["src", "tests", "package.json"]) fs.cpSync(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  return dir;
}
const fails = (cwd) => {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // sinon l’exécution imbriquée ne rend pas son résultat
  return run(process.execPath, ["--test", "tests/enregistrement.test.mjs"], { cwd, env, maxBuffer: 1e8 }).then(() => false, () => true);
};

test("retirer un contrôle fait échouer les tests", { concurrency: Math.max(2, Math.min(6, os.availableParallelism() - 2)) }, async (t) => {
  assert.equal(await fails(copy()), false, "sans mutation, tout passe");
  await Promise.all(
    mutations.map(([name, file, from, to]) =>
      t.test(name, async () => {
        const dir = free.pop() ?? copy();
        const target = path.join(dir, file);
        const before = fs.readFileSync(target, "utf8");
        const mutated = typeof from === "function" ? from(before) : before.replace(from, to);
        assert.notEqual(mutated, before, "la mutation ne s’applique plus au code");
        try {
          fs.writeFileSync(target, mutated);
          assert.equal(await fails(dir), true, "aucun test n’a vu la disparition de ce contrôle");
        } finally {
          fs.writeFileSync(target, before);
          free.push(dir);
        }
      })
    )
  );
});
