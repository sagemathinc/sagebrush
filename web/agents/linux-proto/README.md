# The /linux "agents in your browser" prototype: the in-tab client (DRAFT, not served in production)

Claude Code and Codex run, unmodified, in Linux in the browser tab (unkernel). They drive the Agents page through its localhost-only LINUX_PROTO hook (PR #16907).

- `public/client.mjs`: the in-tab client.
  - Boots unkernel.
  - Installs the pinned CLIs (from this site, checksum-checked in the guest).
  - Runs Claude Code (stream-json) and Codex (`codex app-server`: turn/start, turn/steer, turn/interrupt), one long-lived process per chat.
  - Serves Sagebrush's MCP tools to them (workspace_*, run_notebook, run_file, latex_build), credited to agent:claude-in-browser or agent:codex-in-browser.
- `public/stub-claude.sh`, `public/stub-codex.sh`: the end-to-end test's stand-ins for the CLIs (no model).
- `server.mjs`: the localhost dev server (localhost only; the relay's proto key is read from a file, never printed).
- `test-e2e.mjs`: headless Chromium, both agents, the stubs. Run it as `SITE=<web/dist> CHROME=chromium [AGENT=codex] node test-e2e.mjs`.
- `security-probes/`: the fake-model harnesses behind the option-(a) evidence (sandbox settings vs credential reads, config escapes, write-deny set, loopback) and the long-context timing. They use FAKE keys only.

This is a draft. The production shape is M3 (the client as the in-tab adapter) and M4 (the guest in an iframe on its own origin, one MessagePort), per sagebrush-coord's linux-default-plan.
