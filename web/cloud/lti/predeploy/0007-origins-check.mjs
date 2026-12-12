// reads `wrangler d1 execute ... --json` output on stdin; lists rows whose stored origins differ from the URL parser's,
// or whose token endpoint or audience is not in the parser's own form
let s = ""; for await (const c of process.stdin) s += c;
const rows = JSON.parse(s).flatMap((x) => x.results);
const canon = (a) => { try { const u = new URL(a); return a === u.href || (a === u.origin && u.pathname === "/" && u.search === ""); } catch { return false; } };
const origin = (a) => { try { return new URL(a).origin; } catch { return null; } };
for (const r of rows) {
  const p = JSON.parse(r.policy), aud = p.token_aud ?? p.token_endpoint;
  if (origin(aud) !== r.aud_origin || origin(p.token_endpoint) !== r.te_origin) console.log("origin differs: staff edit needed", r.rid);
  else if (!canon(p.token_endpoint) || (p.token_aud !== undefined && !canon(p.token_aud))) console.log("not in the parser's form: staff edit needed", r.rid);
}
console.log(`${rows.length} rows checked`);
