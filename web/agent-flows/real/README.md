# Real-model release scenarios

The cases in `../cases/` run every agent path with a scripted model. These scripts run the same paths with a **real model**: real Claude Code signed in on the machine, against a real site (DEV by default). They are `ci: none`. They run nightly on a lane VM (Linux) and before every release that touches an agent path. A scripted model can't catch what a real one does differently, for example the tool-call id that Claude Code doesn't pass to an in-process server (found Dec 10 2026).

| Path | Script | What passes |
|---|---|---|
| MCP: Claude Code + sagebrush-mcp (PyPI) drives the site | `mcp-dev-smoke.mjs` | the agent says the link → Connect → Allow → a notebook made and run, by the tools' results (an explicit run, or the automatic one read back) → the person sees 42 under that notebook's cell → the agent's answer ends by reporting it |
| Background task: sagebrush-agent (the published tgz, by npx) + the Agents page | `task-dev-smoke.mjs` | link → Connect → Allow, tasks on → the task typed in the message box and started → proposal, its propose call and turn finished → its diff → Ask for changes → round 2 with the change, in this run's own cell → Merge → the saved notebook has both changes, and every earlier cell as it was |

Each script prints one JSON line after its checks, for the nightly log: the model, the origin, the tools called and the timings; the MCP one also the cost, the task one the tokens its turns show (the page doesn't give a cost).

```sh
CLAUDE_CONFIG_DIR=<a signed-in config> CLAUDE=<claude> MCP=<venv>/bin/sagebrush-mcp node web/agent-flows/real/mcp-dev-smoke.mjs
CLAUDE_CONFIG_DIR=<a signed-in config> AGENT="npx -y <the agent's tgz>" node web/agent-flows/real/task-dev-smoke.mjs
```

Each run starts a headless Chrome of its own (`CHROME`, else `chromium`) with a fresh profile, in which the page may reach the agent on loopback; a person clicks Allow there instead. It has one deadline (`BUDGET_MS`), and whatever the way out (the end, the deadline, a signal, an error) it ends Chrome and every process the agent started. On Linux the agent runs under a small Python program (`python3`) that adopts whatever loses its parent, so a helper whose launcher has gone is ended too.

`../test-real-smoke.mjs` tests the scripts' checks in CI, with scripted stand-ins for the two agents: an honest run passes, and each way a run can go wrong fails. It says nothing about the real model.
