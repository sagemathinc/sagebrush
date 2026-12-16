#!/bin/bash
# The headless test's stand-in for Claude Code (no model): --version as the pinned release says it; in print mode with
# stream-json, an init line, then for each user line an assistant message quoting its text and a result (after 4 s
# for a line starting "slow", so the test can steer into it or interrupt it).
if [ "$1" = "--version" ]; then echo "2.1.346 (Claude Code)"; exit 0; fi
model=stub; prev=""; for a in "$@"; do [ "$prev" = "--model" ] && model="$a"; prev="$a"; done
printf '{"type":"system","subtype":"init","session_id":"stub","model":"%s"}\n' "$model"
n=0
while IFS= read -r line; do
  n=$((n+1))
  text=$(printf '%s' "$line" | sed -n 's/.*"content":"\([^"]*\)".*/\1/p')
  case "$text" in slow*) sleep 4;; esac
  # (a line starting "nb": as a real agent would, through the sagebrush MCP server during the turn, a notebook made and
  #  run; its run's output quoted in the reply)
  extra=""
  case "$text" in nb*)
    out=$(printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"stub","version":"0"}}}' \
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"workspace_write_notebook","arguments":{"path":"/stub-run.ipynb","mode":"python","cells":[{"type":"code","source":"print(2+3)"}]}}}' \
      '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"run_notebook","arguments":{"path":"/stub-run.ipynb","timeout_s":120}}}' | sagebrush-mcp-claude | tail -1 | tr -d '"\\' | tr '\n' ' ' | cut -c1-600)
    extra=" [run: $out]";;
    tex*)
    out=$(printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"stub","version":"0"}}}' \
      '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"workspace_create","arguments":{"path":"/stub.tex","text":"\\documentclass{article}\\begin{document}Hello \\nosuchmacro{x}\\end{document}"}}}' \
      '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"latex_build","arguments":{"path":"/stub.tex","timeout_s":120}}}' | sagebrush-mcp-claude | tail -1 | tr -d '"\\' | tr '\n' ' ' | cut -c1-900)
    extra=" [tex: $out]";;
  esac
  printf '{"type":"assistant","message":{"id":"msg%s","content":[{"type":"text","text":"stub reply to: %s%s (model %s)"}]}}\n' "$n" "$text" "$extra" "$model"
  printf '{"type":"result","subtype":"success","is_error":false,"result":"ok","usage":{"input_tokens":1,"output_tokens":4}}\n'
done
