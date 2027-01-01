"""Decode the 2016 CET table. PyMuPDF is needed only to re-extract or verify it."""
from __future__ import annotations

import argparse
import re
from pathlib import Path

from lexical_sources import SCRIPTS, source

TABLE = SCRIPTS / "cet-bands.tsv"
# A hyphen in the PDF uses the glyph fullwidth G; apostrophes use a private glyph.
CANONICAL = {
    "accordingto": "according to", "oughtto": "ought to", "babyboom": "baby boom",
    "babyboomer": "baby boomer", "jetlag": "jet lag", "knowhow": "know-how",
    "coup(d'état)": "coup", "résumé": "resume", "cliché": "cliche", "owingto": "owing to",
    "jewel(l)ery": "jewelry/jewellery",
}
# Suffix notation denotes a replacement, not an appended ending.
SUFFIX = {
    "yse": (3, "yse"), "ise": (3, "ise"), "tre": (3, "tre"), "bre": (3, "bre"),
    "ce": (2, "ce"), "re": (2, "re"), "sy": (2, "sy"), "ice": (3, "ice"),
    "er": (2, "er"), "cius": (4, "cius"), "xion": (5, "xion"),
    "sation": (6, "sation"), "sational": (8, "sational"), "iser": (4, "iser"),
}


def expand(token: str) -> list[str]:
    token = re.sub(r"\d|\s", "", token).replace("Ｇ", "-").replace("．", "").replace("\U001001b3", "'")
    token = CANONICAL.get(token, token)
    forms = []
    for spelling in token.split("/"):
        if spelling.startswith("-"):
            n, ending = SUFFIX[spelling[1:]]
            spelling = forms[0][:-n] + ending
        if "(" in spelling:
            forms.append(re.sub(r"\([^)]*\)", "", spelling))
        forms.append(re.sub(r"[()]", "", spelling))
    return list(dict.fromkeys(forms))


def extract(pdf: Path) -> str:
    import pymupdf
    lines = ["pdf-page\trow\tband\thead-spellings\tderived"]
    with pymupdf.open(str(pdf)) as document:
        for n in range(21, 150):
            # The source table is 42 rows high with up to five lexical cells.
            grid = {}
            for x, y, _, _, token, *_ in document[n - 1].get_text("words"):
                if not (65 < x < 478 and 66 < y < 680):
                    continue
                row = round((y - 72) / 14.17)
                col = round((x - 81) / 84)
                grid.setdefault(row, {}).setdefault(col, []).append(token)
            for row in range(42 if n < 149 else 1):
                cells = grid[row]
                head = "".join(cells[0])
                band = 6 if head.startswith("★") else 4
                main = expand(head.lstrip("★"))
                derived = []
                for col in sorted(cells.keys() - {0}):
                    value = "".join(cells[col])
                    if re.search(r"[a-zA-Z]", value):
                        derived.append("|".join(expand(value)))
                lines.append(f"{n}\t{row+1}\t{band}\t{'|'.join(main)}\t{';'.join(derived)}")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="Update the checked-in normalized table")
    args = parser.parse_args()
    decoded = extract(source("cet2016.pdf"))
    if args.write:
        TABLE.write_text(decoded, encoding="utf8", newline="\n")
    elif decoded != TABLE.read_text(encoding="utf8"):
        raise SystemExit("CET extraction differs; inspect PDF and extractor first")
    print("Verified", len(decoded.splitlines()) - 1, "CET rows, pp. 21-149")
