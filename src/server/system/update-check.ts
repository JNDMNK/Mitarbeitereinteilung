import "server-only";
import { APP_VERSION, STEP_LABEL, versionStep } from "@/lib/version";

/**
 * Prüft, ob auf GitHub eine neuere, fertig gebaute Version (erfolgreicher CI-Lauf auf main) existiert.
 * Öffentliches Repo → ohne Token; Ergebnis 1 Stunde zwischengespeichert. Abschalten mit UPDATE_CHECK=0.
 */
export type UpdateInfo =
  | { state: "disabled" | "unknown-version"; text: string }
  | { state: "error"; text: string }
  | { state: "current"; text: string; checkedAt: number; latest: Latest }
  | { state: "available"; text: string; checkedAt: number; latest: Latest; behind: number | null };
/** neueste fertig gebaute Version; version = Versionsnummer aus deren package.json */
type Latest = { sha: string; date: string; message: string; version: string | null; notes: ReleaseNote[] };
/** Abschnitt aus CHANGELOG.md */
export type ReleaseNote = { version: string; title: string; items: string[] };

const REPO = process.env.UPDATE_REPO || "JNDMNK/Mitarbeitereinteilung";
const WORKFLOW = "docker.yml";
const TTL = 60 * 60 * 1000;

type Cached = { at: number; sha: string; date: string; message: string; version: string | null; notes: ReleaseNote[] } | { at: number; error: string };
const g = globalThis as unknown as { updateCache?: Cached; updateCompare?: Map<string, number | null> };

async function gh(path: string, accept = "application/vnd.github+json"): Promise<Response> {
  return fetch(`https://api.github.com/repos/${REPO}${path}`, {
    headers: { Accept: accept, "User-Agent": "mitarbeitereinteilung-update-check" },
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
}

async function latestBuild(force: boolean): Promise<Cached> {
  if (!force && g.updateCache && Date.now() - g.updateCache.at < TTL) return g.updateCache;
  try {
    const r = await gh(`/actions/workflows/${WORKFLOW}/runs?branch=main&status=success&event=push&per_page=1`);
    if (!r.ok) throw new Error(`GitHub antwortet mit ${r.status}`);
    const j = (await r.json()) as { workflow_runs?: { head_sha: string; updated_at: string; head_commit?: { message?: string } }[] };
    const run = j.workflow_runs?.[0];
    if (!run) throw new Error("kein erfolgreicher Build gefunden");
    g.updateCache = { at: Date.now(), sha: run.head_sha, date: run.updated_at, message: (run.head_commit?.message ?? "").split("\n")[0].slice(0, 140), version: await versionAt(run.head_sha), notes: await notesAt(run.head_sha) };
  } catch (err) {
    g.updateCache = { at: Date.now(), error: (err as Error).name === "TimeoutError" ? "Zeitüberschreitung" : (err as Error).message };
  }
  return g.updateCache;
}

/** Versionsnummer aus package.json eines Stands (null, wenn nicht lesbar) */
async function versionAt(sha: string): Promise<string | null> {
  try {
    const r = await gh(`/contents/package.json?ref=${sha}`, "application/vnd.github.raw+json");
    if (!r.ok) return null;
    const v = ((await r.json()) as { version?: unknown }).version;
    return typeof v === "string" && /^\d+\.\d+\.\d+/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** „## 1.2.0 – Datum“ + Aufzählung aus CHANGELOG.md (neueste zuerst) */
export function parseChangelog(md: string): ReleaseNote[] {
  const out: ReleaseNote[] = [];
  for (const line of md.split(/\r?\n/)) {
    const h = /^##\s+v?(\d+\.\d+\.\d+)\s*(?:[–-]\s*(.*))?$/.exec(line);
    if (h) out.push({ version: h[1], title: (h[2] ?? "").trim(), items: [] });
    else if (out.length && /^\s*[-*]\s+/.test(line)) out[out.length - 1].items.push(line.replace(/^\s*[-*]\s+/, "").replace(/\*\*|`/g, "").trim());
    else if (out.length && /^\s{2,}\S/.test(line) && out[out.length - 1].items.length) {
      const items = out[out.length - 1].items;
      items[items.length - 1] += " " + line.trim().replace(/\*\*|`/g, "");
    }
  }
  return out;
}

async function notesAt(sha: string): Promise<ReleaseNote[]> {
  try {
    const r = await gh(`/contents/CHANGELOG.md?ref=${sha}`, "application/vnd.github.raw+json");
    return r.ok ? parseChangelog(await r.text()).slice(0, 20) : [];
  } catch {
    return [];
  }
}

/** Anzahl Commits zwischen laufender und neuester Version */
async function behindBy(current: string, latest: string): Promise<number | null> {
  const key = `${current}..${latest}`;
  g.updateCompare ??= new Map();
  if (g.updateCompare.has(key)) return g.updateCompare.get(key)!;
  try {
    const r = await gh(`/compare/${current}...${latest}`);
    const n = r.ok ? (((await r.json()) as { ahead_by?: number }).ahead_by ?? null) : null;
    g.updateCompare.set(key, n);
    return n;
  } catch {
    return null;
  }
}

export async function checkForUpdate(currentSha: string | null, force = false): Promise<UpdateInfo> {
  if (process.env.UPDATE_CHECK === "0") return { state: "disabled", text: "Update-Prüfung ist abgeschaltet (UPDATE_CHECK=0)." };
  if (!currentSha) return { state: "unknown-version", text: "Version unbekannt (Entwicklung oder älteres Image) – ab dem nächsten Update verfügbar." };
  const latest = await latestBuild(force);
  if ("error" in latest) return { state: "error", text: `Update-Prüfung nicht möglich: ${latest.error}` };
  // nur Einträge, die neuer sind als die laufende Version
  const notes = latest.notes.filter((n) => (versionStep(APP_VERSION, n.version) ?? "same") !== "same").slice(0, 8);
  const info = { sha: latest.sha, date: latest.date, message: latest.message, version: latest.version, notes };
  const current = `Aktuell – Version ${APP_VERSION} ist die neueste.`;
  if (latest.sha === currentSha) return { state: "current", text: current, checkedAt: latest.at, latest: info };
  const behind = await behindBy(currentSha, latest.sha);
  if (behind === 0) return { state: "current", text: current, checkedAt: latest.at, latest: info };
  const step = versionStep(APP_VERSION, latest.version);
  const text =
    latest.version && step && step !== "same"
      ? `Update auf Version ${latest.version} verfügbar (${STEP_LABEL[step]}, läuft: ${APP_VERSION})`
      : behind
        ? `Update verfügbar (${behind} Änderung${behind === 1 ? "" : "en"} neuer)`
        : "Update verfügbar";
  return { state: "available", text, checkedAt: latest.at, latest: info, behind };
}
