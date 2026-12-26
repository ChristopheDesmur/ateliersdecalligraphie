import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const GITHUB_OWNER = process.env.GITHUB_OWNER || "ChristopheDesmur";
const GITHUB_REPO = process.env.GITHUB_REPO || "ateliersdecalligraphie";
const GIT_AUTHOR = { name: "Admin ateliersdecalligraphie.com", email: "admin@ateliersdecalligraphie.com" };

function isServerless(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function getGitHubToken(): string | undefined {
  return process.env.GITHUB_TOKEN?.trim();
}

interface GitHubTarget {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

function getGitHubTarget(): GitHubTarget {
  const token = getGitHubToken();
  if (!token) {
    throw new Error(
      "GITHUB_TOKEN n'est pas configuré. Ajoutez un jeton d'accès personnel GitHub (permission Contents: Read and write) dans les variables d'environnement Vercel pour permettre l'enregistrement."
    );
  }
  return {
    token,
    owner: process.env.GITHUB_OWNER || GITHUB_OWNER,
    repo: process.env.GITHUB_REPO || GITHUB_REPO,
    branch: process.env.GITHUB_BRANCH || "main",
  };
}

/**
 * GitHub a refusé, échoué ou n'a pas répondu. `message` est écrit pour l'administrateur ;
 * le détail technique part dans les journaux du serveur. `status` 0 : pas de réponse exploitable.
 */
export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

function githubError(endpoint: string, status: number, detail: string): GitHubError {
  const missingFile = status === 404 && endpoint.includes("/contents/");
  if (!missingFile) console.error(`[github] ${status || "aucune réponse"} sur ${endpoint} : ${detail}`);
  if (missingFile) return new GitHubError("Ce contenu n’existe pas ou plus sur GitHub : rechargez la page.", 404);
  if (status === 429 || (status === 403 && /rate limit/i.test(detail))) {
    return new GitHubError("GitHub limite le nombre de demandes : réessayez dans quelques minutes.", status);
  }
  if (status === 401 || status === 403) {
    return new GitHubError("GitHub refuse l’accès : le jeton GITHUB_TOKEN (réglages Vercel) est expiré, révoqué ou n’a pas les droits nécessaires.", status);
  }
  // GitHub répond 404, et non 403, pour un dépôt que le jeton n'a pas le droit de voir. Rendu
  // comme un refus d'accès, pour qu'un 404 veuille toujours dire « fichier absent ».
  if (status === 404) {
    return new GitHubError("Le dépôt GitHub n’est pas accessible : le jeton GITHUB_TOKEN (réglages Vercel) n’y a plus accès, ou le dépôt ou la branche ont changé de nom.", 403);
  }
  return new GitHubError("GitHub n’a pas répondu correctement : réessayez dans quelques minutes.", status);
}

async function githubRequest(target: GitHubTarget, endpoint: string, init: RequestInit = {}): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`https://api.github.com${endpoint}`, {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${target.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "admin-content-store",
        ...(init.headers || {}),
      },
    });
  } catch (err: any) {
    throw githubError(endpoint, 0, err.message);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text;
    try {
      detail = JSON.parse(text).message || text;
    } catch {
      /* keep raw text */
    }
    const err = githubError(endpoint, res.status, detail);
    // Seule différence utile à la publication : la branche a avancé entre-temps.
    if (res.status === 422 && /fast.?forward/i.test(detail)) (err as any).branchMoved = true;
    throw err;
  }
  if (res.status === 204) return null;
  try {
    return await res.json();
  } catch (err: any) {
    throw githubError(endpoint, 0, `réponse illisible : ${err.message}`);
  }
}

/** Contenu d'un fichier ou d'un dossier de la branche. Un 404 n'est rendu tel quel que si le dépôt est bien accessible. */
async function readContents(target: GitHubTarget, cleanPath: string): Promise<any> {
  const repo = `/repos/${target.owner}/${target.repo}`;
  const branch = encodeURIComponent(target.branch);
  try {
    return await githubRequest(target, `${repo}/contents/${cleanPath}?ref=${branch}`);
  } catch (err: any) {
    if (err.status === 404) await githubRequest(target, `${repo}/git/ref/heads/${branch}`);
    throw err;
  }
}

