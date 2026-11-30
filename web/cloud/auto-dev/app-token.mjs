// An installation token for the bump App, minted inside the one step that uses it (plan-auto-dev-deploy r2 §2):
// a JWT (RS256) from BUMP_APP_ID and BUMP_APP_KEY, then a token limited to this repository and to exactly the
// permissions the bump needs.  The key and the token are never printed; the caller (bump.mjs) masks the token with
// ::add-mask:: as soon as it has it.
//   appToken({ appId, key, owner, repo, fetch, now }) -> token
import { createSign } from "node:crypto";

export const PERMISSIONS = { contents: "write", pull_requests: "write", actions: "read" };
const b64u = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");

export function jwt({ appId, key, now = () => Date.now() }) {
  if (!/^[0-9]+$/.test(String(appId))) throw new Error("BUMP_APP_ID isn't a number");
  const t = Math.floor(now() / 1000);
  const head = b64u({ alg: "RS256", typ: "JWT" }), body = b64u({ iat: t - 60, exp: t + 540, iss: String(appId) });
  const s = createSign("RSA-SHA256");
  s.update(`${head}.${body}`);
  return `${head}.${body}.${s.sign(key).toString("base64url")}`;
}

export async function appToken({ appId, key, owner, repo, fetch = globalThis.fetch, now }) {
  const j = jwt({ appId, key, now });
  const h = { accept: "application/vnd.github+json", authorization: `Bearer ${j}`, "x-github-api-version": "2022-11-28", "user-agent": "sagebrush-auto-dev" };
  const inst = await fetch(`https://api.github.com/repos/${owner}/${repo}/installation`, { headers: h });
  if (inst.status !== 200) throw new Error(`the App isn't installed on ${owner}/${repo} (${inst.status})`);
  const { id } = await inst.json();
  const r = await fetch(`https://api.github.com/app/installations/${id}/access_tokens`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ repositories: [repo], permissions: PERMISSIONS }) });
  if (r.status !== 201) throw new Error(`no installation token (${r.status})`);
  const { token } = await r.json();
  if (typeof token !== "string" || token.length < 20) throw new Error("no installation token in the answer");
  return token;
}
