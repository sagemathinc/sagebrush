"""Extract prompts and displayed output from the published Sage Tutorial HTML."""
import argparse
from html import unescape
from pathlib import Path
import hashlib
import json
import re

from run import HERE, ROOT, QUIT_LINE, clean_output

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("html", type=Path, help="directory holding the 18 published tutorial pages")
args = parser.parse_args()
summary = ROOT / "web/docs/coverage/corpora/sage-tutorial.json"
sections = json.loads(summary.read_text())["sections"]
prompt = re.compile(r"^( *)sage:(?: (.*))?$")
continuation = re.compile(r"^( *)[.]{4}:(?: (.*))?$")
cases = {}
hashes = {}
for section in sections:
    html = (args.html / f"{section}.html").read_bytes()
    hashes[section] = hashlib.sha256(html).hexdigest()
    rows = []
    position = 0
    for block_number, pre in enumerate(re.findall(r"<pre>(.*?)</pre>", html.decode(), re.S), 1):
        transcript = unescape(re.sub(r"<[^>]*>", "", pre))
        row = None
        for line in transcript.splitlines():
            match = prompt.fullmatch(line)
            if match:
                position += 1
                row = {"id": f"{section}:{position:03}", "block": block_number,
                       "indent": len(match[1]), "input": match[2] or "", "documented": ""}
                rows.append(row)
            elif row is not None:
                more = continuation.fullmatch(line)
                if more and len(more[1]) == row["indent"]:
                    row["input"] += "\n" + (more[2] or "")
                elif row["id"] == "tour_help:020" and re.match(r" +[0-9]", line):
                    row["input"] += "\n" + line.strip()
                elif not row["input"].endswith("??"):
                    row["documented"] += line[row["indent"]:] + "\n"
    for row in rows:
        row["documented"] = re.split(r"(?m)^(?:[$] |[\w.-]+@[\w.-]+:)", row["documented"], maxsplit=1)[0].rstrip()
        if row["id"] == "tour_advanced:049":
            row["restart"] = True
        if not row["input"] and QUIT_LINE.fullmatch(row["documented"]):
            row["eof"] = True
        source = row["input"]
        if re.search(r"#\s*(not tested|optional\s*-)", source):
            row["exclude"] = "tutorial marks this example untested or optional"
        if source.endswith("??") and not source.startswith("#"):
            row["unverified"] = "source inspection"
        elif "[tab key]" in source:
            row["unverified"] = "interactive completion"
        if "unverified" in row:
            row["documented"] = ""
        row["documented"] = clean_output(row["documented"])
    assert sum("exclude" not in row for row in rows) == sections[section]["run"], section
    cases[section] = rows
(HERE / "cases.json").write_text(json.dumps(cases, ensure_ascii=False, indent=1) + "\n")
(HERE / "tutorial-html.sha256").write_text("".join(f"{digest}  {s}.html\n" for s,digest in hashes.items()))
