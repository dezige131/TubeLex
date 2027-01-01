"""Validate WXT outputs, then create reproducible extension archives."""
from pathlib import Path
import json
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.output'
version = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['version']
data = ROOT / 'src/public/data'
for target, mv in [('chrome', 3), ('edge', 3), ('firefox', 2)]:
    folder = OUT / f'{target}-mv{mv}'
    manifest = json.loads((folder / 'manifest.json').read_text(encoding='utf-8'))
    assert manifest['version'] == version and manifest['manifest_version'] == mv, target
    optional = manifest['optional_host_permissions' if mv == 3 else 'optional_permissions']
    assert 'https://*/*' in optional
    assert 'storage' in manifest['permissions']
    for name in ['ecdict.compact.json.gz', 'LICENSE-ECDICT.txt', 'LICENSE-english-vocabulary.txt']:
        assert (folder / 'data' / name).read_bytes() == (data / name).read_bytes(), name
    archive = OUT / f'tubelex-{version}-{target}.zip'
    with ZipFile(archive, 'w') as z:
        for file in sorted(folder.rglob('*')):
            if file.is_file():
                entry = ZipInfo(file.relative_to(folder).as_posix())
                entry.external_attr = 0o100644 << 16
                z.writestr(entry, file.read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(archive) as z:
        assert z.testzip() is None
        for filename in ['manifest.json', 'background.js', 'popup.html', 'options.html',
                         'content-scripts/youtube.js', 'youtube-main-bridge.js']:
            assert z.getinfo(filename).file_size > 0
        print(archive.name, len(z.namelist()), 'files', archive.stat().st_size, 'bytes')
