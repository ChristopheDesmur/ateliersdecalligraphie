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
    const remove = script.match(/async function (delete\w+)\(/)[1];
    const move = script.includes("function moveItem(") ? ", moveItem" : "";
    return { format: "module-typescript", shortCircuit: true, source: `${script}\nexport { openForm, load, ${remove} as remove${move} };` };
  },
});

function element(tag = "div") {
  const classes = new Set();
  const listeners = {};
  let html = "";
  return {
    value: "", textContent: "", className: "", disabled: false, dataset: {}, listeners,
    get innerHTML() { return html; },
    // Comme dans un navigateur : refaire les options d’un <select> vide son choix.
    set innerHTML(next) { html = next; if (tag === "select") this.value = ""; },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c) => classes.has(c), contains: (c) => classes.has(c) },
    addEventListener: (type, fn) => { listeners[type] = fn; }, setAttribute() {},
    querySelectorAll: () => [], querySelector: () => null,
    scrollIntoView() {}, focus() {}, appendChild() {}, insertBefore() {},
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
  await screen.load();
  return {
    ...screen,
    field: (field) => fields.get(field),
    status: () => get(name === "interventions" ? "interventions-status" : `${name}-status`).textContent,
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
  return { ...editor, field: (name) => get(`field-${name}`), message: () => get("page-editor-status-wrap").innerHTML, canSave: () => !get("save-page-btn").disabled };
}