/** Empreinte d'un contenu : change dès que le fichier change. */
export function computeVersion(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex").slice(0, 12);
}

/** Le fichier a changé depuis son ouverture : rien n'a été écrit. */
export class ContentConflictError extends Error {
  constructor(
    message = "Ce contenu a été modifié depuis que vous avez ouvert cette page. Rien n’a été enregistré, pour ne pas effacer ces changements. Copiez votre saisie si besoin, rechargez la page, puis recommencez."
  ) {
    super(message);
    this.name = "ContentConflictError";
  }
}

/** GitHub n'a pas confirmé la dernière étape : on ne sait pas si la publication a eu lieu. */
export class UnconfirmedSaveError extends Error {
  constructor(detail: string) {
    super(`GitHub n’a pas confirmé l’enregistrement. Copiez votre saisie, puis rechargez la page pour voir s’il a été pris en compte avant de recommencer.`);
    this.name = "UnconfirmedSaveError";
    console.error(`[github] publication non confirmée : ${detail}`);
  }
}

/** Empreinte que Git donne à un fichier : celle des listes de fichiers de GitHub. */
export function gitBlobSha(content: string): string {
  const bytes = Buffer.from(content, "utf8");
  return crypto.createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

/** Création : un fichier existe déjà à cet emplacement. */
export class FileExistsError extends ContentConflictError {
  constructor(cleanPath: string) {
    super(`Un fichier existe déjà à cet emplacement (${cleanPath}). Rien n’a été enregistré, pour ne pas l’écraser. Choisissez un autre nom, ou rechargez la page.`);
    this.name = "FileExistsError";
  }
}

export function assertSameVersion(content: string, expectedVersion: unknown): void {
  if (computeVersion(content) !== expectedVersion) throw new ContentConflictError();
}

/** Lit un fichier texte du dépôt, depuis GitHub en environnement serverless, sinon depuis le disque local. */
export async function loadTextFile(relativePath: string): Promise<string> {
  const cleanPath = relativePath.replace(/^\/+/, "");

  if (isServerless() || getGitHubToken()) {
    try {
      const data = await readContents(getGitHubTarget(), cleanPath);
      return Buffer.from(data.content, "base64").toString("utf8");
    } catch (err) {
      if (isServerless()) throw err;
      // En local sans token valide, on retombe sur le disque.
    }
  }

  const fullPath = path.join(process.cwd(), cleanPath);
  if (fs.existsSync(fullPath)) return fs.readFileSync(fullPath, "utf8");
  throw new Error(`Fichier introuvable : ${cleanPath}`);
}

/** Fichiers d'un dossier avec leur empreinte Git, depuis GitHub en serverless, sinon depuis le disque. */
export async function listFiles(dir: string): Promise<Record<string, string>> {
  if (isServerless() || getGitHubToken()) {
    try {
      const entries: any[] = await readContents(getGitHubTarget(), dir);
      return Object.fromEntries(entries.filter((e) => e.type === "file").map((e) => [e.path, e.sha]));
    } catch (err) {
      if (isServerless()) throw err;
    }
  }
  const names = fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${dir}/${e.name}`);
  return Object.fromEntries(names.map((name) => [name, gitBlobSha(fs.readFileSync(path.join(process.cwd(), name), "utf8"))]));
}

export interface SaveResult {
  mode: "github" | "local";
  commitUrl?: string;
  commitSha?: string;
  /** Version du contenu enregistré (saveTextFile), à renvoyer au prochain enregistrement. */
  version?: string;
}

/** Version que l'on croit modifier ; `null` : le fichier ne doit pas exister encore. */
export type ExpectedVersion = string | null;

/** Nombre d'essais quand la branche avance pendant la publication. */
const MAX_ATTEMPTS = 3;

/** Refuse si le contenu actuel (`null` : fichier absent) n'est pas celui attendu. */
function assertExpected(cleanPath: string, current: string | null, expected: ExpectedVersion): void {
  if (expected === null) {
    if (current !== null) throw new FileExistsError(cleanPath);
    return;
  }
  if (current === null) {
    throw new ContentConflictError("Ce contenu a été supprimé depuis que vous avez ouvert cette page. Rien n’a été enregistré. Copiez votre saisie si besoin, rechargez la page, puis recommencez.");
  }
  assertSameVersion(current, expected);
}

/**
 * Publie un seul fichier en un seul commit GitHub, sans jamais écraser un contenu plus récent.
 *
 * L'état attendu est vérifié sur le commit qui servira de parent, et GitHub refuse
 * de déplacer la branche si un autre commit est arrivé entre-temps : on relit alors
 * et on recommence. Toutes les écritures de l'administration passent par ici.
 * `unchanged` : autres fichiers dont dépend la validation, avec leur version.
 */
async function publishToGitHub(
  cleanPath: string,
  change: { content: string } | { sha: string | null },
  commitMessage: string,
  expected: ExpectedVersion,
  unchanged: Record<string, string> = {}
): Promise<SaveResult> {
  const target = getGitHubTarget();
  const repo = `/repos/${target.owner}/${target.repo}`;
  const branch = encodeURIComponent(target.branch);
  const headers = { "Content-Type": "application/json" };
  const readHead = async (): Promise<string> => (await githubRequest(target, `${repo}/git/ref/heads/${branch}`)).object.sha;
  const readAt = async (file: string, commitSha: string): Promise<string | null> => {
    try {
      const data = await githubRequest(target, `${repo}/contents/${file}?ref=${commitSha}`);
      return Buffer.from(data.content, "base64").toString("utf8");
    } catch (err: any) {
      // Seul un 404 veut dire « absent » : toute autre erreur arrête l'enregistrement.
      if (err.status === 404) return null;
      throw err;
    }
  };

  for (let attempt = 1; ; attempt++) {
    const latestCommitSha = await readHead();

    assertExpected(cleanPath, await readAt(cleanPath, latestCommitSha), expected);
    for (const [file, version] of Object.entries(unchanged)) {
      const current = await readAt(file, latestCommitSha);
      if (current === null || computeVersion(current) !== version) {
        throw new ContentConflictError(
          `Un contenu lié (${file}) a été modifié au même moment. Rien n’a été enregistré. Copiez votre saisie si besoin, rechargez la page, puis recommencez.`
        );
      }
    }

    const commitData = await githubRequest(target, `${repo}/git/commits/${latestCommitSha}`);

    const treeData = await githubRequest(target, `${repo}/git/trees`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        base_tree: commitData.tree.sha,
        tree: [{ path: cleanPath, mode: "100644", type: "blob", ...change }],
      }),
    });

    const now = new Date().toISOString();
    const newCommitData = await githubRequest(target, `${repo}/git/commits`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        message: commitMessage,
        tree: treeData.sha,
        parents: [latestCommitSha],
        author: { ...GIT_AUTHOR, date: now },
        committer: { ...GIT_AUTHOR, date: now },
      }),
    });
    const newCommitSha = newCommitData.sha;

    // Jusqu'ici rien n'est public. Seule cette requête publie, en une fois.
    try {
      const updated = await githubRequest(target, `${repo}/git/refs/heads/${branch}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ sha: newCommitSha, force: false }),
      });
      if (updated?.object?.sha !== newCommitSha) throw new UnconfirmedSaveError("réponse inattendue");
    } catch (err: any) {
      const branchMoved = err.status === 409 || err.branchMoved;
      if (branchMoved) {
        if (attempt < MAX_ATTEMPTS) continue;
        throw new ContentConflictError(
          "D’autres modifications du site sont publiées au même moment. Rien n’a été enregistré. Copiez votre saisie si besoin, rechargez la page, puis recommencez."
        );
      }
      if (err.status >= 400 && err.status < 500) throw err;
      // Réseau coupé ou erreur 5xx : la branche a pu avancer quand même.
      if ((await readHead().catch(() => null)) !== newCommitSha) throw err instanceof UnconfirmedSaveError ? err : new UnconfirmedSaveError(err.message);
    }

    return {
      mode: "github",
      commitSha: newCommitSha,
      commitUrl: `https://github.com/${target.owner}/${target.repo}/commit/${newCommitSha}`,
    };
  }
}

