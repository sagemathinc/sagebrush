-- The agents bound to a host, for the lease service's per-host budget (sagebrush-agent #212: 120 + 1 x the host's
-- granted agents a minute). Without it the count scans every fleet's agents on each lease request.
-- (0008, after the grant-ack migration 0007 on its own branch: they're independent and apply in either order.)
CREATE INDEX IF NOT EXISTS fleet_agents_by_host ON fleet_agents (fleet, host) WHERE revoked = 0;
