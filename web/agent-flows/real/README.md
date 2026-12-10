# Real-model release scenarios

The cases in `../cases/` run every agent path with a scripted model. These scripts run the same paths with a **real model**: real Claude Code signed in on the machine, against a real site (DEV by default). They are `ci: none`. They run nightly on a lane VM and before every release that touches an agent path. A scripted model can't catch what a real one does differently, for example the tool-call id that Claude Code doesn't pass to an in-process server (found Dec 10 2026).

| Path | Script | What passes |
|---|---|---|
| MCP: Claude Code + sagebrush-mcp (PyPI) drives the site | `mcp-dev-smoke.mjs` | link → Connect → Allow → a notebook made and run → the person sees the output → the agent's answer has it; timings recorded |
| Task mode: sagebrush-agent (the published tgz, by npx) + the Agents page | `task-dev-smoke.mjs` | link → Connect → Allow (tasks ticked) → the task typed in the message box → Task… → proposal → its diff → Ask for changes → round 2 with the change → Merge; the propose step finished; timings recorded |

Each script prints one JSON line (model, origin, timings, tools, cost) after its checks, for the nightly log.

```sh
CLAUDE_CONFIG_DIR=<a signed-in config> CLAUDE=<claude> MCP=<venv>/bin/sagebrush-mcp CDP=<chrome debug port> node web/agent-flows/real/mcp-dev-smoke.mjs
```

The Chrome is the person's: already running, with `--remote-debugging-port`. On a headless VM it also needs `--disable-features=LocalNetworkAccessChecks` (the page reaches the agent on loopback; a person clicks Allow there instead).