/** En local, même contrôle sur le disque. */
function assertExpectedOnDisk(cleanPath: string, expected: ExpectedVersion): string {
  const fullPath = path.join(process.cwd(), cleanPath);
  assertExpected(cleanPath, fs.existsSync(fullPath) ? fs.readFileSync(fullPath, "utf8") : null, expected);
  return fullPath;
}

/**
 * Écrit et publie un fichier texte : commit direct sur GitHub en serverless/production, ou écriture + commit git local en développement.
 * `expected` est obligatoire : la version ouverte par l'administrateur, ou `null` pour créer un fichier.
 */
export async function saveTextFile(
  relativePath: string,
  rawContent: string,
  commitMessage: string,
  expected: ExpectedVersion,
  unchanged: Record<string, string> = {}
): Promise<SaveResult> {
  const cleanPath = relativePath.replace(/^\/+/, "");
  // La suppression d'un élément de séquence YAML entrecoupé de lignes vides
  // laisse une ligne vide orpheline (artefact du sérialiseur) ; on la
  // resserre pour garder le fichier lisible au fil des éditions successives.
  const content = rawContent.replace(/\n{3,}/g, "\n\n");
  const version = computeVersion(content);

  if (isServerless() || getGitHubToken()) {
    return { ...(await publishToGitHub(cleanPath, { content }, commitMessage, expected, unchanged)), version };
  }

  const fullPath = assertExpectedOnDisk(cleanPath, expected);
  for (const [file, fileVersion] of Object.entries(unchanged)) assertExpectedOnDisk(file, fileVersion);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, "utf8");

  try {
    execFileSync("git", ["add", cleanPath], { cwd: process.cwd() });
    execFileSync("git", ["commit", "-m", commitMessage], { cwd: process.cwd() });
  } catch (err: any) {
    console.warn("[saveTextFile] commit git local ignoré :", err.message);
  }

  return { mode: "local", version };
}

