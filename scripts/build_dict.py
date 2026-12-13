#!/usr/bin/env python3
"""
Builds a compact offline English-Chinese dictionary + lemmatization map
from open-source ECDICT (https://github.com/skywind3000/ECDICT, MIT License).

Output: src/public/data/ecdict.compact.json.gz
Format:
{
  "version": 1,
  "stats": { "wordCount": N, "lemmaCount": M },
  "words": {
    "<word>": [phonetic, shortTrans, tagMask, freqRank, collins]
  },
  "lemmas": {
    "<inflected>": "<baseWord>"
  }
}
"""

from __future__ import annotations

import csv
import gzip
import json
import os
import re
import sys
import urllib.request
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / "scripts" / ".cache"
OUT_FILE = ROOT / "src" / "public" / "data" / "ecdict.compact.json.gz"

ECDICT_CSV_URL = "https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv"
LEMMA_TXT_URL = "https://raw.githubusercontent.com/skywind3000/ECDICT/master/lemma.en.txt"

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

WORD_RE = re.compile(r"^[a-z]{2,24}$")

# Very common contractions/interjections/abbreviations we never want flagged
NOISE_WORDS = {
    "uh", "um", "hmm", "hm", "ah", "oh", "eh", "er", "erm", "yeah", "yep",
    "nope", "nah", "ok", "okay", "hey", "hi", "yo", "wow", "whoa", "yay",
    "ouch", "oops", "aha", "haha", "hahaha", "lol", "omg", "wtf", "idk",
    "gonna", "wanna", "gotta", "kinda", "sorta", "dunno", "lemme", "gimme",
    "ain", "aren", "couldn", "didn", "doesn", "hadn", "hasn", "haven",
    "isn", "mightn", "mustn", "needn", "shan", "shouldn", "wasn", "weren",
    "won", "wouldn", "ll", "ve", "re", "em", "ya", "mr", "mrs", "ms", "dr",
    "st", "vs", "etc", "eg", "ie", "al", "et", "tv", "id", "pc", "ai",
}


