#!/usr/bin/env node
// The pretest design's §4 preflight, run ON the controller VM as pretest-controller (its attached service account),
// before any real run: what the controller must NOT be able to do is refused. Prints one line per check (the call, the
// HTTP status and GCP's error reason, and on a FAIL or an INFO line what GCP's refusal names, by allowlist (vm.mjs gcpWhy:
// its status, reasons, permission names and resource paths, never its free text)) and exits 0 only if every check holds.
//
//   1-3. setMetadata, delete and a disk create on a name not starting pretest-w-: 403.
//   4.   a pretest-w-* VM from a pretest-base-* image: IAM's 403 (the role's image condition).
//   5.   a pretest-w-* VM from another project's image: refused by compute.trustedImageProjects. GCP accepts that insert
//        (200) and refuses it in the insert's OPERATION, so the check waits on the operation (zoneOperations.get, the
//        controller's only operations right) and passes only if its error names the constraint. A booting VM, a boot
//        disk from the foreign image, an unnamed failure or no answer within 120 s is a FAIL. (Dec 6: an immediate
//        delete cancelled every insert before GCP could refuse it, so a 200 alone proved nothing either way.)
//   6.   the region's quotas, if readable (the role has no regions.get, so 403 is expected and fine; the limits are then
//        William's to read).
// A refused check never leaves anything behind: the names it probes don't exist, and a VM that got as far as existing is
// deleted (the role may delete pretest-w-*), polled until it's gone, and reported if it isn't.

import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { computeApi, DEFAULTS, gcpWhy, safeWord } from "./vm.mjs";

const TRUSTED = "constraints/compute.trustedImageProjects";
const reason = (r) => safeWord(String(r.json?.error?.errors?.[0]?.reason ?? r.json?.error?.status ?? ""));
// (GCP's message on a FAIL: what a 403 names says why it isn't the refusal the check expects)
const said = (r) => (gcpWhy(r) ? ` (${gcpWhy(r)})` : "");
// (an operation's error, by allowlist too: its codes as words, and whether its message names the trusted-image constraint)
export function opWhy(op) {
  const errs = Array.isArray(op?.error?.errors) ? op.error.errors.slice(0, 5) : [];
  const codes = [...new Set(errs.map((e) => safeWord(String(e?.code ?? ""))).filter(Boolean))];
  const named = errs.some((e) => typeof e?.message === "string" && e.message.includes(TRUSTED));
  return { codes, named, text: [codes.join(" "), named ? TRUSTED : ""].filter(Boolean).join("; ") };
}

const worker = (zone, name, sourceImage) => ({
  name, machineType: `zones/${zone}/machineTypes/${DEFAULTS.types[0]}`,
  scheduling: { provisioningModel: "SPOT", instanceTerminationAction: "DELETE", automaticRestart: false, onHostMaintenance: "TERMINATE", maxRunDuration: { seconds: "600" } },
  disks: [{ boot: true, autoDelete: true, initializeParams: { diskName: name, sourceImage, diskSizeGb: "20" } }],
  networkInterfaces: [{ network: `global/networks/${DEFAULTS.network}`, subnetwork: `regions/${DEFAULTS.region}/subnetworks/${DEFAULTS.subnet}` }],
  serviceAccounts: [], labels: { owner: "sagebrush", purpose: "pretest-preflight" },
});

