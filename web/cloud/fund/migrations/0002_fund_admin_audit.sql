-- The DEV ops route's audit (dev-admin.ts): one row per call, written before the fund's object is called, keyed by
-- the call's request id, so a replayed request is refused by the key.  The row is completed with the answer.
--
-- DEV only for now, as 0001: applying it to PROD needs William's OK for this file.
CREATE TABLE fund_admin_audit (
  request_id TEXT PRIMARY KEY CHECK (length(request_id) = 32),
  at INTEGER NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('createFund', 'setGroup', 'kill', 'inspect', 'closeMonth', 'creditCarry')),
  fund_id TEXT NOT NULL CHECK (length(fund_id) BETWEEN 1 AND 64),
  -- 'started' until the object answers; then 'ok' or the refusal's code ('error' if the call itself failed)
  outcome TEXT NOT NULL DEFAULT 'started' CHECK (length(outcome) BETWEEN 1 AND 64)
);
