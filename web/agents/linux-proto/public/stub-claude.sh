#!/bin/bash
# The headless test's stand-in for Claude Code (no model): --version as the pinned release says it; in print mode with
# stream-json, an init line, then for each user line an assistant message quoting its text (and this process's id) and a result (after 4 s
# for a line starting "slow", so the test can steer into it or interrupt it).
if [ "$1" = "--version" ]; then echo "2.1.346 (Claude Code)"; exit 0; fi
model=stub; mcpcfg=""; prev=""; for a in "$@"; do [ "$prev" = "--model" ] && model="$a"; [ "$prev" = "--mcp-config" ] && mcpcfg="$a"; prev="$a"; done
# (the MCP server as Claude Code starts it: its command with the args the config gives, here the chat's id)
chat=$(sed -n 's/.*"args":\["\([A-Za-z0-9_-]*\)"\].*/\1/p' <<< "$mcpcfg")
mcp() { sagebrush-mcp-claude ${chat:+"$chat"}; }
printf '{"type":"system","subtype":"init","session_id":"stub","model":"%s"}\n' "$model"
n=0
while IFS= read -r line; do
  n=$((n+1))
  # (the message's text as it is in the JSON, escapes kept, so it goes back into JSON whole: quotes, backslashes and all)
  text=$(printf '%s' "$line" | sed -nE 's/.*"content":"((\\.|[^"\\])*)".*/\1/p')
  case "$text" in slow*) sleep 4;; esac
  # (a line starting "nb": as a real agent would, through the sagebrush MCP server during the turn, a notebook made and
  #  run; its run's output quoted in the reply)
  extra=""
  case "$text" in nb*)
    out=$(printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"stub","version":"0"}}}' \
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"workspace_write_notebook","arguments":{"path":"/stub-run.ipynb","mode":"python","cells":[{"type":"code","source":"print(2+3)"}]}}}' \
      '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"run_notebook","arguments":{"path":"/stub-run.ipynb","timeout_s":120}}}' | mcp | tail -1 | tr -d '"\\' | tr '\n' ' ' | cut -c1-600)
    extra=" [run: $out]";;
    tex*)
    out=$(printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"stub","version":"0"}}}' \
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"workspace_create","arguments":{"path":"/stub.tex","text":"\\documentclass{article}\\begin{document}Hello \\nosuchmacro{x}\\end{document}"}}}' \
      '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"latex_build","arguments":{"path":"/stub.tex","timeout_s":120}}}' | mcp | tail -1 | tr -d '"\\' | tr '\n' ' ' | cut -c1-900)
    extra=" [tex: $out]";;
  esac
  printf '{"type":"assistant","message":{"id":"msg%s","content":[{"type":"text","text":"stub reply to: %s%s (model %s) [process %s]"}]}}\n' "$n" "$text" "$extra" "$model" "$$"
  printf '{"type":"result","subtype":"success","is_error":false,"result":"ok","usage":{"input_tokens":1,"output_tokens":4}}\n'
done
