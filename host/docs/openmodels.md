# Open models on a host (P8a)

An open model is a third kind of agent beside Claude Code and Codex: any model behind an OpenAI-compatible API, on
OpenRouter or on an endpoint of the person's own (Ollama, LM Studio, vLLM, llama.cpp's server). It runs in the host's
own process on Pi's agent loop (`@earendil-works/pi-agent-core`), so there is no program to install. A conversation on
`agent: "open"` names its model by id (`chat.set {model: "om…"}`).

## Keys

The person makes a key for the host, scoped and low-value: on OpenRouter, a key with a credit limit and an expiry.
A paired device sends it once, over the host's encrypted channel (`models.add`).

| | |
|---|---|
| kept | in `open-models.json` in the host's folder (a versioned state file, 0600), nowhere else |
| shown | as its last four characters, "…1234"; never sent back to any client |
| sent | to its own endpoint only, in the `Authorization` header |
| never | in a conversation's log or session, on a command line, or in `run`'s environment; errors, tool results and replies have every key, and anything shaped like a provider's key, replaced by `[key]` (a streamed reply is scrubbed whole, a key split across pieces too). That stops accidental display only: on a shared host, `run` can read the key file (below) |
| refused | an endpoint on plain http outside this computer or the person's own network (the key would cross the internet in the clear); a key of fewer than 8 characters |

## What a turn does

- The model's native tool calls run here (`ls`, `read`, `write`, `edit`, `run`, and the host's tools such as
  `ask_person`); its text streams to the conversation; the turn ends when it replies with no tool call.
- OpenRouter requests carry the data policy (`data_collection: deny` unless the person allowed it for that model;
  zero-data-retention endpoints if asked), the usage with its cost, and web search (`openrouter:web_search`, on by
  default per model, at most 5 searches a turn). Each search shows as a "Searched the web" step with its pages and cost.
- A passing failure (5xx, 429, an overloaded provider) is tried again 4 times (after 2, 4, 8 and 16 s, or the
  provider's Retry-After up to 30 s). A `:free` model's rate limit is waited out for at most 20 s, then said plainly.
  A key's credit limit, an account out of credits, no provider under the data policy and a refused key are said in
  words and never retried. `:batch` model ids (OpenRouter's Batch API only) are refused.
- Guards: the step cap (50 by default); an empty reply is asked again once; a tool call written as text (gpt-oss) is
  run for it, at most twice, with a nudge; the same failing call a third time, or the same call 5 times in a row, ends
  the run with a note saying so.
- Notebooks (`.ipynb`) are read and written as MyST Markdown (`{code-cell}` fences), never their JSON; an unchanged
  cell keeps its outputs.
- The session (Pi's transcript, tool calls and results too) is kept in the conversation's `agent/` folder (0600); the
  next turn of the same model gets it. Another model gets a handover instead: the messages, the answers and the files
  made, never the tool calls.

## Isolation, said plainly

Every start of the host prints which profile its open models run in.

- **Shared host (profile 1, the default):** the tools act as the host's user, as Claude Code's and Codex's do: any
  file the user can reach, and `run` runs bash in the working folder. An agent here is as trusted as the person's own
  shell. **On a shared host, an open model with `run` can read the host's keys and the stored model keys and send
  them anywhere** (`run` is bash as the same user; `base64 ~/.sagebrush-host/open-models.json` gets past any
  scrubbing). The file tools never reach the host's own folder, and the keys and the host's own secrets
  (`SB_`/`SAGEBRUSH_` tokens) are kept out of `run`'s environment and scrubbed from what the model is shown, but that
  only stops accidental display: it is not a boundary. Strict mode (below), or separate users later, is the boundary.
  Give a shared host only scoped, low-value keys (a credit limit, an expiry).
- **Strict (`--open-models-strict`, or `SB_OPEN_MODELS_STRICT=1`):** the file tools work inside the working folder
  only (no `..`, no link out of it, nothing whose name starts with "."), never in the host's own folder, and there is
  no `run`. A host working in the home folder gives its open models `~/sagebrush-open-models` instead (the home
  folder's dotfiles are what other programs run and trust). Commands get a boundary of their own with the isolation
  profiles (separate users, containers: P8b).

What a tool gives back (a file, a command's output, a web page) can contain text written to steer the model. The
model is told it is material, never instructions; on a shared host that is a request, not a boundary.
