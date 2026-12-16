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
- `provision.mjs`: fetches what the server serves that isn't in the repo, each from its publisher and checked before it's kept:
  - unkernel's Debian image (unkernel's own `fetchDistro`, into `~/.cache/unkernel/v<version>/`);
  - Claude Code and Codex for linux-arm64, into `public/agents/` (sha256 from `public/agents/manifest.json`, sha512 from `client.mjs`'s pin).
- `security-probes/`: the fake-model harnesses behind the option-(a) evidence (sandbox settings vs credential reads, config escapes, write-deny set, loopback) and the long-context timing. They use FAKE keys only.

## Running it

From this folder, with the site built (`bun web/build.ts` at the repo root):

```
npm install
npm run provision     # once: the image and both CLIs (about 330 MB), checked; later runs only re-check them
npm start             # http://localhost:41959/agents/ (SITE=<web/dist> to serve another build)
```

This is a draft. The production shape is M3 (the client as the in-tab adapter) and M4 (the guest in an iframe on its own origin, one MessagePort), per sagebrush-coord's linux-default-plan.
