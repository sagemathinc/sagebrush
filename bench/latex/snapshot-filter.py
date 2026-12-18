#!/usr/bin/env python3
"""The license list for corpus-build.mjs --snapshot, made from arXiv's metadata snapshot instead of OAI-PMH.

Reads the CC0 metadata snapshot that Hugging Face's librarian-bots publish (a mirror of arXiv's own snapshot), pinned
to one dataset revision. Each parquet file is fetched without any key and checked against the sha256 that revision
lists. Keeps only what corpus-build needs, for papers with an allowed license updated on or after --since:
id, latest version, primary field, license URL, title, authors and update date. Writes snapshot.jsonl and
snapshot.json (the provenance) into --out. Run it on a spot VM; the parquet files (about 2.7 GB) stay there.

    python3 -I snapshot-filter.py --out DIR [--revision SHA] [--since 2024-01-01]
"""
import argparse, hashlib, json, os, sys, urllib.request

REPO = "librarian-bots/arxiv-metadata-snapshot"
REVISION = "c428226b689a0e17db2cd55265133b9eca15d97f"
FIELDS = {"math", "cs", "hep-th", "cond-mat", "astro-ph", "quant-ph", "stat", "q-bio", "eess", "econ", "q-fin", "gr-qc"}
LICENSES = {
    "http://creativecommons.org/licenses/by/4.0/", "http://creativecommons.org/licenses/by-sa/4.0/",
    "http://creativecommons.org/publicdomain/zero/1.0/", "http://creativecommons.org/licenses/by/3.0/",
}
UA = "sagebrush-latex-bench/1.0 (LaTeX preview fidelity benchmark)"


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=600)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--revision", default=REVISION)
    ap.add_argument("--since", default="2024-01-01")
    a = ap.parse_args()
    import pyarrow.parquet as pq
    os.makedirs(a.out, exist_ok=True)
    tree = json.load(get(f"https://huggingface.co/api/datasets/{REPO}/tree/{a.revision}/data"))
    files = sorted((f["path"], f["lfs"]["oid"], f["size"]) for f in tree if f["path"].endswith(".parquet"))
    if not files:
        sys.exit("no parquet files at that revision")
    kept, provenance = 0, []
    with open(os.path.join(a.out, "snapshot.jsonl"), "w") as out:
        for path, oid, size in files:
            local = os.path.join(a.out, os.path.basename(path))
            if not os.path.exists(local) or os.path.getsize(local) != size:
                with get(f"https://huggingface.co/datasets/{REPO}/resolve/{a.revision}/{path}") as r, open(local, "wb") as f:
                    while chunk := r.read(1 << 20):
                        f.write(chunk)
            h = hashlib.sha256()
            with open(local, "rb") as f:
                while chunk := f.read(1 << 20):
                    h.update(chunk)
            if h.hexdigest() != oid:
                sys.exit(f"sha256 mismatch for {path}")
            provenance.append({"name": path, "sha256": oid, "size": size})
            table = pq.read_table(local, columns=["id", "authors", "title", "categories", "license", "versions", "update_date"])
            for row in table.to_pylist():
                lic = (row["license"] or "").replace("https:", "http:")
                field = (row["categories"] or "").split(" ")[0].split(".")[0]
                day = row["update_date"].strftime("%Y-%m-%d") if row["update_date"] else ""
                if lic not in LICENSES or field not in FIELDS or day < a.since or not row["versions"]:
                    continue
                version = row["versions"][-1]["version"]
                out.write(json.dumps({"id": row["id"], "version": version, "field": field, "license": lic, "title": " ".join((row["title"] or "").split()),
                                      "authors": " ".join((row["authors"] or "").split()), "updated": day}) + "\n")
                kept += 1
    date = json.load(get(f"https://huggingface.co/api/datasets/{REPO}/revision/{a.revision}")).get("lastModified", "")[:10]
    meta = {"source": f"https://huggingface.co/datasets/{REPO}", "revision": a.revision, "date": date, "license": "CC0 1.0",
            "files": provenance, "since": a.since, "kept": kept}
    with open(os.path.join(a.out, "snapshot.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print(kept, "papers kept")


if __name__ == "__main__":
    main()
