// The DEV deploy records (plan-auto-dev-deploy r2 §1.4, §4; r3): GitHub deployments in the environment `dev-site`,
// which no job runs in, so GitHub never adds its own.  Each carries its payload (cloud, core, engine,
// migrations_applied, run_id, the artifact's MANIFEST sha256; seed: true for the hand-recorded first one; reason for
// a stop) and one status: success (deployed, or the seed) or failure (a stop or a failed deploy, recorded once).
//   readRecords(gh, repo) -> { records, complete }   (newest first; each { id, cloud, core, state, seed, ... })
//   writeRecord(gh, repo, { ref, payload, state, description, logUrl }) -> id
export const ENV = "dev-site";
// (PROD's records, written by cloud-prod.yml: the same shape, their own environment name)
export const ENVS = ["dev-site", "prod-site"];

export async function readRecords(gh, repo, { maxPages = 2, env = ENV } = {}) {
  if (!ENVS.includes(env)) throw new Error(`records are kept in ${ENVS.join(" or ")}, not ${env}`);
  const { items, complete } = await gh.list(`/repos/${repo}/deployments?environment=${env}`, null, { maxPages });
  const records = [];
  for (const d of items) {
    const st = await gh.get(`/repos/${repo}/deployments/${d.id}/statuses?per_page=1`);
    const p = d.payload && typeof d.payload === "object" ? d.payload : {};
    // (the authoritative fields last: a payload never overrides the status, the id or the creator)
    records.push({ ...p, id: d.id, created_at: d.created_at, creator: d.creator?.login, state: st?.[0]?.state ?? "none" });
  }
  return { records, complete };
}

export async function writeRecord(gh, repo, { ref, payload, state, description, logUrl, env = ENV }) {
  if (!ENVS.includes(env)) throw new Error(`records are kept in ${ENVS.join(" or ")}, not ${env}`);
  if (!["success", "failure"].includes(state)) throw new Error(`a record's state is success or failure, not ${state}`);
  const d = await gh.send("POST", `/repos/${repo}/deployments`, { ref, environment: env, auto_merge: false, required_contexts: [], payload, transient_environment: false, production_environment: false, description: String(description).slice(0, 140) });
  if (d.status !== 201) throw new Error(`no deployment record (${d.status})`);
  const s = await gh.send("POST", `/repos/${repo}/deployments/${d.data.id}/statuses`, { state, description: String(description).slice(0, 140), log_url: logUrl });
  if (s.status !== 201) throw new Error(`no status on record ${d.data.id} (${s.status})`);
  return d.data.id;
}
