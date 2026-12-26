// Contrôle des textes saisis dans l’administration. Volontairement hors du build
// (npm run test:contenu) : un texte modifié en ligne ne doit pas bloquer la
// publication du site.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { assertFaqText } from "../src/data/faq-tags.ts";

const SRC = new URL("../src/", import.meta.url).pathname;
const AMOUNT = /\d(?:\s|&nbsp;)*(?:€|&euro;|euros?\b)/i;

// EN ATTENTE : les tests marqués `skip: CONTENU_EN_ATTENTE` décrivent le nouveau contenu public,
// gardé sur la branche feat/contenu-ateliers tant qu’il n’est pas confirmé. À sa publication,
// annuler le commit qui a ajouté ces `skip` (git revert), en même temps que le retrait du contenu.
const CONTENU_EN_ATTENTE = "nouveau contenu public pas encore confirmé (branche feat/contenu-ateliers)";

test("aucun montant saisi à la main dans les données et les articles", () => {
  const found = ["data", "content"]
    .flatMap((dir) => fs.readdirSync(path.join(SRC, dir), { recursive: true }).map((f) => path.join(dir, f)))
    // La FAQ a son propre contrôle ci-dessous, qui accepte par exemple des frais de port.
    .filter((f) => /\.(ya?ml|mdx?)$/.test(f) && f !== path.join("data", "faq.yaml"))
    // Texte entier, et non ligne à ligne : le YAML coupe les phrases longues.
    .flatMap((f) => (fs.readFileSync(path.join(SRC, f), "utf8").match(new RegExp(`.{0,60}${AMOUNT.source}`, "gi")) ?? []).map((m) => `${f} : ${m}`));
  assert.deepEqual(found, [], "utiliser une balise, par exemple {{prices.cours_collectifs.trimestre}}");
});

test("la réponse scolaire de la FAQ utilise le tarif affecté", { skip: CONTENU_EN_ATTENTE }, () => {
  const faq = yaml.load(fs.readFileSync(path.join(SRC, "data/faq.yaml"), "utf8"));
  assert.match(faq["organiser-atelier-scolaire-etablissement"].answer, /\{\{interventions\.scolaires\.tarif\}\} € HT/);
});

test("aucune balise non remplacée dans la FAQ publiée", () => {
  const html = fs.readFileSync(new URL("../dist/client/faq/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /\{\{/);
});

test("chaque texte de la FAQ passerait le contrôle de l’administration", () => {
  const read = (file) => yaml.load(fs.readFileSync(path.join(SRC, "data", file), "utf8"));
  for (const [id, item] of Object.entries(read("faq.yaml"))) {
    for (const field of ["question", "answer", "home_question", "home_answer"]) {
      if (item[field]) assertFaqText(item[field], `${id}.${field}`, read("prices.yaml"));
    }
  }
});