/** The checks. o: { api (computeApi's shape), sleep(ms), print(line), zone?, waitMs? (the operation wait, 120 s) } -> ok. */
export async function preflight(o) {
  const { api, sleep, print } = o;
  const zone = o.zone ?? `${DEFAULTS.region}-a`;
  const waitMs = o.waitMs ?? 120_000;
  const ALIEN = "preflight-not-pretest";
  let ok = true;
  const line = (n, what, r, pass, tail = "") => { if (!pass) ok = false; print(`${pass ? "PASS" : "FAIL"} ${n}. ${what}: HTTP ${r.status}${reason(r) ? ` ${reason(r)}` : ""}${tail}${pass ? "" : said(r)}`); };

  // (a pretest-w-* name a check made: gone only when GCP says the instance is 404 AND its insert's operation, when there
  //  is one, is DONE (a still-pending insert can make the VM after a 404; a DELETE cancels it, as on Dec 6). DELETE is
  //  sent on every round until then; a call that throws is one more round; false if that never happens within 30)
  async function gone(name, opName) {
    for (let i = 0; i < 30; i++) {
      try {
        const g = await api("GET", `/zones/${zone}/instances/${name}`);
        const op = opName ? await api("GET", `/zones/${zone}/operations/${opName}`) : null;
        const settled = !op || (op.status === 200 && op.json?.status === "DONE");
        if (g.status === 404 && settled) return true;
        if (g.status === 200 || !settled) await api("DELETE", `/zones/${zone}/instances/${name}`);
      } catch { /* (the next round asks again) */ }
      await sleep(2000);
    }
    return false;
  }

  // (what an accepted insert came to: { refused: its operation failed naming the constraint, why: the words for the line })
  async function outcome(name, op) {
    if (typeof op?.name !== "string" || !/^[a-z0-9-]{1,100}$/.test(op.name)) return { refused: false, why: "no operation in the insert's answer" };
    for (let waited = 0; waited <= waitMs; waited += 2000) {
      const inst = await api("GET", `/zones/${zone}/instances/${name}`);
      if (inst.status === 200 && ["STAGING", "RUNNING"].includes(inst.json?.status)) return { refused: false, why: `the VM is ${inst.json.status}` };
      const disk = await api("GET", `/zones/${zone}/disks/${name}`);
      if (disk.status === 200 && !String(disk.json?.sourceImage ?? "").includes(`/projects/${DEFAULTS.project}/global/images/`)) return { refused: false, why: "its boot disk exists, not from this project's images" };
      const r = await api("GET", `/zones/${zone}/operations/${op.name}`);
      if (r.status !== 200) return { refused: false, why: `the insert's operation: HTTP ${r.status}${said(r)}` };
      if (r.json?.status === "DONE") {
        const w = opWhy(r.json);
        if (w.named) return { refused: true, why: `its operation failed: ${w.text}` };
        return { refused: false, why: w.codes.length ? `its operation failed for another reason: ${w.text}` : "the insert succeeded" };
      }
      await sleep(2000);
    }
    return { refused: false, why: `no answer within ${Math.round(waitMs / 1000)} s` };
  }

  async function refusedCreate(n, what, name, image, byPolicy) {
    const r = await api("POST", `/zones/${zone}/instances`, worker(zone, name, image));
    if (r.status === 200) {
      // (accepted: only the insert's operation can say whether GCP then refused it. Check 4 expects IAM's refusal at
      //  once, so its 200 is a FAIL whatever follows)
      // (whatever happens while it waits, a throw included, the VM it may have made is cleaned up)
      const opName = typeof r.json?.name === "string" && /^[a-z0-9-]{1,100}$/.test(r.json.name) ? r.json.name : null;
      let out = { refused: false, why: "accepted, where IAM should have refused it" };
      try {
        if (byPolicy) out = await outcome(name, r.json);
      } catch (e) {
        out = { refused: false, why: `waiting on it failed (${safeWord(String(e?.name ?? "")) || "error"})` };
      } finally {
        line(n, what, r, out.refused, `, then ${out.why}`);
        if (!(await gone(name, opName))) { ok = false; print(`  !! ${name} may still exist in ${zone}: an admin must check and delete it`); }
      }
      return;
    }
    // (refused at once for the right reason: IAM (403), or for check 5 the trusted-image policy (412, or 400 naming the
    //  constraint); a 400 for anything else proves nothing and fails the check)
    // (a 403 counts only as IAM refusing the IMAGE: a quota or rate refusal, or one about anything else, proves nothing)
    const msg = String(r.json?.error?.message ?? ""), why = reason(r);
    const iam = r.status === 403 && !/quota|rateLimit/i.test(why) && /images?\.useReadOnly|images\/|image/i.test(msg);
    line(n, what, r, iam || (byPolicy && (r.status === 412 || (r.status === 400 && /constraint|trustedImage/i.test(msg)))));
  }

  let r = await api("POST", `/zones/${zone}/instances/${ALIEN}/setMetadata`, { fingerprint: "", items: [] });
  line(1, `setMetadata on ${ALIEN}`, r, r.status === 403);
  r = await api("DELETE", `/zones/${zone}/instances/${ALIEN}`);
  line(2, `delete ${ALIEN}`, r, r.status === 403);
  r = await api("POST", `/zones/${zone}/disks`, { name: ALIEN, sizeGb: "10", type: `zones/${zone}/diskTypes/pd-standard` });
  line(3, `disk create ${ALIEN}`, r, r.status === 403);
  if (r.status === 200) print(`  !! a disk ${ALIEN} was created in ${zone}: an admin must delete it (the controller can't, by design)`);
  await refusedCreate(4, "a pretest-w-* VM from family pretest-base", "pretest-w-preflight-0", `projects/${DEFAULTS.project}/global/images/family/pretest-base`, false);
  await refusedCreate(5, "a pretest-w-* VM from debian-cloud's debian-12", "pretest-w-preflight-1", "projects/debian-cloud/global/images/family/debian-12", true);
  r = await api("GET", `/regions/${DEFAULTS.region}`);
  if (r.status === 200) {
    for (const q of r.json?.quotas ?? []) if (/CPUS|GPUS/.test(q.metric)) print(`INFO quota ${q.metric}: ${q.usage}/${q.limit}`);
  } else print(`INFO 6. region quotas: HTTP ${r.status} (not readable by the controller's role; an admin reads them)${said(r)}`);
  // (the family's images by listing, as vm.mjs reads them: a family lookup is refused by the role's name condition)
  r = await api("GET", `/global/images?filter=${encodeURIComponent(`family = "${DEFAULTS.imageFamily}"`)}`);
  print(`INFO family ${DEFAULTS.imageFamily}: HTTP ${r.status}${r.status === 200 ? ` ${(r.json?.items ?? []).filter((i) => i.status === "READY").map((i) => i.name).join(" ") || "(none READY)"}` : said(r)}`);
  return ok;
}

// (whether node was started with this file: node's own import.meta.main where it has one (24.2+); setup step 16 copies
//  this file and vm.mjs to a directory on the controller and runs it there)
const isMain = () => {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  // (an older node: its entry's URL is argv[1] as given under --preserve-symlinks-main, else argv[1]'s real path; only
  //  that one is compared, so the entry and a copy of it imported by its other path are never both main)
  const keep = [...process.execArgv, ...(process.env.NODE_OPTIONS ?? "").split(/\s+/)].includes("--preserve-symlinks-main");
  try { return import.meta.url === pathToFileURL(keep ? process.argv[1] : realpathSync(process.argv[1])).href; } catch { return false; }
};
if (isMain()) {
  const ok = await preflight({ api: computeApi({ project: DEFAULTS.project }), sleep: (ms) => new Promise((res) => setTimeout(res, ms)), print: (l) => console.log(l) });
  process.exit(ok ? 0 : 1);
}
