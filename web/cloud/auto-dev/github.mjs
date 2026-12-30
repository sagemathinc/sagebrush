// A minimal GitHub REST client for the automatic bump and deploy (plan-auto-dev-deploy r2/r3), with the reads a review's
// N3 asks for: every list is read page by page (100 a page), and a list that isn't read to its end says so
// (complete: false), so the caller waits rather than decides on part of it.
//   const gh = makeGitHub({ token, fetch })
//   await gh.get(path) -> data;  await gh.send(method, path, body) -> { status, data }
//   await gh.list(path, key, { maxPages, stop, toEmpty }) -> { items, complete }
// path: "/repos/..." with its query; key: the array's field in a paged answer (workflow_runs, jobs, ...), or null
// for an answer that is itself an array; stop(item): read no further once it's true for an item (that item kept);
// toEmpty: the end is a page with nothing in it, not one shorter than 100 (GitHub may answer fewer before the end).
// The token goes only into the Authorization header; nothing here prints it.
export function makeGitHub({ token, fetch = globalThis.fetch, api = "https://api.github.com" }) {
  async function send(method, path, body) {
    if (!path.startsWith("/")) throw new Error(`not an API path: ${path}`);
    const headers = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "sagebrush-auto-dev" };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const r = await fetch(api + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: r.status, data };
  }
  async function get(path) {
    const { status, data } = await send("GET", path);
    if (status !== 200) throw new Error(`GET ${path.split("?")[0]}: ${status}${data?.message ? ` (${data.message})` : ""}`);
    return data;
  }
  // pageSize defaults to 100; a smaller size is for paths GitHub answers with a 502 at 100 (the jobs of a re-run ci run:
  // see where this is called), the same reason scripts/flake-quarantine.mjs reads 30 at a time. The end-of-pages test
  // goes by pageSize, so a last page shorter than it ends the walk.
  async function list(path, key, { maxPages = 10, stop, toEmpty = false, pageSize = 100 } = {}) {
    const items = [];
    let total = null;
    for (let page = 1; page <= maxPages; page++) {
      const data = await get(`${path}${path.includes("?") ? "&" : "?"}per_page=${pageSize}&page=${page}`);
      const got = key ? data?.[key] : data;
      if (!Array.isArray(got)) throw new Error(`GET ${path.split("?")[0]}: no ${key ?? "array"} in the answer`);
      if (key && Number.isSafeInteger(data.total_count)) total = data.total_count;
      for (const x of got) {
        items.push(x);
        if (stop?.(x)) return { items, complete: true };
      }
      if (toEmpty ? !got.length : got.length < pageSize || (total !== null && items.length >= total)) return { items, complete: total === null || items.length >= total };
    }
    return { items, complete: false };
  }
  return { send, get, list };
}
