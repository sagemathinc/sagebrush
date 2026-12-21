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
| `ask_person {question}` | Asks the person something and never waits. The question goes in the conversation as a `chat.ask` event, and the conversation is marked `asking` (in `chat.list`) until the person's next message. The mark holds in memory at once; if the meta can't be written then, it's written with the next one, and an answer still runs (once). The agent is told to finish its turn. |

## Tests

`test/test-tools.mjs` covers:
- the table and the endpoint (token binding, refusals);
- the MCP server over stdio;
- `ask_person` end to end, starting the server exactly as Claude Code would from the config its driver wrote;
- Codex's argv carrying no token.

`test/test-host.mjs` covers the assembled host (`src/main.ts`) and the subscription choice.
