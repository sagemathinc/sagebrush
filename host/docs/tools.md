# The agents' tools (`src/tools/`)

Every agent on the host gets the host's own tools over MCP, next to its program's built-in ones. The first is
`ask_person`. Later slices add more by registering in the same table: files by address, memory, sensors and messages.

## How a call travels

1. **The agent's MCP server** (`server.ts`) is a small stdio program the agent starts from its MCP config. It only
   relays `tools/list` and `tools/call` to the host. It reads where the host is and its token from its environment
   (`SB_HOST_URL`, `SB_HOST_TOKEN`), never from its command line. It only talks to a loopback URL, so a token is never
   sent elsewhere.
2. **The tool endpoint** (`endpoint.ts`) is an HTTP server on `127.0.0.1` only, at a port chosen when the host
   starts.
   - Each conversation has its own token: an HMAC of the conversation's id under a key made at start and never
     written down.
   - **The token alone decides which conversation a call is from.** Nothing in the call can name another one.
   - These are refused:
     - no token, or a token this host didn't give: 403;
     - a removed conversation's token: 403;
     - a Host header that isn't the loopback address (as a web page would send): 421;
     - a body over 1 MiB.
3. **The tool table** (`table.ts`) runs the tool for that conversation.
   - An unknown tool, arguments that aren't an object (`null` included; none at all is `{}`), or arguments that don't
     fit the tool's schema (a required one missing, one it doesn't list where `additionalProperties` is false, one of
     the wrong type) get an error the agent reads.
   - A handler's failure becomes one line to the agent, with the whole of it in the host's log, whatever was thrown.
   - Results are at most 64,000 characters, the note that a result was cut included.
4. **The MCP server** (`server.ts`) speaks MCP 2025-06-18, 2025-03-26 and 2024-11-05: a client asking for another
   version is answered with the newest. A message that isn't a JSON-RPC 2.0 request gets -32600.

## How each program is told (`agent-config.ts`)

- **Claude Code:** an MCP config with the token in the server's env, in the conversation's private file (0600, in a
  0700 folder), passed as `--mcp-config <file>`.
- **Codex:** `-c` overrides that name the server and the variables it inherits by name. The values are in Codex's
  environment.

Neither puts the token on a command line. See [agents.md](agents.md), "What other users can see".

## Tools

| tool | what |
|---|---|
| `ask_person {questions}` | Asks the person one to three questions (each with an optional title and suggested answers) and never waits: the agent is told to go on with what doesn't depend on them. Each question goes in the conversation as a `chat.ask` event with an id (`q1`, …). It stays open until its answer is taken, the person dismisses it, or the agent takes it back; no other message closes it. At most 10 open from one turn and 25 in a conversation. |
| `withdraw_question {id}` | Takes back a question that no longer needs an answer. |
| `turn_meta {subject?, priority?}` | What the running turn is about, for the person's list of turns: one line, and high, normal or low. The last call wins; a turn that ended stays as it is. |
| `latex_build {path, page?}` | Builds a .tex file with `sagebrush latex render`: whether it built, each problem by address and line, how many pages, and one page as a picture. Nothing is written beside the document. |
| `whiteboard_read {path, page?, id?, offset?}` | A whiteboard (`.board.json`) as text: its items by id, with their places and texts, and its arrows. |
| `whiteboard_add`, `whiteboard_change`, `whiteboard_delete` | One small step in a whiteboard: an item added, changed or moved by its id, or deleted. |
| `whiteboard_run {path, id, page?}` | Runs a whiteboard's code item on a copy, after the code before it, with `sagebrush board run`. The whiteboard isn't changed. |
| `notebook_check {path, timeout_s?}` | Runs a notebook's code cells with `sagebrush notebook run`: which failed, and why. The file isn't changed. |
| `job {command, title?}` | Starts a bash command that goes on after the turn. The host messages the agent when it ends. See [sensors.md](sensors.md), "Jobs". |
| `jobs {id?, lines?}` | The conversation's jobs, running and lately ended; with an id, the last lines that one printed. |
| `job_end {id}` | Ends one of the conversation's jobs, with its process group. What the command set apart from itself (`set -m`, `setsid`) goes on. |
| `open {path}` | Shows the person a file beside the chat, in the running turn. A file already shown is shown again. |

What's open is worked out from the log (`src/chats/questions.ts`), so nothing else has to be kept in step with it. `chat.list` gives each conversation's open questions in short, `chat.questions` whole. `chat.answer` sends the person's answer as a message that quotes the question: into the running turn if it takes one, else like any message. If that message is dropped, or its turn ends before the agent did anything with it, the question is open again. `chat.dismiss` closes one without an answer and starts no turn: the agent hears it with the next message it gets.

`latex_build`, `notebook_check` and `open` are in `src/tools/check-tools.ts`, and take addresses as the file tools do, with the same rule for what can be reached. A build or check is a program of the host's, in a process group of its own: it's ended with its turn, with the host, and after 4 minutes (a build) or 9 (a check). A conversation runs one at a time, a host at most three. A notebook's code isn't run here for an agent on any mode but the default: it's told the command, and runs it by its own program's rules. Without the `sagebrush` program on the host they say so. An open model isn't offered them.

The whiteboard tools are in `src/tools/whiteboard-tools.ts`. They are the ones an agent in the browser has: the same names, the same words and the same code (`web/board/agent-ops.ts`).

- A step is made only over the version it was read from. If the person saves first, an uncommitted step can be tried again. An arrow’s number can change, so an edit by arrow id requires a fresh read after a conflict. A step that may already have been saved is never retried automatically.
- The conversation must have seen each affected item as it is now, on that page of that file. Otherwise the agent gets the current words or directions for reading them in full. A cut answer gives no permission to change the item.
- Before a step takes away something the conversation didn't write itself, the whiteboard as it was goes to the host's Trash, called "NAME (before an agent's change)". One copy covers repeated edits by that conversation while the copy remains in Trash. If the person changes the item too, the next edit keeps their new version. After a restore or an empty Trash, the next removal of the person's work needs a new copy.
- What the format doesn't know stays in the file as it is.
- `write` and `edit` refuse a whiteboard that's there already, and one that wouldn't open. One that is damaged can be repaired with them. The host keeps the original file in Trash before writing the repair.
- Code runs as a notebook's does in `notebook_check`: the same limits, not for an agent that is held back, and nothing of the run is kept.

An open model has these tools too, by its own rule for files (`src/agents/openmodel/tools.ts`): in its working folder only, and `whiteboard_run` only where it has `run`.

A tool that keeps a path (a file watch, a note's `file-exists` check) takes the same address as the file tools (`src/files/agent-path.ts`).

## Tests

`test/test-tools.mjs` covers:
- the table and the endpoint (token binding, refusals);
- the MCP server over stdio;
- `ask_person` end to end, starting the server exactly as Claude Code would from the config its driver wrote;
- Codex's argv carrying no token.

`test/test-check-tools.mjs` covers building, checking and opening files.

`test/test-questions.mjs` covers the questions, and `test/test-agent-path.mjs` the paths and what an agent is told as it starts (`src/system-text.ts`).

`test/test-host.mjs` covers the assembled host (`src/main.ts`) and the subscription choice.
