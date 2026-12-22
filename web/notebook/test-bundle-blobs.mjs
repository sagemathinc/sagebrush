// ci: web-runner order=414
// Which files' bytes a portable bundle carries (web/notebook/bundle-blobs.mjs): only the versions a run of the same
// session read, never by path (William's B-feedback, Nov 1; the correctness review's R1 on #445). Plain data in, no page: these rows
// were [U1]-[U5] of web/test-replay.mjs, a Chromium suite, moved out word for word (the browser-tests audit, Wave 1).
//   node web/notebook/test-bundle-blobs.mjs
import { bundleHashes } from "./bundle-blobs.mjs";

let failures = 0, count = 0;
const ok = (c, msg) => { count++; console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
const J = JSON.stringify;

// Two sessions' start-up files, and the page's later puts ("file" records): each put has the token a run's reads name.
const S = [{ id: "s1", files: [["/data.txt", "h1"], ["/secret.txt", "h2"]] }, { id: "s2", files: [["/data.txt", "h1b"]] }];
const F = [
  { sid: "s1", path: "/late.txt", hash: "h3", tok: "f:a" }, { sid: "s1", path: "/unread.txt", hash: "h4", tok: "f:b" }, { sid: "s2", path: "/late.txt", hash: "h5", tok: "f:c" },
  { sid: "s1", path: "/late.txt", hash: null, tok: "f:d" }, { sid: "s1", path: "/data.txt", hash: "h6", tok: "f:e" }, { sid: "s1", path: "/old.txt", hash: "h7" },
];
const got = (runs) => J([...bundleHashes(S, runs, F)].sort());

const u1 = got([{ sid: "s1", reads: ["s:/data.txt", "f:a"] }, { sid: "s2", reads: [] }, { sid: "s3", reads: ["s:/data.txt"] }]);
ok(u1 === J(["h1", "h3"]), "[U1] bundle files: the versions its runs read (a session's file, a put), never an unread one, one another session read, a later unread version of a read path (h6), nor a record without a tok: " + u1);
ok(got([{ sid: "s2", foreign: true, at: null, reads: ["s:/data.txt"] }]) === J(["h1b"]), "[U2] …a foreign run's reads count (a resume reruns it)");
ok(got([{ sid: "s1" }, { sid: "s2", code: "x" }]) === "[]", "[U3] …a journal from before reads were kept: no files at all");
ok(got([{ sid: "s1", reads: ["f:e"] }]) === J(["h6"]), "[U4] …a replacement read, the version it replaced not: only the replacement's (time order)");
ok(got([{ sid: "s1", reads: ["/data.txt", "data.txt"] }]) === "[]", "[U5] …a path is no version: reads by path carry nothing");
// (a session's file with no hash, not in this browser as it started, read by a run: nothing goes in, never a null;
// this row pins the null-hash guard)
const nullHash = J([...bundleHashes([{ id: "s1", files: [["/gone.txt", null], ["/data.txt", "h1"]] }], [{ sid: "s1", reads: ["s:/gone.txt", "s:/data.txt"] }], [])].sort());
ok(nullHash === J(["h1"]), "[U6] …a session file with no hash carries nothing (no null), its read neighbour still does: " + nullHash);

console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
