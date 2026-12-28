#!/usr/bin/env bun
// The trial of deleting an account on DEV: delete-trial.mjs's story with the three accounts whose sessions dev-trial-session.mjs
// left in SESSIONS. It has no secret, and refuses to run with DEV's sign-in token beside it. The log is public (delete-trial.mjs `forLog`).
//   SESSIONS=FILE CHROME=google-chrome bun web/cloud/sync/dev-delete-trial.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { device } from "../../workspace/cloud-devices.mjs";
import { run } from "./delete-trial.mjs";

if (process.env.DEV_AUTH_TOKEN !== undefined) { console.error("not with DEV's sign-in token"); process.exit(2); }
const file = process.env.SESSIONS, s = JSON.parse(readFileSync(file, "utf8"));
delete process.env.SESSIONS;
if (s.site !== "https://dev.sagebrush.space") { console.error("DEV only"); process.exit(2); }
// (said before an account is closed: `refused` asks for each of these only)
const closed = (name) => { s.closed.push(name); writeFileSync(file, JSON.stringify(s), { mode: 0o600 }); };
const r = await run({ site: s.site, page: "/", ids: s.ids, sessions: s.sessions, until: s.until, device, closed });
process.exit(r.bad.length ? 1 : 0);
