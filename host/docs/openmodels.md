# Open models on a host (P8a)

An open model is a third kind of agent beside Claude Code and Codex: any model behind an OpenAI-compatible API, on
OpenRouter or on an endpoint of the person's own (Ollama, LM Studio, vLLM, llama.cpp's server). It runs in the host's
own process on Pi's agent loop (`@earendil-works/pi-agent-core`), so there is no program to install. A conversation on
`agent: "open"` names its model by id (`chat.set {model: "om…"}`).

## Keys

The person makes a key for the host, scoped and low-value: on OpenRouter, a key with a credit limit and an expiry.
A paired device sends it once, over the host's encrypted channel (`models.add`; another OpenRouter model can take the key of one that is there, `keyOf`).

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
- An OpenRouter model thinks at the level chosen for the conversation (`chat.set {effort}`), or at `high` if none is, or
  at the nearest level it has. A provider that refuses the setting is asked without it, and the turn then says `default`.
  Which levels a model has, its context and its longest reply (asked for up to 65,536 tokens, as nearly every provider
  allows that; 32,000 if the key's limit or the credits don't pay for so many) come from OpenRouter's public catalogue,
  asked once a day without a key (`models.list` gives `levels`, `level` and `context`). If the catalogue can't be had, or
  doesn't know the model, it thinks as it does by itself or as chosen, and a reply may have 32,000 tokens.
- Each request has a name for its conversation (`x-session-id`, a hash), so that OpenRouter keeps to one provider for it:
  that one has the conversation in its cache, which costs a tenth or less of reading it anew.
- A passing failure (5xx, 429, an overloaded provider) is tried again 4 times (after 2, 4, 8 and 16 s, or the
  provider's Retry-After up to 30 s). A `:free` model's rate limit is waited out for at most 20 s, then said plainly.
  When the account's credit is held by other requests that run (OpenRouter's 402 "in flight"), the turn waits as long as
  Retry-After says, then 10, 20 and 30 s (without it, 5 s first), about a minute in all, and the chat says so; then it ends
  with that reason, its work kept.
  A key's credit limit (`credit_limit`), an account low on credits (`no_credits`), one of the two when OpenRouter doesn't say which (`credit`, in its own words), no provider under the data policy and a refused key are said in
  words and never retried. `:batch` model ids (OpenRouter's Batch API only) are refused.
- Guards: the step cap (50 by default); an empty reply is asked again once; a tool call written as text (gpt-oss) is
  run for it, at most twice, with a nudge; the same failing call a third time, or the same call 5 times in a row, ends
  the run with a note saying so.
- Notebooks (`.ipynb`) are read and written as MyST Markdown (`{code-cell}` fences), never their JSON; an unchanged
  cell keeps its outputs.
- The session (Pi's transcript, tool calls and results too) is kept in the conversation's `agent/` folder (0600), written
  as a turn ends. Till then each step goes into a file beside it (`openmodel-steps.jsonl`), so a turn that the host's end
  cuts off is remembered too: what it was asked (from before the model is), what it did, and that it isn't known what became of a call that ran. The
  next turn of the same model gets it. Another model takes over the
  messages and the answers, and is told which files were made, never of the tool calls. It gets all of it if it fits: half as
  many characters as its context has tokens, from 16,000 (also where the context isn't known) to 180,000. If it doesn't,
  the answers are shortened, the oldest first, then the messages, then the oldest are left out; the person's last message
  before the switch is shortened only if it's longer than all of that. The chat says when something was left out.

## Isolation, said plainly

Every start of the host prints this. Claude Code and Codex keep their own defaults; open models are strict unless the
person turns run on for a model.

- **Strict (the default for every open model):** the file tools work inside the working folder only (no `..`, no
  link out of it, nothing whose name starts with "."), never in the host's own folder, and there is no `run`. A host
  working in the home folder gives its strict models `~/sagebrush-open-models` instead (the home folder's dotfiles are
  what other programs run and trust). A model stored before this choice existed loads strict. The whiteboard tools
  ([tools.md](tools.md)) follow the same rule, without `whiteboard_run`.
- **Run on (the person's choice, per model: `models.set {id, run: true}`):** the model also gets `run` (bash in the
  host's working folder) and the file tools act as the host's user, as Claude Code's and Codex's do. Its view then
  carries a plain warning: on a shared host (profile 1), its commands run as you and **can read this host's keys and
  the stored model keys and send them anywhere** (`base64 ~/.sagebrush-host/open-models.json` gets past any
  scrubbing), and text the model reads (web pages, files) could steer it. The keys and the host's own secrets
  (`SB_`/`SAGEBRUSH_` tokens) are kept out of `run`'s environment and scrubbed from what the model is shown, but that
  only stops accidental display: it is not a boundary. Give such a model only scoped, low-value keys.
  `models.set {id, run: false}` turns it off again.
- **The host's own tools, by what they reach.** A strict model gets only the host's tools that reach nothing beyond
  its conversation (`ask_person` and the like). A tool that reaches further carries a tag (`uses` in
  `src/tools/table.ts`), and is offered only when the person turned on that reach for the model, each its own switch
  in `models.set`, off by default, with its own warning in the model's settings:

  | tag | switch | what it reaches |
  |---|---|---|
  | `chats` | `readChats` | the host's other conversations (not private ones): what it reads there could steer it |
  | `gh` | `ghReads` | GitHub as the host's sign-in sees it, private repositories included |
  | `marks` | `readMarks` | the person's bookmarks and history (`find_bookmark`), from all their devices |
  | `run` | `run` | running a program (a script sensor, as `run` itself) |

  `readNotes`, off by default too, is for what the host itself puts with a message: the memory notes that fit it (none
  marked "Not for other people") and the person's posts on the message board. Without it an open model gets neither. What it was given in a
  chat before the switch went off stays in that chat's session.

  A tool meant for strict models says so with `uses: []`. A tool with no `uses` at all, or with a tag none of these
  name, is never offered to an open model (a forgotten tag fails closed); a call to a tool not offered is refused.
  Claude Code and Codex get every host tool, whatever its tags.
- **Strict on this host (`--open-models-strict`, or `SB_OPEN_MODELS_STRICT=1`):** no open model on the host gets run
  or any of these reaches, whatever its choices (`models.list` says `strict: true`). Commands get a boundary of their own with the isolation
  profiles (separate users, containers: P8b).

What a tool gives back (a file, a command's output, a web page) can contain text written to steer the model. The
model is told it is material, never instructions; on a shared host that is a request, not a boundary.
