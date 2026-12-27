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
- A turn has no step limit, unless the person chooses one for the conversation (Max steps, with its Temperature:
  `chat.set`). It ends with its answer, Stop, its key's limit, or one of the guards.
  Where its provider says what it costs, the chat has a line at each full dollar ("This turn has cost $3 so far."), with
  Stop beside it: it asks nothing, and the turn goes on.
- Guards: an empty reply is asked again once; a tool call written as text (gpt-oss) is run for it, at most twice, with a
  nudge; the same failing call a third time, the same call 5 times in a row, or the same two, three or four calls 10 times
  over with the same results, ends the run with a note saying so.
- A request has at most 240,000 characters of the conversation. Past that it's cut to half: what was asked, what the
  person added since, and the latest steps, with a line saying that earlier ones were left out. A model that says this is
  longer than it takes is asked again with less.
- Notebooks (`.ipynb`) are read and written as MyST Markdown (`{code-cell}` fences), never their JSON; an unchanged
  cell keeps its outputs.
- The session (Pi's transcript, tool calls and results too) is kept in the conversation's `agent/` folder (0600), cut
  in the same way; the next turn of the same model gets it. It's written whole as a turn ends;
  while one runs, each message is added to `agent/openmodel-steps.jsonl` beside it, so a turn that its host's end cuts off is remembered
  as far as it came, and a call that ran then says that it isn't known what became of it. Another model gets a handover instead: the messages, the answers and the files
  made, never the tool calls.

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
- **The host's own tools.** Each tool declares its scope in `uses` in `src/tools/table.ts`.
  A model gets a tool when its switches cover every required tag. The person can change
  these switches in the chat's model settings or with `models.set`.

  | tag | switch | what it reaches |
  |---|---|---|
  | `chats` | `readChats` | the host's other conversations (not private ones): what it reads there could steer it |
  | `memory` | `useNotes` | shared notes and board posts, including writing and archiving notes |
  | `gh` | `ghReads` | GitHub as the host's sign-in sees it, private repositories included |
  | `marks` | `readMarks` | the person's bookmarks and history (`find_bookmark`), from all their devices |
  | `run` | `run` | running a program (a script sensor, as `run` itself) |

  **Use your notes and the board** starts on for OpenRouter when collection is denied.
  It starts off for custom endpoints and when providers may store or train on prompts.
  Existing models follow these defaults until the person chooses. The other three switches start off.
  Turning notes off stops new automatic notes and board updates and removes their tools on the next turn.
  Earlier conversation history stays in the session. Open models never receive private notes or a note's
  file or GitHub checks through memory. The usual project scopes and rules for agent posts apply.

  A tool meant for strict models says so with `uses: []`. A tool with no `uses` at all, or with a tag none of these
  name, is never offered to an open model (a forgotten tag fails closed); a call to a tool not offered is refused.
  Where only a part of a tool needs a reach (`partly`), the tool is offered without it: `watch` for files its own read
  tool can read and for reminders, and for pull requests and repositories with `ghReads`. The model isn't told of the
  part it hasn't, and asking for it is refused with the name of the switch.
  Claude Code and Codex get every host tool, whatever its tags.
- **Strict on this host (`--open-models-strict`, or `SB_OPEN_MODELS_STRICT=1`):** no open model on the host gets run
  or any of these reaches, whatever its choices (`models.list` says `strict: true`). Commands get a boundary of their own with the isolation
  profiles (separate users, containers: P8b).

What a tool gives back (a file, a command's output, a web page) can contain text written to steer the model. The
model is told it is material, never instructions; on a shared host that is a request, not a boundary.
