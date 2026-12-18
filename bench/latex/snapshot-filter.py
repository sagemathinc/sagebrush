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


def latest(versions):
    """The highest version by number: the snapshot sometimes lists them as text sorts them (v1, v10, ..., v16, v2, ... v9)."""
    return max((v["version"] for v in versions), key=lambda v: int(v[1:]))


def self_test():
    assert latest([{"version": v} for v in ["v1", "v10", "v16", "v2", "v9"]]) == "v16"
    assert latest([{"version": "v3"}, {"version": "v1"}]) == "v3"
    print("ok: snapshot-filter self-test")


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=600)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    ap.add_argument("--self-test", action="store_true")
    ap.add_argument("--revision", default=REVISION)
    ap.add_argument("--since", default="2024-01-01")
    a = ap.parse_args()
    if a.self_test:
        return self_test()
    if not a.out:
        sys.exit("--out is required")
    import pyarrow.parquet as pq
    os.makedirs(a.out, exist_ok=True)
    tree = json.load(get(f"https://huggingface.co/api/datasets/{REPO}/tree/{a.revision}/data"))
    files = sorted((f["path"], f["lfs"]["oid"], f["size"]) for f in tree if f["path"].endswith(".parquet"))
    if not files:
        sys.exit("no parquet files at that revision")
    kept, provenance = 0, []
    lst, prov = os.path.join(a.out, "snapshot.jsonl"), os.path.join(a.out, "snapshot.json")
    # (the old pair removed first, then both written to temporary names and renamed only when complete: an interrupted
    #  refresh leaves no list at all;
    #  the provenance names the list's own sha256 and line count, which corpus-build checks before reading it)
    for f in (lst, prov):
        if os.path.exists(f):
            os.remove(f)
    with open(lst + ".tmp", "w") as out:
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
                version = latest(row["versions"])
                out.write(json.dumps({"id": row["id"], "version": version, "field": field, "license": lic, "title": " ".join((row["title"] or "").split()),
                                      "authors": " ".join((row["authors"] or "").split()), "updated": day}) + "\n")
                kept += 1
    date = json.load(get(f"https://huggingface.co/api/datasets/{REPO}/revision/{a.revision}")).get("lastModified", "")[:10]
    meta = {"source": f"https://huggingface.co/datasets/{REPO}", "revision": a.revision, "date": date, "license": "CC0 1.0",
            "files": provenance, "since": a.since, "kept": kept}
    h = hashlib.sha256()
    with open(lst + ".tmp", "rb") as f:
        while chunk := f.read(1 << 20):
            h.update(chunk)
    meta["list"] = {"sha256": h.hexdigest(), "lines": kept}
    with open(prov + ".tmp", "w") as f:
        json.dump(meta, f, indent=1)
    os.replace(lst + ".tmp", lst)
    os.replace(prov + ".tmp", prov)
    print(kept, "papers kept")


if __name__ == "__main__":
    main()
