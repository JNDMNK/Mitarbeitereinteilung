import "server-only";

/**
 * Prüft, ob auf GitHub eine neuere, fertig gebaute Version (erfolgreicher CI-Lauf auf main) existiert.
 * Öffentliches Repo → ohne Token; Ergebnis 1 Stunde zwischengespeichert. Abschalten mit UPDATE_CHECK=0.
 */
export type UpdateInfo =
  | { state: "disabled" | "unknown-version"; text: string }
  | { state: "error"; text: string }
  | { state: "current"; text: string; checkedAt: number; latest: { sha: string; date: string; message: string } }
  | { state: "available"; text: string; checkedAt: number; latest: { sha: string; date: string; message: string }; behind: number | null };

const REPO = process.env.UPDATE_REPO || "JNDMNK/Mitarbeitereinteilung";
const WORKFLOW = "docker.yml";
const TTL = 60 * 60 * 1000;

type Cached = { at: number; sha: string; date: string; message: string } | { at: number; error: string };
const g = globalThis as unknown as { updateCache?: Cached; updateCompare?: Map<string, number | null> };

async function gh(path: string): Promise<Response> {
  return fetch(`https://api.github.com/repos/${REPO}${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "mitarbeitereinteilung-update-check" },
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
    g.updateCache = { at: Date.now(), sha: run.head_sha, date: run.updated_at, message: (run.head_commit?.message ?? "").split("\n")[0].slice(0, 140) };
  } catch (err) {
    g.updateCache = { at: Date.now(), error: (err as Error).name === "TimeoutError" ? "Zeitüberschreitung" : (err as Error).message };
  }
  return g.updateCache;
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
  const info = { sha: latest.sha, date: latest.date, message: latest.message };
  if (latest.sha === currentSha) return { state: "current", text: "Aktuell – neueste Version läuft.", checkedAt: latest.at, latest: info };
  const behind = await behindBy(currentSha, latest.sha);
  if (behind === 0) return { state: "current", text: "Aktuell – neueste Version läuft.", checkedAt: latest.at, latest: info };
  return { state: "available", text: behind ? `Update verfügbar (${behind} Änderung${behind === 1 ? "" : "en"} neuer)` : "Update verfügbar", checkedAt: latest.at, latest: info, behind };
}
