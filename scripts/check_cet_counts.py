"""Check the printed CET totals against the cached PDF, independently of the row grid."""
import csv
from collections import Counter
from hashlib import sha256
import re
import unicodedata

import pymupdf

from lexical_sources import CACHE, SCRIPTS, SOURCES


def main():
    pdf = CACHE / 'cet2016.pdf'
    if not pdf.is_file():
        raise SystemExit('Run scripts/cet.py first to populate the CET PDF cache')
    if sha256(pdf.read_bytes()).hexdigest() != SOURCES[pdf.name][1]:
        raise SystemExit('Unexpected PDF checksum')
    with (SCRIPTS / 'cet-bands.tsv').open(encoding='utf8', newline='') as fp:
        rows = list(csv.DictReader(fp, delimiter='\t'))

    # The first Latin fragment of every headword starts left of x=100.
    # Count these directly, without specifying a y range, row pitch, or rows per page.
    index = []
    with pymupdf.open(pdf) as document:
        for number in range(21, 150):
            tokens = document[number-1].get_text('words')
            printed_page = number - 5
            if not any(t[4].isdigit() and int(t[4]) == printed_page for t in tokens):
                raise SystemExit(f'Unexpected page number on PDF page {number}')
            heads = sorted((y, token) for x, y, _, _, token, *_ in tokens
                           if x < 100 and re.search('[A-Za-z]', token))
            for i, (_, head) in enumerate(heads, start=1):
                index.append((number, i, '6' if head.startswith('★') else '4'))
        totals = [int(t[4]) for t in tokens if t[4].isdigit() and int(t[4]) > 1000]
        description = unicodedata.normalize('NFKC', document[19].get_text())
        if len(totals) != 2 or str(totals[0]) not in description:
            raise SystemExit('Could not confirm the printed totals')
    table_index = [(int(r['pdf-page']), int(r['row']), r['band']) for r in rows]
    if index != table_index:
        raise SystemExit('Table row positions or bands differ from the PDF')
    print('Physical page row counts:', dict(Counter(Counter(n for n, _, _ in index).values())))
    print('Bands:', dict(Counter(band for _, _, band in index)))
    for label, cells, count in [
        ('Heads', [r['head-spellings'] for r in rows], totals[0]),
        ('Derived', [c for r in rows for c in r['derived'].split(';') if c], totals[1]),
    ]:
        forms = [word for cell in cells for word in cell.split('|')]
        sizes = Counter(len(cell.split('|')) for cell in cells)
        print(f'{label}: printed={count}, cells={len(cells)}, difference={count-len(cells)}, '
              f'forms={len(forms)}, unique={len(set(forms))}, forms per cell={dict(sorted(sizes.items()))}')


if __name__ == '__main__':
    main()
