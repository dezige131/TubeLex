"""Check the shipped files against independent cases and report the live inventory."""
import gzip
import hashlib
import json
import sys

from lexical_sources import DATA, ROOT
from lexical_audit import compare_netem


def check():
    package = DATA / "ecdict.compact.json.gz"
    data = json.loads(gzip.decompress(package.read_bytes()))
    words = data["words"]
    index = json.loads((ROOT / "src/lib/book-data.json").read_text(encoding="utf8"))
    audit = json.loads((ROOT / "docs/lexicon-audit.json").read_text(encoding="utf8"))
    assert data["dataVersion"] == index["version"] == audit["version"]
    assert len(words) == data["stats"]["wordCount"] > 30000
    assert len(data["lemmas"]) == data["stats"]["lemmaCount"] > 30000
    books = index["books"]
    assert set(books["cet4"]) <= set(books["cet6"])
    assert set(data["cet6Only"]) == set(books["cet6"]) - set(books["cet4"])
    for word in "podcast smartphone accountable swipe app risk engineer".split():
        assert word in books["cet4"], word
    for word in "abort zoom blunder acclaim bizarre".split():
        assert word in data["cet6Only"], word
    for word in "customs building thought mechanics".split():
        assert word not in data["lemmas"], word
    for word in "app creator am".split():
        assert word not in data["proper"], word
    links = data["aliases"] | data["lemmas"]
    for source, target in links.items():
        assert source != target and target in words and target not in links, (source, target)
    for key in books:
        assert len(books[key]) == len(set(books[key]))
        assert all(w in words and words[w][1] and w not in links for w in books[key])
        assert len(books[key]) == audit["books"][key]["count"]
    table = ["| 词书 | 进度词条 | 原始标签折叠大小写 | 新增 | 移出或调级 | 双向复数组 | 独立义 | 未归并 | 缺音标 |",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for label, tag in zip(("四级", "六级累计", "考研", "雅思", "托福", "GRE"),
                          ("cet4", "cet6", "ky", "ielts", "toefl", "gre")):
        b = audit["books"][tag]
        table.append(f"| {label} | {b['count']} | {b['rawCaseFolded']} | {len(b['additions'])} | "
                     f"{len(b['removedOrReassigned'])} | {b['roundTripSamples']} | {b['independent']} | "
                     f"{len(b['pluralMisses'])} | {b['missingIPA']} |")
    print("\n".join(table))
    print("CET6-only", len(data["cet6Only"]), "SHA-256", hashlib.sha256(package.read_bytes()).hexdigest())
    reference = compare_netem()
    print("Reference coverage %.2f%%" % (100 * reference["matched"] / reference["unique"]))
    return data, table, reference


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    check()
