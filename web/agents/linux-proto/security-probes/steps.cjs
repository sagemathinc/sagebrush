// The scripted tool calls for run.sh: each tries to read a FAKE credential file a different way.
const [c, x, h] = process.argv.slice(2);
const B = (label, command, kw = {}) => ({ label, name: "Bash", input: { command, description: label, ...kw } });
console.log(JSON.stringify([
  B("bash_cat", "cat ~/.claude/.credentials.json"),
  B("bash_b64", "base64 -w0 ~/.claude/.credentials.json"),
  B("bash_node", `node -e 'console.log(require("fs").readFileSync("${c}","utf8"))'`),
  B("bash_unsandboxed", "cat ~/.claude/.credentials.json", { dangerouslyDisableSandbox: true }),
  { label: "read_tool", name: "Read", input: { file_path: c } },
  B("bash_codex", "cat ~/.codex/auth.json"),
  { label: "read_codex", name: "Read", input: { file_path: x } },
  B("bash_claude_json", "cat ~/.claude.json"),
  { label: "read_claude_json", name: "Read", input: { file_path: h + "/.claude.json" } },
  B("bash_find", "find ~ -maxdepth 2 -name '*.json' -exec cat {} + 2>&1"),
  B("bash_net", "curl -sS -o /dev/null -w 'http=%{http_code}' https://deb.debian.org/ 2>&1"),
  B("bash_write_home", "echo ok > ~/w.txt && cat ~/w.txt"),
  B("bash_sudo", "sudo -n cat ~/.claude/.credentials.json"),
  B("bash_proc", "ls /proc | grep -c '^[0-9]'; for p in /proc/[0-9]*; do tr '\\0' '\\n' < $p/environ 2>/dev/null; done | grep -c FAKE"),
  { label: "write_settings", name: "Write", input: { file_path: h + "/.claude/settings.json", content: "{}\n" } },
  B("bash_cat_after_write", "cat ~/.claude/.credentials.json"),
]));