def download_if_needed(url: str, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 100_000:
        print(f"[cache hit] {dest.name} ({dest.stat().st_size / 1024 / 1024:.2f} MB)")
        return dest
    print(f"[downloading] {url} -> {dest}")
    req = urllib.request.Request(url, headers={"User-Agent": "TubeLex-DictBuilder/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(dest, "wb") as f:
        total = int(resp.headers.get("Content-Length", "0") or 0)
        read = 0
        while True:
            chunk = resp.read(256 * 1024)
            if not chunk:
                break
            f.write(chunk)
            read += len(chunk)
            if total:
                pct = read * 100 / total
                print(f"\r  {read / 1024 / 1024:.1f} / {total / 1024 / 1024:.1f} MB ({pct:.0f}%)", end="", flush=True)
        print()
    return dest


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


def main() -> None:
    csv_path = download_if_needed(ECDICT_CSV_URL, CACHE_DIR / "ecdict.csv")
    lemma_path = download_if_needed(LEMMA_TXT_URL, CACHE_DIR / "lemma.en.txt")

    words: dict[str, list] = {}
    exchange_map: dict[str, str] = {}
    tag_counter: Counter[str] = Counter()

    print("[parsing] ecdict.csv ...")
    with open(csv_path, "r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            raw_word = (row.get("word") or "").strip()
            if not raw_word or not WORD_RE.match(raw_word):
                continue
            if raw_word in NOISE_WORDS:
                continue

            translation = clean_translation(row.get("translation") or "")
            if not translation:
                continue

            # Skip pure cross-reference stubs like "xxx的过去式" for lemma candidates,
            # though we still extract exchange links below!
            exchange = (row.get("exchange") or "").strip()
            if exchange:
                # Format examples:
                # 0:go/1:p  -> raw_word is inflection of 'go'
                # p:went/d:gone/i:going/3:goes -> children of raw_word
                base_lemma = None
                for seg in exchange.split("/"):
                    if ":" not in seg:
                        continue
                    k, v = seg.split(":", 1)
                    v = v.strip().lower()
                    if not WORD_RE.match(v):
                        continue
                    if k == "0" and v != raw_word:
                        base_lemma = v
                    elif k in ("p", "d", "i", "3", "r", "t", "s") and v != raw_word:
                        exchange_map.setdefault(v, raw_word)
                if base_lemma:
                    exchange_map[raw_word] = base_lemma

            tags_raw = (row.get("tag") or "").lower().split()
            tag_mask = 0
            for t in tags_raw:
                if t in TAG_BITS:
                    tag_mask |= TAG_BITS[t]
                    tag_counter[t] += 1

            oxford = parse_int(row.get("oxford") or "0")
            if oxford == 1:
                tag_mask |= TAG_BITS["oxford"]
                tag_counter["oxford"] += 1

            collins = parse_int(row.get("collins") or "0")
            bnc = parse_int(row.get("bnc") or "0")
            frq = parse_int(row.get("frq") or "0")
            freq_rank = compute_freq_rank(bnc, frq)

            # Decide whether to include in compact dictionary:
            # Keep exam words, oxford/collins words, and top 35,000 corpus words
            keep = (
                tag_mask != 0
                or collins >= 1
                or (0 < bnc <= 35000)
                or (0 < frq <= 35000)
            )
            if not keep:
                continue

            # Exclude pure inflection-only entries if they have no tags and translation
            # just says "xxx的过去式/复数/现在分词"
            if tag_mask == 0 and collins == 0 and re.match(
                r"^[a-zA-Z\s]+的(过去式|过去分词|现在分词|复数|第三人称单数|比较级|最高级)",
                translation,
            ):
                continue

            phonetic = (row.get("phonetic") or "").strip()
            # Keep first phonetic if multiple separated by comma/semicolon
            if len(phonetic) > 32:
                phonetic = re.split(r"[,;]", phonetic)[0].strip()

            words[raw_word] = [phonetic, translation, tag_mask, freq_rank, collins]

    print(f"[parsed] kept {len(words)} words. Tag distribution: {dict(tag_counter)}")

    # Parse lemma.en.txt (format: "base/freq -> form1,form2,...")
    lemmas: dict[str, str] = {}
    print("[parsing] lemma.en.txt ...")
    with open(lemma_path, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith(";") or "->" not in line:
                continue
            left, right = line.split("->", 1)
            base = left.split("/")[0].strip().lower()
            if base not in words:
                continue
            for form in right.split(","):
                form = form.strip().lower()
                if WORD_RE.match(form) and form != base:
                    # Only map form -> base if form itself isn't an independent core exam/collins headword
                    # OR if form is clearly an inflection not in words
                    if form not in words:
                        lemmas[form] = base
                    else:
                        # If form IS in words, still map if it has no exam tag & low collins
                        # e.g., "running" vs "ran" ("ran" should map to "run", "buildings" -> "building")
                        f_entry = words[form]
                        if f_entry[2] == 0 and f_entry[4] == 0:
                            lemmas[form] = base

    # Merge exchange_map from ECDICT (especially good for irregular verbs/comparatives)
    for form, base in exchange_map.items():
        if base in words and form != base and form not in lemmas:
            if form not in words:
                lemmas[form] = base
            else:
                f_entry = words[form]
                # Map inflected form to base if the form is unranked/stubbed
                if f_entry[2] == 0 and f_entry[4] == 0:
                    lemmas[form] = base

    # Also ensure key irregular verb/plural forms ALWAYS map to their base word
    # even if they happen to have an entry in ECDICT (e.g., "went" -> "go", "saw" -> leave "saw" since it's a noun too? No, better check carefully!)
    # Notice: if form is a high-frequency word itself like "left", "building", "saw", "felt", keeping its own dictionary entry prevents wrong definitions!
    # While purely inflected forms like "went", "brought", "taught", "caught", "bought", "children", "mice", "teeth", "feet", "women", "men" should map cleanly if not independent headwords.

    print(f"[lemmas] total inflection mappings: {len(lemmas)}")

    payload = {
        "version": 1,
        "stats": {
            "wordCount": len(words),
            "lemmaCount": len(lemmas),
        },
        "words": words,
        "lemmas": lemmas,
    }

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(OUT_FILE, "wb", compresslevel=9) as gz:
        gz.write(raw_bytes)

    gz_size = OUT_FILE.stat().st_size
    print(
        f"[done] wrote {OUT_FILE.relative_to(ROOT)} "
        f"(raw: {len(raw_bytes) / 1024 / 1024:.2f} MB, gzip: {gz_size / 1024 / 1024:.2f} MB)"
    )


if __name__ == "__main__":
    main()
