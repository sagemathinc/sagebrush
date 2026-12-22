// The differential scenario, shared by both sides: checkpointNow() in flight,
// issue() 300 ms into its interval (web/cloud/lti/test-content.mjs:176-190), then
// the chain and the gate's log.  `observe` keeps only what both runtimes must
// agree on: answers, outcomes and orders, never timings.

export async function scenario({ call, chain, sleep }) {
  await call("testSeam", { checkpoints: "manual" });
  const probe = await call("probe");
  const before = (await chain()).length;
  let checkpointDone = false;
  const cp = call("checkpointNow").then((r) => ((checkpointDone = true), r));
  await sleep(300);
  const during = await call("issue", "assignment", "differential-1");
  const duringAnsweredBeforeCheckpointEnded = !checkpointDone;
  const checkpoint = await cp;
  const rows = (await chain()).slice(before);
  const log = await call("checkpoints", 5);
  const after = await call("issue", "assignment", "differential-2");
  return { probe, during, duringAnsweredBeforeCheckpointEnded, checkpoint, rows, log, after };
}

export function observe(r) {
  const cpRow = r.rows.find((x) => x.kind === "checkpoint");
  return {
    probeOk: r.probe?.ok === true,
    during: { ok: r.during?.ok, status: r.during?.status, code: r.during?.code },
    duringAnsweredBeforeCheckpointEnded: r.duringAnsweredBeforeCheckpointEnded,
    checkpoint: { outcome: r.checkpoint?.outcome, gaps: r.checkpoint?.gaps?.length, sendsInProtected: r.checkpoint?.sends_in_protected },
    chainAfterProbe: r.rows.map((x) => x.kind),
    logNamesChainRow: !!cpRow && r.log?.[0]?.k === cpRow.seq && r.log?.[0]?.nonce === cpRow.nonce,
    afterOk: r.after?.ok === true,
  };
}
