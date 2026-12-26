// Exécute le vrai script d’un écran d’administration (src/pages/admin/*.astro) avec un
// DOM réduit au strict nécessaire et un serveur simulé. Aucune session, aucune requête.
import fs from "node:fs";
import { registerHooks } from "node:module";

const SRC = new URL("../src/", import.meta.url);
const source = (url) => fs.readFileSync(new URL(url.split("?")[0]), "utf8");

registerHooks({
  // Les routes des pages lisent aussi la collection d’Astro : vide ici, donc tout vient de GitHub.
  resolve: (specifier, context, next) => specifier === "astro:content" ? { url: "data:text/javascript,export const getCollection = async () => [];", shortCircuit: true } : next(specifier.startsWith("@/") ? new URL(`${specifier.slice(2)}.ts`, SRC).href : specifier, context),
  load(url, context, next) {
    if (url.endsWith("/lib/pages/discover.ts")) return { format: "module-typescript", shortCircuit: true, source: source(url).replace("import.meta.glob<string>(", "(() => ({}))(") };
    if (!url.includes(".astro")) return next(url, context);
    const script = source(url).match(/<script>\n([\s\S]*?)<\/script>/g).at(-1).replace(/^<script>|<\/script>$/g, "");
    if (url.includes("PagesEditorForm")) return { format: "module-typescript", shortCircuit: true, source: `${script}\nexport { loadPage, handleSave, currentState };` };
    if (url.includes("PagesListPanel")) return { format: "module-typescript", shortCircuit: true, source: `${script}\nexport { selected };` };
    const settings = script.match(/async function (loadFields|loadData)\(/)?.[1];
    if (settings) return { format: "module-typescript", shortCircuit: true, source: `${script}\nexport { ${settings} as load };` };
    const remove = script.match(/async function (delete\w+)\(/)[1];
    const move = script.includes("function moveItem(") ? ", moveItem" : "";
    return { format: "module-typescript", shortCircuit: true, source: `${script}\nexport { openForm, load, ${remove} as remove${move} };` };
  },
});

function element(tag = "div") {
  const classes = new Set();
  const listeners = {};
  let html = "";
  let text = "";
  return {
    children: [],
    get textContent() { return text; },
    set textContent(next) { text = next; this.children = []; },
    value: "", className: "", disabled: false, dataset: {}, listeners,
    get innerHTML() { return html; },
    // Comme dans un navigateur : refaire les options d’un <select> vide son choix.
    set innerHTML(next) { html = next; if (tag === "select") this.value = ""; },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c) => classes.has(c), contains: (c) => classes.has(c) },
    addEventListener: (type, fn) => { listeners[type] = fn; }, setAttribute() {},
    querySelectorAll: () => [], querySelector: () => null,
    scrollIntoView() {}, focus() {}, appendChild(child) { this.children.push(child); }, insertBefore() {},
    showModal() {}, close(answer) { this.returnValue = answer ?? ""; listeners.close?.(); },
  };
}

