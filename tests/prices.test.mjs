// Garde-fou des tarifs : ils viennent tous de src/data/prices.yaml, le fichier
// modifié par /admin/prices. Un montant écrit en dur dans une page ne suivrait
// pas une mise à jour faite dans l’administration.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import yaml from "js-yaml";

const SRC = new URL("../src/", import.meta.url).pathname;
const HARDCODED = [
  /["']?(?:price|lowPrice|highPrice)["']?\s*:\s*["'`]?\d/,
  /\d(?:\s|&nbsp;)*(?:€|&euro;|euros?\b)/i,
];

// EN ATTENTE : les tests marqués `skip: CONTENU_EN_ATTENTE` décrivent le nouveau contenu public,
// gardé sur la branche feat/contenu-ateliers tant qu’il n’est pas confirmé. À sa publication,
// annuler le commit qui a ajouté ces `skip` (git revert), en même temps que le retrait du contenu.
const CONTENU_EN_ATTENTE = "nouveau contenu public pas encore confirmé (branche feat/contenu-ateliers)";

const publicSources = () =>
  ["pages", "components", "layouts"]
    .flatMap((dir) => fs.readdirSync(path.join(SRC, dir), { recursive: true }).map((f) => path.join(dir, f)))
    .filter((f) => f.endsWith(".astro") && !f.split(path.sep).includes("admin"));

test("aucun tarif en dur dans les pages et composants publics", { skip: CONTENU_EN_ATTENTE }, () => {
  const found = publicSources()
    .flatMap((f) =>
      fs.readFileSync(path.join(SRC, f), "utf8").split("\n")
        .map((line, i) => ({ where: `${f}:${i + 1}`, line }))
        .filter(({ line }) => HARDCODED.some((re) => re.test(line)))
        .map(({ where, line }) => `${where} ${line.trim()}`));
  assert.deepEqual(found, [], "utiliser `prices` de src/data/prices.ts");
});

test("les pages lisent le tarif d’un public par son affectation, pas par la grille", { skip: CONTENU_EN_ATTENTE }, () => {
  const found = publicSources().filter((f) => /prices\.interventions\b/.test(fs.readFileSync(path.join(SRC, f), "utf8")));
  assert.deepEqual(found, [], "utiliser `audienceRates` de src/data/interventions.ts");
});

// Les tests suivants partent des fichiers YAML, jamais de montants attendus :
// changer un prix ou une affectation dans l’administration ne les fait pas échouer.

registerHooks({
  resolve(specifier, context, next) {
    const local = /^\.\.?\//.test(specifier) && context.parentURL?.includes("/src/") && !path.extname(specifier);
    return next(local ? `${specifier}.ts` : specifier, context);
  },
});

const DATA = path.join(SRC, "data");
const readYaml = (file) => yaml.load(fs.readFileSync(file, "utf8"));

/** Charge un module de src/data sur une copie des données modifiée par `change`. */
async function loadWith(change, module = "interventions.ts") {
  const cwd = process.cwd();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tarifs-"));
  const dir = path.join(tmp, "src/data");
  fs.cpSync(DATA, dir, { recursive: true });
  const prices = readYaml(path.join(DATA, "prices.yaml"));
  const audiences = readYaml(path.join(DATA, "interventions.yaml"));
  change(prices, audiences);
  fs.writeFileSync(path.join(dir, "prices.yaml"), yaml.dump(prices));
  fs.writeFileSync(path.join(dir, "interventions.yaml"), yaml.dump(audiences));
  fs.symlinkSync(path.join(SRC, "../node_modules"), path.join(tmp, "node_modules"));
  try {
    process.chdir(tmp);
    return await import(new URL(`file://${fs.realpathSync(dir)}/${module}`).href);
  } finally {
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const STANDARD = "interventions.ht_heure_standard";
const COMPANY = "interventions.ht_heure_entreprises";
const reset = (prices, audiences) => {
  prices.interventions = { ht_heure_standard: 11, ht_heure_entreprises: 22 };
  for (const [id, a] of Object.entries(audiences)) a.price_ref = id === "comites-entreprise" ? COMPANY : STANDARD;
};

test("un changement de montant ou d’affectation est suivi", async () => {
  const amounts = await loadWith(reset);
  assert.equal(amounts.audienceRates.colleges, 11);
  assert.equal(amounts.audienceRates.entreprises, 22);
  assert.equal(amounts.schoolRates, "11");

  const moved = await loadWith((prices, audiences) => {
    reset(prices, audiences);
    audiences.colleges.price_ref = COMPANY;
    audiences["comites-entreprise"].price_ref = STANDARD;
  });
  assert.equal(moved.audienceRates.colleges, 22);
  assert.equal(moved.audienceRates.entreprises, 11);
  assert.equal(moved.audienceRates.lycees, 11);
  assert.equal(moved.schoolRates, "11 à 22");
});

test("une fiche recréée est retrouvée par son lien, une fiche absente arrête le build", async () => {
  const recreated = await loadWith((prices, audiences) => {
    reset(prices, audiences);
    audiences["nouvel-identifiant"] = { ...audiences.colleges, price_ref: COMPANY };
    delete audiences.colleges;
  });
  assert.equal(recreated.audienceRates.colleges, 22);
  await assert.rejects(
    loadWith((prices, audiences) => {
      reset(prices, audiences);
      delete audiences.colleges;
    }),
    /Aucun tarif pour la page \/colleges/
  );
});

test("dans le build, chaque page de public affiche le tarif de sa carte", { skip: CONTENU_EN_ATTENTE }, () => {
  const prices = readYaml(path.join(DATA, "prices.yaml"));
  const audiences = Object.values(readYaml(path.join(DATA, "interventions.yaml")));
  const rateOf = (a) => String(a.price_ref.split(".").reduce((node, key) => node[key], prices));
  const read = (href) => {
    const file = new URL(`../dist/client${href.replace(/\/$/, "")}/index.html`, import.meta.url);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8").replaceAll("&nbsp;", " ").replaceAll("\u00a0", " ") : null;
  };
  const jsonPrices = (html, key) => [...html.matchAll(new RegExp(`"${key}":"([^"]+)"`, "g"))].map((m) => m[1]);

  const pages = ["ecoles-primaires", "colleges", "formats-atelier-pour-les-lycees", "universites-et-grandes-ecoles", "comites-entreprise", "maisons-de-retraite"];
  for (const page of pages) {
    const card = audiences.find((a) => a.href.replace(/^\/|\/$/g, "") === page);
    if (!card) continue; // lien modifié dans l’administration
    const html = read(`/${page}`);
    assert.ok(html, `/${page} absent du build`);
    const rate = rateOf(card);
    const shown = [...html.matchAll(/(\d+) (?:euros HT|€ HT)/g)].map((m) => m[1]);
    const structured = jsonPrices(html, "price");
    assert.ok(shown.length > 0 && structured.length > 0, `/${page} : aucun tarif trouvé`);
    assert.deepEqual([...new Set([...shown, ...structured])], [rate], `/${page}`);
  }

  const overview = read("/cours-collectifs-structures");
  const all = audiences.map((a) => Number(rateOf(a)));
  assert.deepEqual(jsonPrices(overview, "lowPrice"), [String(Math.min(...all))]);
  assert.deepEqual(jsonPrices(overview, "highPrice"), [String(Math.max(...all))]);
});

// Enregistrement dans /admin/interventions : même fonction que la route API,
// appelée ici sans session ni écriture.
const { applyInterventionAction } = await import("../src/lib/admin/interventions.ts");
const { AUDIENCE_PAGES } = await import("../src/data/audience-rules.ts");
const audiencesYaml = fs.readFileSync(path.join(DATA, "interventions.yaml"), "utf8");
const pricesYaml = fs.readFileSync(path.join(DATA, "prices.yaml"), "utf8");
const save = (body, from = audiencesYaml) => applyInterventionAction(body, from, pricesYaml);
const card = (id, change = {}) => ({ ...yaml.load(audiencesYaml)[id], ...change });

test("un tarif qui n’est pas horaire est refusé avant l’enregistrement", () => {
  const quarterly = card("colleges", { price_ref: "cours_collectifs.trimestre" });
  const refused = /tarif au trimestre, réservé aux cours collectifs.*€ HT \/ heure/;
  assert.throws(() => save({ action: "update", originalId: "colleges", intervention: quarterly }), refused);
  assert.throws(() => save({ action: "create", intervention: quarterly }), refused);
  for (const price_ref of ["cours_collectifs.seances", "cours_individuel_domicile.ttc_heure", "galerie.sur_demande", "interventions"]) {
    assert.throws(() => save({ action: "update", originalId: "colleges", intervention: card("colleges", { price_ref }) }), /ne peut pas être affecté/, price_ref);
  }
  assert.throws(() => save({ action: "update", originalId: "colleges", intervention: card("colleges", { price_ref: "interventions.ht_heure_inconnu" }) }), /introuvable/);
});

test("un tarif trimestriel affecté malgré tout arrête le build", async () => {
  await assert.rejects(
    loadWith((prices, audiences) => { audiences.colleges.price_ref = "cours_collectifs.trimestre"; }),
    /réservé aux cours collectifs/
  );
});

test("les affectations horaires, actuelles ou nouvelles, sont acceptées", () => {
  for (const id of Object.keys(yaml.load(audiencesYaml))) {
    const same = save({ action: "update", originalId: id, intervention: card(id) });
    assert.deepEqual(yaml.load(same.yaml), yaml.load(audiencesYaml), id);
    for (const price_ref of [STANDARD, COMPANY]) {
      const moved = save({ action: "update", originalId: id, intervention: card(id, { price_ref }) });
      assert.equal(yaml.load(moved.yaml)[id].price_ref, price_ref);
    }
  }
});

test("un public dont la page dépend ne peut pas être supprimé", () => {
  for (const { href } of Object.values(AUDIENCE_PAGES)) {
    const id = Object.keys(yaml.load(audiencesYaml)).find((key) => card(key).href === href);
    assert.throws(() => save({ action: "delete", id }), (err) => err.message.includes(`la page ${href} affiche encore`) && err.message.includes("/tarifs"));
  }
  const extra = save({ action: "create", intervention: card("colleges", { title: "Format de test", href: "/contact" }) });
  assert.ok(yaml.load(extra.yaml)["format-de-test"]);
  assert.deepEqual(yaml.load(save({ action: "delete", id: "format-de-test" }, extra.yaml).yaml), yaml.load(audiencesYaml));
});

test("les balises de prix de la FAQ suivent les montants et les affectations", async () => {
  const faq = await loadWith((prices, audiences) => {
    reset(prices, audiences);
    prices.cours_collectifs.trimestre = 33;
    audiences.colleges.price_ref = COMPANY;
    audiences["comites-entreprise"].price_ref = STANDARD;
  }, "faq.ts");
  assert.equal(faq.resolveFaqPlaceholders("{{interventions.scolaires.tarif}} €"), "11 à 22 €");
  assert.equal(faq.resolveFaqPlaceholders("{{ interventions.entreprises.tarif }} €"), "11 €");
  assert.equal(faq.resolveFaqPlaceholders("{{prices.cours_collectifs.trimestre}} €"), "33 €");

  // Chaque bouton « Insérer une variable » de l’éditeur donne une balise connue.
  const editor = fs.readFileSync(path.join(SRC, "pages/admin/faq.astro"), "utf8");
  const tags = [...editor.matchAll(/data-insert="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(tags.includes("{{interventions.scolaires.tarif}}"));
  for (const tag of tags) assert.doesNotMatch(faq.resolveFaqPlaceholders(tag), /\{\{|^$/, tag);
});

test("deux fiches ne peuvent pas viser la même page", () => {
  const conflict = (err) => /« Collèges bis »/.test(err.message) && /page \/colleges /.test(err.message) && err.message.includes(`« ${card("colleges").title} »`);
  // Même page sous d’autres écritures du lien, avec un tarif différent puis identique.
  for (const href of ["/colleges", "/colleges/", "colleges", "/Colleges#tarif", "https://ateliersdecalligraphie.com/colleges/?a=1"]) {
    for (const price_ref of [COMPANY, STANDARD]) {
      const intervention = card("colleges", { title: "Collèges bis", href, price_ref });
      assert.throws(() => save({ action: "create", intervention }), conflict, href);
    }
  }
  assert.throws(() => save({ action: "create", intervention: card("colleges", { title: "Collèges bis", price_ref: COMPANY }) }), /tarifs différents/);
  // Une fiche existante déplacée vers la page d’une autre.
  assert.throws(() => save({ action: "update", originalId: "lycees", intervention: card("lycees", { href: "/colleges" }) }), /liés à la même page \/colleges/);
  // Retirer le lien d’une fiche laisserait sa page sans tarif.
  assert.throws(() => save({ action: "update", originalId: "colleges", intervention: card("colleges", { href: "/contact" }) }), /la page \/colleges affiche encore/);
});

test("le build refuse aussi deux fiches sur la même page", async () => {
  await assert.rejects(
    loadWith((prices, audiences) => { audiences.bis = { ...audiences.colleges, href: "/colleges/", price_ref: COMPANY }; }),
    /liés à la même page \/colleges/
  );
});

const { applyFaqAction } = await import("../src/lib/admin/faq.ts");
const { FAQ_TAGS, findManualAmount } = await import("../src/data/faq-tags.ts");
const { PRICE_FIELDS, applyPriceUpdate } = await import("../src/lib/admin/prices.ts");
const { isAudienceRateRef } = await import("../src/data/audience-rules.ts");
const faqYaml = `question-test:\n  category: "Test"\n  question: "Q ?"\n  answer: "R."\n  order: 1\n`;
const saveFaq = (faq) => applyFaqAction({ action: "update", originalId: "question-test", faq: { category: "Test", question: "Q ?", answer: "R.", ...faq } }, faqYaml, pricesYaml);

test("un montant saisi à la main dans la FAQ est refusé", () => {
  for (const amount of ["60 €", "60€", "60&nbsp;€", "60\u00a0€ HT/h", "1 200,50 euros", "€ 60", "60 EUR", "60 HT", "80 TTC", "1 euro", "soixante euros", "deux cents euros"]) {
    assert.throws(() => saveFaq({ answer: `Le tarif est de ${amount}.` }), /Réponse : le montant « .+ » est saisi à la main/, amount);
  }
  assert.throws(() => saveFaq({ question: "Est-ce 60 € ?" }), /^Error: Question : le montant/);
  assert.throws(() => saveFaq({ home_answer: "60 €" }), /^Error: Réponse courte pour l'accueil : le montant/);
  assert.throws(() => applyFaqAction({ action: "create", faq: { category: "T", question: "Q", answer: "60 €" } }, faqYaml, pricesYaml), /le montant/);
});

test("une balise inconnue ou mal écrite est refusée", () => {
  for (const tag of ["{{interventions.scolaire.tarif}}", "{{prices.cours_collectifs.trimestres}}", "{{tarif}}"]) {
    assert.throws(() => saveFaq({ answer: `${tag} €` }), (err) => err.message.includes(tag) && err.message.includes("n’existe pas"), tag);
  }
  for (const tag of ["{{interventions.scolaires.tarif}", "{interventions.scolaires.tarif}}", "{interventions.scolaires.tarif}", "{{interventions.scolaires tarif}}", "{{interventions.scolaires.tarif", "interventions.scolaires.tarif}}", "{{{interventions.scolaires.tarif}}}", "{{}}"]) {
    assert.throws(() => saveFaq({ answer: `Tarif : ${tag} € HT/h.` }), /mal écrite/, tag);
  }
  const without = yaml.load(pricesYaml);
  delete without.cours_individuel_domicile.ttc_heure;
  for (const tag of ["ttc_heure", "net_heure"]) {
    assert.throws(
      () => applyFaqAction({ action: "create", faq: { category: "T", question: "Q", answer: `{{prices.cours_individuel_domicile.${tag}}} €` } }, faqYaml, yaml.dump(without)),
      /aucun montant de la grille/
    );
  }
});

test("les nombres qui ne sont pas des prix restent acceptés", () => {
  for (const text of [
    "Séances de 2 h à 3 h, de 18h30 à 20h30, ou 30 min.", "Le 12 mars 2026, depuis plus de 3 000 ans.", "De 6 à 30 participants, 10 séances.",
    "50 % de crédit d’impôt.", "Lyon 4e, 11, rue Dumenge, 69004.", "Article 199 sexdecies.", "Tél. 07 69 94 16 43.", "Deux européens, 3 Européennes.",
    "Une phrase {entre accolades}.", "Prix en euros, voir la page des tarifs.",
  ]) {
    assert.equal(findManualAmount(text), null, text);
    assert.equal(yaml.load(saveFaq({ answer: text }).yaml)["question-test"].answer, text);
  }
});

test("les balises connues sont acceptées, et ce sont celles que le site remplace", async () => {
  const faq = await loadWith(() => {}, "faq.ts");
  for (const tag of FAQ_TAGS) {
    const text = `Soit {{${tag}}} € ou {{ ${tag} }}.`;
    assert.equal(yaml.load(saveFaq({ answer: text }).yaml)["question-test"].answer, text);
    assert.doesNotMatch(faq.resolveFaqPlaceholders(`{{${tag}}}`), /\{\{|^$|undefined/, tag);
  }
  const cases = [...fs.readFileSync(path.join(DATA, "faq.ts"), "utf8").matchAll(/case "([^"]+)":/g)].map((m) => m[1]);
  assert.deepEqual([...FAQ_TAGS].sort(), cases.sort());
});

test("une saisie de tarifs invalide est refusée en entier", () => {
  const TTC = "cours_individuel_domicile.ttc_heure";
  const current = Object.fromEntries(PRICE_FIELDS.map((f) => [f.path.join("."), String(f.path.reduce((n, k) => n[k], yaml.load(pricesYaml)))]));
  assert.deepEqual(yaml.load(applyPriceUpdate({ values: current }, pricesYaml).yaml), yaml.load(pricesYaml));
  for (const bad of ["", "  ", "0", "-5", "abc", null]) {
    assert.throws(() => applyPriceUpdate({ values: { ...current, "cours_collectifs.trimestre": "999", "interventions.ht_heure_standard": bad } }, pricesYaml), /Écoles/, String(bad));
  }
  assert.throws(() => applyPriceUpdate({ values: { "cours_individuel_domicile.reduction_impot_pct": "10" } }, pricesYaml), /pas modifiable/);
  const doubled = applyPriceUpdate({ values: { [TTC]: String(Number(current[TTC]) * 2) } }, pricesYaml);
  assert.ok(doubled.priceChange && !doubled.yaml, "une forte variation demande toujours confirmation");
});

test("l’unité affichée dans /admin/prices confirme quels tarifs sont horaires", () => {
  for (const f of PRICE_FIELDS) assert.equal(isAudienceRateRef(f.path.join(".")), f.unit === "€ HT / h", f.path.join("."));
});

test("/admin/prices assemble toutes ses sections", () => {
  const page = fs.readFileSync(path.join(SRC, "pages/admin/prices.astro"), "utf8");
  const defined = [...page.matchAll(/const (\w+Section) =/g)].map((m) => m[1]).sort();
  const used = page.match(/fieldsContainer\.innerHTML = ((?:\w+Section(?: \+ )?)+);/)[1].split(" + ").sort();
  assert.deepEqual(used, defined);
});

test("un montant sans devise est refusé quand le contexte annonce un prix", () => {
  for (const text of [
    "Le tarif est de 200 par trimestre.", "Le tarif est de 200.", "Tarif : 60 de l’heure.", "Prix : 60", "Le cours coûte 80 pour une heure.",
    "Le tarif passe de 60 à 90.", "Les séances sont facturées 60 l'heure.", "Tarif de 60/h.", "Un forfait de 200, matériel compris.", "Comptez soixante par séance, prix fixe.",
  ]) {
    assert.throws(() => saveFaq({ answer: text }), /est saisi à la main/, text);
  }
});

test("un nombre ambigu est refusé avec une demande de précision", () => {
  for (const text of ["200 par trimestre.", "Nous sommes 12 par séance.", "Comptez 60 la séance.", "60 / h."]) {
    assert.throws(() => saveFaq({ answer: text }), /peut être un prix ou une quantité.*10 séances par trimestre/, text);
  }
});

test("les autres nombres passent, même près d’un mot de prix", () => {
  for (const text of [
    "10 séances par trimestre, 12 participants par séance, 2 h par semaine, 1 h 30 par semaine, 1h30 par semaine.",
    "Les tarifs 2026 sont valables jusqu’au 31 décembre 2026.", "Le tarif comprend 10 séances de 2 h.", "Un forfait de 10 séances.",
    "Tarif réduit de 50 % après crédit d’impôt.", "Pour les tarifs : 07 69 94 16 43.", "Tarifs au 12/03/2026.", "Le prix de la séance de 18 h 30 à 20 h 30 est en ligne.",
    "Tarif pour 2 personnes.", "Une 1/2 heure par classe.", "Le tarif scolaire est de {{interventions.scolaires.tarif}} € HT par heure.",
    "Ouvert 24 h/24.", "Cinquante pour cent par an.", "Frais de port : 15 €.", "La livraison en France est à 12,50 euros.",
  ]) {
    assert.equal(findManualAmount(text), null, text);
    saveFaq({ answer: text });
  }
  // Le mot « livraison » ne suffit pas à faire passer un tarif du site.
  assert.throws(() => saveFaq({ answer: "Le cours est à 60 €, livraison du matériel comprise." }), /saisi à la main/);
  assert.throws(() => saveFaq({ answer: "Livraison offerte. Le trimestre est à 200 €." }), /saisi à la main/);
});
