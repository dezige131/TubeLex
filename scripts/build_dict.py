#!/usr/bin/env python3
"""Compile TubeLex offline dictionary and study inventories with Python 3.10+."""
from __future__ import annotations

import csv
import gzip
import io
import json
import re
from collections import Counter, defaultdict

from cet import TABLE
from lexical_rules import ALIASES, COMMON, DEFINITIONS, EXTRA, FORCED, INDEPENDENT, SEPARATE
from lexical_sources import DATA, ROOT, source

VERSION = "2026.12.18"
BOOKS = ("cet4", "cet6", "ky", "ielts", "toefl", "gre")
OUT_FILE = DATA / "ecdict.compact.json.gz"
TAG_BITS = {
    "zk": 1 << 0,      # 中考
    "gk": 1 << 1,      # 高考
    "cet4": 1 << 2,    # 四级
    "cet6": 1 << 3,    # 六级
    "ky": 1 << 4,      # 考研
    "toefl": 1 << 5,   # 托福
    "ielts": 1 << 6,   # 雅思
    "gre": 1 << 7,     # GRE
    "oxford": 1 << 8,  # Oxford 3000
}


def clean_translation(raw: str) -> str:
    """Keep concise, readable Chinese meaning (max 2 POS lines, <= 64 chars)."""
    if not raw:
        return ""
    lines = []
    for line in raw.replace("\\n", "\n").splitlines():
        line = line.strip()
        if not line:
            continue
        # Skip meta notes like "[计]", "[医]" if we already have standard senses
        if line.startswith("[") and lines:
            continue
        # Remove bracketed domain clutter if very long
        if len(line) > 42:
            # Split by Chinese/English comma or semicolon and keep leading meanings
            parts = re.split(r"[,，;；]", line)
            acc = []
            for p in parts:
                p = p.strip()
                if not p:
                    continue
                candidate = "，".join(acc + [p])
                if len(candidate) <= 36 or not acc:
                    acc.append(p)
                else:
                    break
            line = "，".join(acc)
        lines.append(line)
        if len(lines) >= 2:
            break
    joined = "；".join(lines)
    if len(joined) > 68:
        joined = joined[:67] + "…"
    return joined


def parse_int(val: str) -> int:
    try:
        return int(val.strip())
    except Exception:
        return 0


def compute_freq_rank(bnc: int, frq: int) -> int:
    """Return unified frequency rank (smaller = more common; 0 = unranked)."""
    if frq > 0 and bnc > 0:
        # Prefer modern COCA/corpus frq slightly over BNC
        return int(frq * 0.65 + bnc * 0.35)
    if frq > 0:
        return frq
    if bnc > 0:
        return bnc
    return 0


WORD = re.compile(r"[a-z]+(?:[-'][a-z]+)*")
SHAPE = re.compile(r"[a-z]{2,24}")
CET = TAG_BITS["cet4"] | TAG_BITS["cet6"]


def load_cet():
    bands = defaultdict(int)
    aliases = {}
    primary = set()
    with TABLE.open(encoding="utf8", newline="") as handle:
        rows = list(csv.DictReader(handle, delimiter="\t"))
    if len(rows) != 5377:
        raise ValueError("Incomplete CET extract; run python scripts/cet.py")
    for row in rows:
        mask = CET if row["band"] == "4" else TAG_BITS["cet6"]
        for spellings in [row["head-spellings"]] + row["derived"].split(";"):
            if not spellings:
                continue
            word, *others = spellings.lower().split("|")
            for spelling in [word] + others:
                bands[spelling] |= mask
            if spellings == row["head-spellings"]:
                primary.add(word)
            if word not in SEPARATE:
                for variant in others:
                    if word != variant:
                        aliases[variant] = word
    for variant, target in ALIASES.items():
        if variant != target:
            aliases.pop(target, None)
            aliases[variant] = target
    return bands, aliases, primary


def supplement():
    additions = defaultdict(int)
    for tag, data in EXTRA.items():
        for word in data.split():
            additions[word] |= TAG_BITS[tag]
    for tag in ("ky", "toefl"):
        # Use headwords only. Require two source entries for TOEFL to reduce noise.
        words = Counter(line.partition("\t")[0].strip().lower()
                        for line in source(tag + ".txt").read_text(encoding="utf8").splitlines())
        for word, count in words.items():
            if WORD.fullmatch(word) and (tag == "ky" or count >= 2):
                additions[word] |= TAG_BITS[tag]
    return additions


