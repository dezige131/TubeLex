"""Regression checks and a deterministic source/coverage report."""
from __future__ import annotations

import csv
import gzip
import json
from collections import Counter

from cet import TABLE
from lexical_rules import INDEPENDENT
from lexical_sources import DATA, ROOT, source


def audit(payload, books, labels, encountered, collisions, reverse, plurals, additions):
    words = payload["words"]
    links = payload["aliases"] | payload["lemmas"]
    canon = lambda w: links.get(w, w)
    masks = {"cet4": 4, "cet6": 8, "ky": 16, "ielts": 64, "toefl": 32, "gre": 128}
    failures = {}
    report = {
        "version": payload["dataVersion"],
        "dictionary": payload["stats"],
        "multipleRows": sorted(w for w, c in encountered.items() if c > 1),
        "unresolvedCandidates": sorted(collisions),
        "excludedSupplement": sorted(set(additions) - words.keys() - links.keys()),
        "preservedPluralSenses": sorted({s for b,s in plurals if s in INDEPENDENT and reverse.get(s) == b}),
        "books": {},
    }
    for tag, mask in masks.items():
        keys = set(books[tag])
        raw = {w for w,m in labels.items() if m & mask}
        # Exact round trip: the base lists the plural, which links back to it.
        samples = {(b,s) for b,s in plurals if b in keys and reverse.get(s) == b}
        separate = {(b,s) for b,s in samples if s in INDEPENDENT}
        misses = sorted((b,s) for b,s in samples-separate if canon(s) != b)
        if len(misses) * 100 > len(samples - separate):
            failures[tag] = misses
        report["books"][tag] = {
            "count": len(keys), "rawCaseFolded": len(raw),
            "additions": sorted(keys - {canon(w) for w in raw}),
            "removedOrReassigned": sorted(w for w in raw if canon(w) not in keys),
            "withoutMeaning": sorted(w for w in keys if not words[w][1]),
            "missingIPA": sum(not words[w][0] for w in keys),
            "roundTripSamples": len(samples), "independent": len(separate),
            "pluralMisses": misses,
        }
    if failures:
        raise ValueError(f"Plural regression: {failures}")
    with TABLE.open(encoding="utf8", newline="") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    counts = Counter(r["band"] for r in rows)
    report["cet"] = {
        "printedCount": 5418, "extractedRows": len(rows), "rowsByBand": dict(counts),
        "printedMinusRows": 5418 - len(rows), "parallelHeadRows": sum(
            "|" in r["head-spellings"] for r in rows
        ),
    }
    for row in rows:
        mask = masks["cet" + row["band"]]
        for group in [row["head-spellings"]] + row["derived"].split(";"):
            for spelling in group.lower().split("|"):
                if spelling and not words[canon(spelling)][2] & mask:
                    raise ValueError(f"CET lost {spelling}: {row}")
    for surface, wanted in {"engineers": "engineer", "problems": "problem", "risks": "risk",
                            "went": "go", "children": "child", "colour": "color",
                            "customs": "customs", "building": "building"}.items():
        if canon(surface) != wanted:
            raise ValueError(f"Unexpected mapping {surface} -> {canon(surface)}")
    path = ROOT / "docs" / "lexicon-audit.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf8", newline="\n")
    print("CET physical rows", report["cet"])
    print("Dictionary, forms, definitions, exam labels checked")


def compare_netem():
    # This check deliberately exports only aggregate counts, never the source word list.
    payload = json.loads(gzip.decompress((DATA / "ecdict.compact.json.gz").read_bytes()))
    links = payload["aliases"] | payload["lemmas"]
    words = payload["words"]
    data = json.loads(source("netem2024.json").read_text(encoding="utf8"))
    records = next(iter(data.values()))
    if len(records) != 5530:
        raise ValueError("Unexpected exam-data snapshot")
    ref = {entry["单词"].strip().lower() for entry in records}
    count = sum(bool(words.get(links.get(w, w), ["", "", 0])[2] & 16) for w in ref)
    result = {"rows": len(records), "unique": len(ref), "matched": count, "missing": len(ref)-count}
    print("NETEM 2024 validation", result)
    return result


if __name__ == "__main__":
    compare_netem()
