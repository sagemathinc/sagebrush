#!/usr/bin/env node
// The trial of deleting an account on DEV: delete-trial.mjs's story with the three accounts whose sessions dev-trial-session.mjs
// left in SESSIONS. It has no secret, and refuses to run with DEV's sign-in token beside it. The log is public (delete-trial.mjs `forLog`).
//   SESSIONS=FILE CHROME=google-chrome node web/cloud/sync/dev-delete-trial.mjs
import { appendFileSync, readFileSync } from "node:fs";
import { run } from "./delete-trial.mjs";
import { device } from "./trial-browser.mjs";

if (process.env.DEV_AUTH_TOKEN !== undefined) { console.error("not with DEV's sign-in token"); process.exit(2); }
const s = JSON.parse(readFileSync(process.env.SESSIONS, "utf8"));
delete process.env.SESSIONS;
if (s.site !== "https://dev.sagebrush.space") { console.error("DEV only"); process.exit(2); }
// (said before an account is closed, the step's output: the job after this one asks for each of these only)
let done = "";
const closed = (name) => { done += name; if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `closed=${done}\n`); };
const r = await run({ site: s.site, page: "/", ids: s.ids, sessions: s.sessions, until: s.until, device, closed });
process.exit(r.bad.length ? 1 : 0);
