// The site's /deploys.json (format sagebrush-deploys-1, read by web/deploys.ts), from the share database's tables
// site_deploys and change_notes (web/share/migrations/0023_site_changes.sql), which the deploy workflow fills
// (web/cloud/deploy/site-changes.mjs).  Read-only, and public: only what the tables hold for the page is in it.
//
//   deploysFile(db, brief)       -> the file's object: the newest 100 deploys; brief: without their pull requests, for
//                                   the pages' stamp, which only needs when its build was deployed
//   handleDeploys(request, db)   -> GET or HEAD /deploys.json (?brief=1), or null for any other request
//
// Without a database, or a deploy in it, the answer is a 404, as when there was no such file, and a 503 when the database
// can't answer (it isn't migrated yet, say): the page then says that the list isn't available, and the stamp shows no time.

// (what this needs of a D1 binding; stated here, since the core imports nothing of the servers')
interface D1Reads { prepare(sql: string): { bind(...v: unknown[]): { all<T>(): Promise<{ results: T[] }> } } }

// (a day that isn't in the calendar, Feb 30 say, is parsed as another)
const isDate = (s: string): boolean => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 19) === s.slice(0, 19);
const MAX = 100, KEEP_MS = 60_000;
const RUN = "https://github.com/sagemathinc/sagebrush/actions/runs/", PULL = "https://github.com/sagemathinc/sagebrush/pull/";

interface DeployRow { run_id: string; env: string; at_ms: number; core: string; previous_core: string | null; n: number; prs: string }
interface NoteRow { number: number; headline: string; summary: string; tags: string; audience: string }

export async function deploysFile(db: D1Reads, brief = false): Promise<{ format: string; deploys: unknown[] } | null> {
  const rows = (await db.prepare("SELECT run_id, env, at_ms, core, previous_core, n, prs FROM site_deploys ORDER BY at_ms DESC, n DESC LIMIT ?1").bind(MAX).all<DeployRow>()).results;
  if (!rows.length) return null;
  const notes = new Map<number, NoteRow>();
  if (!brief) {
    const q = "SELECT number, headline, summary, tags, audience FROM change_notes WHERE number IN (SELECT CASE WHEN p.type = 'object' THEN json_extract(p.value, '$.number') END FROM (SELECT prs FROM site_deploys ORDER BY at_ms DESC, n DESC LIMIT ?1) d, json_each(d.prs) p)";
    for (const r of (await db.prepare(q).bind(MAX).all<NoteRow>()).results) notes.set(r.number, r);
  }
  return {
    format: "sagebrush-deploys-1",
    // (a row that can't be read is left out, not the whole list)
    deploys: rows.flatMap((r) => {
      try {
        return [{
          at: new Date(r.at_ms).toISOString(), env: r.env, core: r.core, previous_core: r.previous_core, n: r.n, run: RUN + r.run_id,
          prs: brief ? [] : (JSON.parse(r.prs) as { number: number; merged_at: string }[]).map((p) => {
            if (!Number.isSafeInteger(p.number) || p.number < 1 || typeof p.merged_at !== "string" || !isDate(p.merged_at)) throw new Error("not a pull request");
            const c = notes.get(p.number);
            return { number: p.number, url: PULL + p.number, merged_at: p.merged_at, ...(c ? { headline: c.headline, summary: c.summary, tags: JSON.parse(c.tags), audience: c.audience } : {}) };
          }),
        }];
      } catch { return []; }
    }),
  };
}

// (each answer kept a minute in this isolate, per database: every page of the site asks for the stamp's.  Only a finished
// answer is kept, never a query under way: a Worker may drop one request's I/O, and another would wait on it for ever)
const kept = new WeakMap<object, Map<boolean, { until: number; text: string | null }>>();
async function body(db: D1Reads, brief: boolean, now: number): Promise<string | null> {
  const have = kept.get(db)?.get(brief);
  if (have && now < have.until) return have.text;
  const file = await deploysFile(db, brief), text = file ? JSON.stringify(file) : null;
  if (!kept.has(db)) kept.set(db, new Map());
  kept.get(db)!.set(brief, { until: now + KEEP_MS, text });
  return text;
}

export async function handleDeploys(request: Request, db: D1Reads | undefined, now: number = Date.now()): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/deploys.json" || (request.method !== "GET" && request.method !== "HEAD")) return null;
  let text: string | null = null, failed = false;
  try { text = db ? await body(db, url.searchParams.get("brief") === "1", now) : null; } catch { failed = true; }
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (text === null) return new Response(request.method === "HEAD" ? null : '{"error":"There is no list of deploys."}', { status: failed ? 503 : 404, headers });
  return new Response(request.method === "HEAD" ? null : text, { status: 200, headers });
}
