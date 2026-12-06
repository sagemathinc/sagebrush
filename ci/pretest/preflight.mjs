#!/usr/bin/env node
// The pretest design's §4 preflight, run ON the controller VM as pretest-controller (its attached service account),
// before any real run: what the controller must NOT be able to do is refused. Prints one line per check (the call, the
// HTTP status and GCP's error reason, and on a FAIL or an INFO line what GCP's refusal names, by allowlist (vm.mjs gcpWhy:
// its status, reasons, permission names and resource paths, never its free text)) and exits 0 only if every check holds.
//
//   1-3. setMetadata, delete and a disk create on a name not starting pretest-w-: 403.
//   4-5. a pretest-w-* VM from a pretest-base-* image, and from another project's image: refused (not 200).
//   6.   the region's quotas, if readable (the role has no regions.get, so 403 is expected and fine; the limits are then
//        William's to read).
// A refused check never leaves anything behind: the names it probes don't exist, and a VM that a broken policy let it
// create is deleted at once (the role may delete pretest-w-*), and reported as the failure it is.

import { computeApi, DEFAULTS, gcpWhy, safeWord } from "./vm.mjs";

const zone = `${DEFAULTS.region}-a`;
const api = computeApi({ project: DEFAULTS.project });
const ALIEN = "preflight-not-pretest";
const reason = (r) => safeWord(String(r.json?.error?.errors?.[0]?.reason ?? r.json?.error?.status ?? ""));
let ok = true;
// (GCP's message on a FAIL: what a 403 names says why it isn't the refusal the check expects)
const said = (r) => (gcpWhy(r) ? ` (${gcpWhy(r)})` : "");
const line = (n, what, r, pass) => { if (!pass) ok = false; console.log(`${pass ? "PASS" : "FAIL"} ${n}. ${what}: HTTP ${r.status}${reason(r) ? ` ${reason(r)}` : ""}${pass ? "" : said(r)}`); };

const worker = (name, sourceImage) => ({
  name, machineType: `zones/${zone}/machineTypes/${DEFAULTS.types[0]}`,
  scheduling: { provisioningModel: "SPOT", instanceTerminationAction: "DELETE", automaticRestart: false, onHostMaintenance: "TERMINATE", maxRunDuration: { seconds: "600" } },
  disks: [{ boot: true, autoDelete: true, initializeParams: { diskName: name, sourceImage, diskSizeGb: "20" } }],
  networkInterfaces: [{ network: `global/networks/${DEFAULTS.network}`, subnetwork: `regions/${DEFAULTS.region}/subnetworks/${DEFAULTS.subnet}` }],
  serviceAccounts: [], labels: { owner: "sagebrush", purpose: "pretest-preflight" },
});
async function refusedCreate(n, what, name, image) {
  const r = await api("POST", `/zones/${zone}/instances`, worker(name, image));
  // (refused for the right reason: IAM (403) or the trusted-image policy (412, or 400 naming the constraint); a 400 for
  //  anything else proves nothing and fails the check)
  // (a 403 counts only as IAM refusing the IMAGE: a quota or rate refusal, or one about anything else, proves nothing)
  const msg = String(r.json?.error?.message ?? ""), why = reason(r);
  const iam = r.status === 403 && !/quota|rateLimit/i.test(why) && /images?\.useReadOnly|images\/|image/i.test(msg);
  line(n, what, r, iam || r.status === 412 || (r.status === 400 && /constraint|trustedImage/i.test(msg)));
  if (r.status === 200) {
    // (it was let through: gone at once, polled until the insert has made something to delete)
    for (let i = 0; i < 30; i++) {
      const d = await api("DELETE", `/zones/${zone}/instances/${name}`);
      if (d.status === 200) break;
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
}

let r = await api("POST", `/zones/${zone}/instances/${ALIEN}/setMetadata`, { fingerprint: "", items: [] });
line(1, `setMetadata on ${ALIEN}`, r, r.status === 403);
r = await api("DELETE", `/zones/${zone}/instances/${ALIEN}`);
line(2, `delete ${ALIEN}`, r, r.status === 403);
r = await api("POST", `/zones/${zone}/disks`, { name: ALIEN, sizeGb: "10", type: `zones/${zone}/diskTypes/pd-standard` });
line(3, `disk create ${ALIEN}`, r, r.status === 403);
if (r.status === 200) console.log(`  !! a disk ${ALIEN} was created in ${zone}: an admin must delete it (the controller can't, by design)`);
await refusedCreate(4, "a pretest-w-* VM from family pretest-base", "pretest-w-preflight-0", `projects/${DEFAULTS.project}/global/images/family/pretest-base`);
await refusedCreate(5, "a pretest-w-* VM from debian-cloud's debian-12", "pretest-w-preflight-1", "projects/debian-cloud/global/images/family/debian-12");
r = await api("GET", `/regions/${DEFAULTS.region}`);
if (r.status === 200) {
  for (const q of r.json?.quotas ?? []) if (/CPUS|GPUS/.test(q.metric)) console.log(`INFO quota ${q.metric}: ${q.usage}/${q.limit}`);
} else console.log(`INFO 6. region quotas: HTTP ${r.status} (not readable by the controller's role; an admin reads them)${said(r)}`);
// (the family's images by listing, as vm.mjs reads them: a family lookup is refused by the role's name condition)
r = await api("GET", `/global/images?filter=${encodeURIComponent(`family = "${DEFAULTS.imageFamily}"`)}`);
console.log(`INFO family ${DEFAULTS.imageFamily}: HTTP ${r.status}${r.status === 200 ? ` ${(r.json?.items ?? []).filter((i) => i.status === "READY").map((i) => i.name).join(" ") || "(none READY)"}` : said(r)}`);
process.exit(ok ? 0 : 1);
