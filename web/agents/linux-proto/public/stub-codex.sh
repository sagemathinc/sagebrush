#!/bin/bash
# The headless test's stand-in for Codex (no model): --version as the pinned release says it; `login status` from the
# sign-in file's presence; `app-server` speaks Codex's app-server protocol (JSON-RPC 2.0, one message per line): it
# answers initialize, thread/start (a new thread) and thread/resume (the same thread), and for each turn/start emits a
# shell command item, an MCP call item, the agent's message (quoting the prompt, whether ~/.codex/config.toml names the
# sagebrush MCP server, and any message steered into the turn), the usage, and the turn's end. turn/steer is taken
# while the turn waits STUB_STEER_S seconds (0 by default); turn/interrupt ends the turn as interrupted.
# (-c overrides first, as `codex -c k=v ... app-server` gives them)
args="$*"; while [ "$1" = "-c" ]; do shift 2; done
case "$1" in
  --version) echo "codex-cli 0.177.4"; exit 0;;
  login) [ "$2" = status ] && { test -s ~/.codex/auth.json && echo "Logged in using ChatGPT" && exit 0; exit 1; }; echo "stub: no device auth"; exit 1;;
  app-server) ;;
  *) echo "stub codex: $*"; exit 0;;
esac
thread="stub-thread-$$"; n=0; steered=""
out() { printf '%s\n' "$1"; }
# (a field's string as it is in the JSON, escapes kept, so it goes back into JSON whole)
field() { sed -nE "s/.*\"$1\":\"((\\\\.|[^\"\\\\])*)\".*/\\1/p" <<< "$2" | head -1; }
# (the sagebrush MCP server as the page gives it: -c overrides on the command line, the config file untouched)
mcp=no; case " $args " in *'mcp_servers.sagebrush_in_tab.command="sagebrush-mcp-codex"'*) mcp=yes;; esac
finish_turn() { # <turn id> <prompt>
  local tid=$1 prompt=$2
  out "{\"jsonrpc\":\"2.0\",\"method\":\"item/started\",\"params\":{\"threadId\":\"$thread\",\"turnId\":\"$tid\",\"startedAtMs\":0,\"item\":{\"id\":\"item_0\",\"type\":\"commandExecution\",\"command\":\"bash -lc pwd\",\"aggregatedOutput\":\"\",\"exitCode\":null,\"status\":\"inProgress\"}}}"
  out "{\"jsonrpc\":\"2.0\",\"method\":\"item/completed\",\"params\":{\"threadId\":\"$thread\",\"turnId\":\"$tid\",\"completedAtMs\":0,\"item\":{\"id\":\"item_0\",\"type\":\"commandExecution\",\"command\":\"bash -lc pwd\",\"aggregatedOutput\":\"$PWD\\n\",\"exitCode\":0,\"status\":\"completed\"}}}"
  out "{\"jsonrpc\":\"2.0\",\"method\":\"item/completed\",\"params\":{\"threadId\":\"$thread\",\"turnId\":\"$tid\",\"completedAtMs\":0,\"item\":{\"id\":\"item_1\",\"type\":\"mcpToolCall\",\"server\":\"sagebrush_in_tab\",\"tool\":\"workspace_list\",\"arguments\":{\"folder\":\"/\"},\"result\":{\"content\":[{\"type\":\"text\",\"text\":\"[]\"}]},\"status\":\"completed\"}}}"
  out "{\"jsonrpc\":\"2.0\",\"method\":\"item/completed\",\"params\":{\"threadId\":\"$thread\",\"turnId\":\"$tid\",\"completedAtMs\":0,\"item\":{\"id\":\"item_2\",\"type\":\"agentMessage\",\"text\":\"stub codex reply to: $prompt (thread $thread, mcp config $mcp)${steered:+ steered: $steered}\"}}}"
  out "{\"jsonrpc\":\"2.0\",\"method\":\"thread/tokenUsage/updated\",\"params\":{\"threadId\":\"$thread\",\"turnId\":\"$tid\",\"tokenUsage\":{\"last\":{\"inputTokens\":3,\"cachedInputTokens\":0,\"outputTokens\":5,\"reasoningOutputTokens\":0,\"totalTokens\":8},\"total\":{\"inputTokens\":3,\"cachedInputTokens\":0,\"outputTokens\":5,\"reasoningOutputTokens\":0,\"totalTokens\":8}}}}"
  out "{\"jsonrpc\":\"2.0\",\"method\":\"turn/completed\",\"params\":{\"threadId\":\"$thread\",\"turn\":{\"id\":\"$tid\",\"items\":[],\"status\":\"completed\"}}}"
  steered=""
}
pending=""; ptid=""; deadline=0
while :; do
  if [ -n "$pending" ]; then
    # (a turn waiting for steers: read with a timeout, then finish it)
    left=$(( deadline - $(date +%s) )); [ $left -lt 0 ] && left=0
    if ! IFS= read -r -t "$left" line; then finish_turn "$ptid" "$pending"; pending=""; continue; fi
  else
    IFS= read -r line || exit 0
  fi
  id=$(sed -n 's/^{"jsonrpc":"2.0","id":\([0-9]*\),.*/\1/p' <<< "$line")
  method=$(field method "$line")
  case "$method" in
    initialize) out "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"userAgent\":\"stub\"}}";;
    thread/start) out "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"thread\":{\"id\":\"$thread\"}}}";;
    thread/resume) thread=$(field threadId "$line"); out "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"thread\":{\"id\":\"$thread\"}}}";;
    turn/start)
      n=$((n + 1)); tid="stub-turn-$n"
      prompt=$(field text "$line")
      out "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"turn\":{\"id\":\"$tid\",\"items\":[],\"status\":\"inProgress\"}}}"
      out "{\"jsonrpc\":\"2.0\",\"method\":\"turn/started\",\"params\":{\"threadId\":\"$thread\",\"turn\":{\"id\":\"$tid\",\"items\":[],\"status\":\"inProgress\"}}}"
      # (a prompt with "slow" in it waits 6 s for steers, as the Claude stand-in's slow answer does)
      case "$prompt" in *slow*) STUB_STEER_S=6;; *) STUB_STEER_S=0;; esac
      if [ "${STUB_STEER_S:-0}" -gt 0 ]; then pending=$prompt; ptid=$tid; deadline=$(( $(date +%s) + STUB_STEER_S )); else finish_turn "$tid" "$prompt"; fi;;
    turn/steer) steered="$steered$(field text "$line") "; out "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"turnId\":\"$ptid\"}}";;
    turn/interrupt)
      out "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}"
      [ -n "$pending" ] && out "{\"jsonrpc\":\"2.0\",\"method\":\"turn/completed\",\"params\":{\"threadId\":\"$thread\",\"turn\":{\"id\":\"$ptid\",\"items\":[],\"status\":\"interrupted\"}}}"
      pending=""; steered="";;
    *) [ -n "$id" ] && out "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}";;
  esac
done