/** Ajoute et publie un nouveau fichier binaire (image), sans jamais en remplacer un : commit direct sur GitHub en serverless/production, ou écriture + commit git local en développement. */
export async function saveBinaryFile(relativePath: string, buffer: Buffer, commitMessage: string): Promise<SaveResult> {
  const cleanPath = relativePath.replace(/^\/+/, "");

  if (isServerless() || getGitHubToken()) {
    const target = getGitHubTarget();
    // Le blob n'est visible nulle part tant qu'aucun commit ne le référence.
    const blobData = await githubRequest(target, `/repos/${target.owner}/${target.repo}/git/blobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: buffer.toString("base64"), encoding: "base64" }),
    });
    return publishToGitHub(cleanPath, { sha: blobData.sha }, commitMessage, null);
  }

  const fullPath = assertExpectedOnDisk(cleanPath, null);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);

  try {
    execFileSync("git", ["add", cleanPath], { cwd: process.cwd() });
    execFileSync("git", ["commit", "-m", commitMessage], { cwd: process.cwd() });
  } catch (err: any) {
    console.warn("[saveBinaryFile] commit git local ignoré :", err.message);
  }

  return { mode: "local" };
}

/** Supprime un fichier du dépôt : commit direct sur GitHub (arbre avec sha:null pour ce chemin), ou git rm local. */
export async function deleteTextFile(relativePath: string, commitMessage: string, expectedVersion: string): Promise<SaveResult> {
  const cleanPath = relativePath.replace(/^\/+/, "");

  if (isServerless() || getGitHubToken()) return publishToGitHub(cleanPath, { sha: null }, commitMessage, expectedVersion);

  const fullPath = assertExpectedOnDisk(cleanPath, expectedVersion);
  try {
    execFileSync("git", ["rm", cleanPath], { cwd: process.cwd() });
    execFileSync("git", ["commit", "-m", commitMessage], { cwd: process.cwd() });
  } catch (err: any) {
    console.warn("[deleteTextFile] commit git local ignoré, suppression directe :", err.message);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  }

  return { mode: "local" };
}
