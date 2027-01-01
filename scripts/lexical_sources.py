"""Pin each external input by SHA-256; cached builds do not need a network."""

from __future__ import annotations

import hashlib
import urllib.request
from pathlib import Path
from urllib.parse import quote

SCRIPTS = Path(__file__).resolve().parent
CACHE = SCRIPTS / ".cache"
ROOT = SCRIPTS.parent
DATA = ROOT / "src" / "public" / "data"
ECDICT = "https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/"
VOCAB = "https://raw.githubusercontent.com/KyleBing/english-vocabulary/731240a848dca14e2cf17510f384312b788863c1/"
SOURCES = {
    "ecdict.csv": (ECDICT + "ecdict.csv", "d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc"),
    "lemma.en.txt": (ECDICT + "lemma.en.txt", "e255b097404e3e0052060e2ddf6e15a1414f577071d63d51d2ca0ce9dacee0fc"),
    "ky.txt": (VOCAB + quote("5 考研-乱序.txt"), "8a88f5cc466ec18f86f389460e986530444083f5801a131693a057b6b6a5ab17"),
    "toefl.txt": (VOCAB + quote("6 托福-乱序.txt"), "f7028faff8298e1f75421800b8370014f58fa1a76f0724aa5590b220b36bb516"),
    "cet2016.pdf": ("https://cet.neea.edu.cn/res/Home/1704/55b02330ac17274664f06d9d3db8249d.pdf",
                    "9166d3c03b7bc43abd9d9df91bd2ef8085b4419286f1e5ca100dea68f3cfd1f1"),
    # Validation only. The regular builder never loads this dataset.
    "netem2024.json": ("https://raw.githubusercontent.com/exam-data/NETEMVocabulary/master/netem_full_list.json",
                       "96a2682b3e5b110451f5aa1b19a76305aabeeab65f2436aba121103a93bb2b6a"),
}


def source(name: str) -> Path:
    CACHE.mkdir(exist_ok=True)
    path = CACHE / name
    url, expected = SOURCES[name]
    if path.exists():
        content = path.read_bytes()
    else:
        print("Downloading", url)
        req = urllib.request.Request(url, headers={"User-Agent": "TubeLex-DictBuilder/2.0"})
        with urllib.request.urlopen(req, timeout=120) as response:
            content = response.read()
    if hashlib.sha256(content).hexdigest() != expected:
        raise ValueError(f"{name}: SHA-256 mismatch. Check source and version before rebuilding.")
    if not path.exists():
        path.write_bytes(content)
    return path