def parse_lexicon(bands, primary, additions):
    words = {}
    labels = defaultdict(int)
    proper = {}
    forward = defaultdict(set)
    reverse = {}
    plurals = set()
    encountered = Counter()
    with source("ecdict.csv").open(encoding="utf8", newline="") as handle:
        for row in csv.DictReader(handle):
            original = row["word"].strip()
            w = original.lower()
            raw = sum(TAG_BITS.get(tag, 0) for tag in set(row["tag"].lower().split()))
            if raw:
                labels[w] |= raw
            if len(w) < 2 and w not in bands:
                continue
            if not WORD.fullmatch(w) and w not in bands and not raw:
                continue
            if w == original and SHAPE.fullmatch(w):
                for pair in row["exchange"].split("/"):
                    kind, _, value = pair.partition(":")
                    if w == value or not SHAPE.fullmatch(value):
                        continue
                    if kind == "0":
                        reverse[w] = value
                    elif kind in {"p", "d", "i", "3", "r", "t", "s"}:
                        forward[value].add(w)
                        if kind == "s":
                            plurals.add((w, value))
            bnc, frq = parse_int(row["bnc"]), parse_int(row["frq"])
            rank = compute_freq_rank(bnc, frq)
            collins = parse_int(row["collins"])
            if original != w and not (raw or w in bands or w in additions or w in DEFINITIONS):
                continue
            if not (raw or row["oxford"] == "1" or collins or w in bands or w in additions
                    or w in DEFINITIONS or 0 < bnc <= 35000 or 0 < frq <= 35000):
                continue
            if w not in bands and not raw and not WORD.fullmatch(w):
                continue
            meaning = clean_translation(row["translation"])
            if not meaning:
                continue
            encountered[w] += 1
            if original != w and w in words:
                continue
            if original != w and w not in COMMON:
                proper[w] = original
            else:
                proper.pop(w, None)
            mask = labels[w] & ~CET | bands.get(w, 0) | additions.get(w, 0)
            if row["oxford"] == "1":
                mask |= TAG_BITS["oxford"]
            if w in primary and 0 < rank <= 1500 and mask & (TAG_BITS["zk"] | TAG_BITS["gk"]):
                mask |= TAG_BITS["ky"]
            phonetic = row["phonetic"].strip()
            if len(phonetic) > 32:
                phonetic = re.split(r"[,;]", phonetic)[0].strip()
            words[w] = [phonetic, meaning, mask, rank, collins]
    for w, pair in DEFINITIONS.items():
        words.setdefault(w, ["", "", bands.get(w, 0) | additions.get(w, 0), 0, 0])[:2] = pair
    return words, labels, proper, forward, reverse, plurals, encountered


def morphology(words, aliases, forward, reverse, plurals):
    # Only merge known inflections with two-way evidence when the surface is
    # itself an examinable dictionary entry. Preserve lexicalized forms.
    candidates = defaultdict(set)
    with source("lemma.en.txt").open(encoding="utf8") as f:
        for line in f:
            left, arrow, right = line.partition("->")
            base = left.split("/")[0].strip().lower()
            if not arrow or base not in words:
                continue
            for raw in right.split(","):
                surface = raw.strip().lower()
                if surface != base and SHAPE.fullmatch(surface):
                    candidates[surface].add(base)
    lemmas = {}
    collisions = []
    for surface in sorted(set(candidates) | set(forward) | set(reverse)):
        if surface in INDEPENDENT:
            continue
        base = reverse.get(surface)
        if base not in words:
            choices = set(w for w in forward[surface] if w in words) or candidates[surface]
            if len(choices) != 1:
                if len(choices) > 1:
                    collisions.append(surface)
                continue
            base = next(iter(choices))
        if surface in words:
            if reverse.get(surface) != base or base not in forward[surface]:
                continue
            entry = words[surface]
            # Protect ranked independent headwords and derived words, except
            # verified noun plurals or unambiguous inflection-only definitions.
            if (base, surface) not in plurals and (entry[2] or entry[4]):
                if not re.search(r"的(?:过去式|过去分词|复数|第三人称单数|现在分词)", entry[1]):
                    continue
        lemmas[surface] = base
    lemmas.update(FORCED)
    aliases = {k: v for k, v in aliases.items() if v in words and k != v}
    combined = {**lemmas, **aliases}
    def canonical(word):
        path = set()
        while word in combined:
            if word in path:
                raise ValueError(f"Cyclic inflection {path}")
            path.add(word)
            word = combined[word]
        return word
    aliases = {k: canonical(k) for k in aliases}
    lemmas = {k: canonical(k) for k in lemmas if k not in aliases}
    for key, base in {**aliases, **lemmas}.items():
        if base not in words:
            raise ValueError(f"Unresolved inflection {key} -> {base}")
        if key in words:
            words[base][2] |= words[key][2]
    return aliases, lemmas, collisions


def package(words, proper, aliases, lemmas):
    # Keep surface entries in the dictionary for legacy imports. Count a
    # canonical key only once per book, regardless of aliases and inflections.
    inventory = {tag: sorted(w for w, e in words.items()
                             if e[2] & TAG_BITS[tag] and w not in lemmas and w not in aliases)
                 for tag in BOOKS}
    payload = {
        "version": 2, "dataVersion": VERSION,
        "stats": {"wordCount": len(words), "lemmaCount": len(lemmas)},
        "words": words, "lemmas": lemmas, "aliases": aliases, "proper": proper,
        "cet6Only": sorted(set(inventory["cet6"]) - set(inventory["cet4"])),
    }
    return payload, inventory


def main():
    bands, aliases, primary = load_cet()
    additions = supplement()
    words, labels, proper, forward, reverse, plurals, encountered = parse_lexicon(bands, primary, additions)
    aliases, lemmas, collisions = morphology(words, aliases, forward, reverse, plurals)
    payload, books = package(words, proper, aliases, lemmas)
    missing = sorted(w for w in bands if w not in words and w not in aliases)
    if missing:
        raise ValueError(f"CET entries without definition or alias: {missing}")
    from lexical_audit import audit
    audit(payload, books, labels, encountered, collisions, reverse, plurals, additions)
    DATA.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", compresslevel=9, mtime=0) as f:
        f.write(raw)
    OUT_FILE.write_bytes(buf.getvalue())
    index = {"version": VERSION, "books": books}
    (ROOT / "src/lib/book-data.json").write_text(
        json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8", newline="\n"
    )
    print(payload["stats"], "gzip", len(buf.getvalue()), "aliases", len(aliases), "proper", len(proper))
    print("books", {k: len(v) for k, v in books.items()})


if __name__ == "__main__":
    main()
