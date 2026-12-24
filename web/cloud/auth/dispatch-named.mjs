// The tests' dispatch (web/miniflare-dispatch.mjs), naming the account as a page does (web/auth-client/request.ts): a
// request for an action that must name one (sensitive.ts names_account) carries the account its session was made for by
// /auth/dev, unless the test names one itself. What a request that names none gets is test-sensitive.mjs's.
import { dispatch as send } from "../../miniflare-dispatch.mjs";

// (node runs these tests and doesn't load sensitive.ts here, so its header and its paths that name an account are said
// again; test-sensitive.mjs, under bun, checks that the two agree)
export const ACCOUNT_HEADER = "x-sagebrush-account";
export const NAMED = [/^\/api\/sync\/v1\/delete$/, /^\/api\/sync\/v1\/grants$/, /^\/api\/sync\/v1\/grants\/[^/]+\/rotate$/, /^\/api\/share\/delete-everything$/];

const SESSION = /(__Host-sb_session=[^;]+)/;
const accounts = new Map(); // a session's cookie -> its account

export async function dispatch(mf, url, init = {}) {
  const path = new URL(typeof url === "string" || url instanceof URL ? url : url.url).pathname, method = init.method ?? "GET";
  if (method === "POST" && NAMED.some((re) => re.test(path))) {
    const headers = new Headers(init.headers), who = accounts.get(SESSION.exec(headers.get("cookie") ?? "")?.[1]);
    if (who && !headers.has(ACCOUNT_HEADER)) headers.set(ACCOUNT_HEADER, who);
    init = { ...init, headers };
  }
  const r = await send(mf, url, init);
  if (path === "/auth/dev" && r.status === 200 && init.body) {
    const made = SESSION.exec(r.headers.getSetCookie().join("; "))?.[1];
    if (made) accounts.set(made, JSON.parse(typeof init.body === "string" ? init.body : Buffer.from(init.body).toString()).account_id);
  }
  return r;
}