let count = 0;
/** Ouvre un écran. `serve(method, name, body)` joue le rôle de /api/admin/<name>. */
export async function openScreen(name, serve) {
  const url = new URL(`pages/admin/${name}.astro`, SRC).href;
  const byId = new Map();
  const fields = new Map();
  for (const [tag, type] of source(url).matchAll(/<(input|select|textarea|form)\b[^>]*>/g)) {
    const [id, field] = ["id", "name"].map((attribute) => tag.match(new RegExp(`\\s${attribute}="([^"]+)"`))?.[1]);
    const el = element(type);
    if (id) byId.set(id, el);
    if (field) fields.set(field, el);
  }
  const get = (id) => byId.get(id) ?? byId.set(id, element()).get(id);
  const form = [...byId].find(([id]) => /^\w+-form$/.test(id))[1];
  form.elements = { namedItem: (field) => fields.get(field) ?? null };
  form.reset = () => fields.forEach((el) => { el.value = ""; });

  const outside = globalThis.fetch;
  Object.assign(globalThis, {
    document: { getElementById: get, createElement: element, querySelectorAll: () => [] },
    window: { addEventListener() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    confirm: () => true,
    FormData: class { get(field) { return fields.get(field)?.value ?? null; } },
    fetch: (target, init = {}) =>
      String(target).startsWith("/api/admin/") ? serve(init.method ?? "GET", target.slice("/api/admin/".length), init.body && JSON.parse(init.body)) : outside(target, init),
  });

  const screen = await import(`${url}?${++count}`);
  // Le script s’est déjà chargé seul et a affiché son éventuel échec : ici on attend la fin.
  await screen.load().catch(() => {});
  return {
    ...screen,
    field: (field) => fields.get(field),
    status: () => get(`${name}-status`).textContent,
    reloadButton: () => get(`${name}-status`).children[0],
    isOpen: () => !get([...byId.keys(), `${name.replace(/s$/, "")}-form-container`].find((id) => id.endsWith("-form-container"))).classList.contains("hidden"),
    submit: () => form.listeners.submit({ preventDefault() {} }),
  };
}

const ORIGIN = "http://localhost";
/** Se connecte par la vraie route avec un mot de passe jetable, et appelle les vraies routes. */
export async function openRoutes() {
  Object.assign(process.env, { ADMIN_PASSWORD: "jetable", ADMIN_SESSION_SECRET: "jetable" });
  const routes = Object.fromEntries(await Promise.all(["auth", "pages/file", "pages/create"].map(async (name) => [name, await import(new URL(`pages/api/admin/${name}.ts`, SRC).href)])));
  const send = (method, target, body, headers = {}) => {
    const url = new URL(`/api/admin/${target}`, ORIGIN);
    const request = new Request(url, { method, headers: { "Content-Type": "application/json", ...headers }, body: body && JSON.stringify(body) });
    return routes[url.pathname.slice("/api/admin/".length)][method]({ request, url });
  };
  const login = await send("POST", "auth", { password: "jetable" });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const { csrfToken } = await login.json();
  return { anonymous: send, csrfToken, cookie, send: (method, target, body, headers) => send(method, target, body, { cookie, "x-csrf-token": csrfToken, ...headers }) };
}

/** Ouvre le vrai script de l’éditeur de pages, branché sur les vraies routes. */
export async function openEditor(routes, slug) {
  const byId = new Map();
  const get = (id) => byId.get(id) ?? byId.set(id, element()).get(id);
  Object.assign(get("page-editor-root").dataset, { collection: "blog", slug, csrfToken: routes.csrfToken });
  const outside = globalThis.fetch;
  Object.assign(globalThis, {
    document: { getElementById: get, createElement: element, querySelectorAll: () => [] },
    window: { addEventListener() {}, location: {} },
    confirm: () => true,
    fetch: (target, init = {}) =>
      String(target).startsWith("/api/admin/") ? routes.send(init.method ?? "GET", target.slice("/api/admin/".length), init.body && JSON.parse(init.body), init.headers) : outside(target, init),
  });
  const editor = await import(`${new URL("components/admin/PagesEditorForm.astro", SRC).href}?${++count}`);
  await editor.loadPage(true);
  return { ...editor, field: (name) => get(`field-${name}`), message: () => get("page-editor-status-wrap").innerHTML, reset: () => get("reset-page-btn").listeners.click(), canSave: () => !get("save-page-btn").disabled };
}

/** Ouvre un écran de réglages (contact, prices, hero) : un seul formulaire, sans liste. */
export async function openSettings(name, serve) {
  const url = new URL(`pages/admin/${name}.astro`, SRC).href;
  const byId = new Map();
  const get = (id) => byId.get(id) ?? byId.set(id, element()).get(id);
  const inputs = new Map();
  const add = (field, value = "") => inputs.set(field, Object.assign(element("input"), { name: field, value, dispatchEvent() {} }));
  const formId = source(url).match(/<form\b[^>]*\sid="([^"]+)"/)[1];
  const form = get(formId);
  const container = get(source(url).match(/fieldsContainer = document\.getElementById\("([^"]+)"\)/)?.[1] ?? "aucun");
  // Contact et tarifs écrivent leurs champs en HTML ; ceux de l’en-tête sont dans la page.
  const setHtml = Object.getOwnPropertyDescriptor(container, "innerHTML").set;
  Object.defineProperty(container, "innerHTML", {
    set(html) {
      setHtml.call(container, html);
      inputs.clear();
      for (const [tag] of html.matchAll(/<input\b[^>]*>/g)) add(tag.match(/\sname="([^"]+)"/)[1], tag.match(/\svalue="([^"]*)"/)[1]);
    },
    get: () => "",
  });
  if (name === "hero") for (const [, field] of source(url).matchAll(/<(?:input|textarea)\b[^>]*?\sname="([^"]+)"/g)) add(field);
  Object.defineProperty(form, "elements", { get: () => Object.assign([...inputs.values()], { namedItem: (field) => inputs.get(field) ?? null }) });
  form.querySelectorAll = () => [...inputs.values()];
  form.querySelector = (selector) => inputs.get(selector.match(/name="([^"]+)"/)[1]) ?? null;
  const leaving = {};
  const outside = globalThis.fetch;
  Object.assign(globalThis, {
    document: { getElementById: get, createElement: element, querySelectorAll: () => [] },
    window: { addEventListener: (type, fn) => { leaving[type] = fn; }, setTimeout() {} },
    FormData: class { get(field) { return inputs.get(field)?.value ?? null; } },
    fetch: (target, init = {}) =>
      String(target).startsWith("/api/admin/") ? serve(init.method ?? "GET", target.slice("/api/admin/".length), init.body && JSON.parse(init.body)) : outside(target, init),
  });
  const ids = Object.fromEntries(["saveBtn", "cancelBtn", "saveStatus", "statusEl", "errorEl", "priceDialog"].map((v) => [v, source(url).match(new RegExp(`const ${v} = document\\.getElementById\\("([^"]+)"\\)`))?.[1]]));
  const screen = await import(`${url}?${++count}`);
  await screen.load();
  const typed = () => (form.listeners.input ?? container.listeners.input)({});
  return {
    values: () => Object.fromEntries([...inputs].map(([field, el]) => [field, el.value])),
    type: (field, value) => { inputs.get(field).value = value; typed(); },
    canSave: () => !get(ids.saveBtn).disabled,
    canCancel: () => !get(ids.cancelBtn).disabled,
    cancel: () => get(ids.cancelBtn).listeners.click(),
    saveStatus: () => get(ids.saveStatus).textContent,
    message: () => get(ids.errorEl ?? ids.statusEl).textContent,
    dialog: () => get(ids.priceDialog),
    warnsBeforeLeaving: () => { let warned = false; leaving.beforeunload({ preventDefault() { warned = true; } }); return warned; },
    submit: () => form.listeners.submit({ preventDefault() {} }),
  };
}

/** Ouvre le vrai script de la liste des pages, branché sur les vraies routes. `intercept` peut remplacer une réponse. */
export async function openPagesList(routes, rows, intercept = (next) => next()) {
  const byId = new Map();
  const get = (id) => byId.get(id) ?? byId.set(id, element()).get(id);
  get("pages-admin-root").dataset.csrfToken = routes.csrfToken;
  get("initial-pages-data").textContent = JSON.stringify(rows);
  const outside = globalThis.fetch;
  const sent = [];
  Object.assign(globalThis, {
    document: { getElementById: get, createElement: element, querySelectorAll: () => [] },
    window: { addEventListener() {}, location: {} },
    fetch: (target, init = {}) => {
      if (!String(target).startsWith("/api/admin/")) return outside(target, init);
      const body = init.body && JSON.parse(init.body);
      if (init.method === "DELETE") sent.push(body.slug);
      return intercept(() => routes.send(init.method ?? "GET", target.slice("/api/admin/".length), body, init.headers), body);
    },
  });
  const panel = await import(`${new URL("components/admin/PagesListPanel.astro", SRC).href}?${++count}`);
  for (const row of rows) panel.selected.add(`${row.collection}:${row.slug}`);
  const click = (id, event = {}) => get(id).disabled ? undefined : get(id).listeners.click(event);
  get("bulk-action-select").value = "delete";
  click("bulk-action-apply");
  const type = (value) => { get("bulk-delete-input").value = value; get("bulk-delete-input").listeners.input(); };
  type("SUPPRIMER");
  return {
    sent, selected: panel.selected, type, get,
    confirm: () => click("bulk-delete-confirm"),
    cancel: () => click("bulk-delete-cancel"),
    clickOutside: () => click("bulk-delete-modal", { target: get("bulk-delete-modal") }),
    isOpen: () => !get("bulk-delete-modal").classList.contains("hidden"),
    progress: () => get("bulk-delete-progress").textContent,
    report: () => get("pages-errors-wrap").innerHTML,
  };
}
