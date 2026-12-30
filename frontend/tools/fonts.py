"""Trim Anek Latin (SIL OFL 1.1) to the widths, weights and signs the shop uses.

    pip install fonttools brotli
    python tools/fonts.py

The rupee sign sits in the large extended file, so every price used to pull all
of it in. It gets a file of its own here.
"""

from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).parents[1]
SOURCE = ROOT / "node_modules/@fontsource-variable/anek-latin/files"
LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x2013, 0x2014]
LATIN += [0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x2212]

for source, target, signs in (
    ("latin", "anek", LATIN),
    ("latin-ext", "anek-rupee", [0x20B9]),
):
    font = TTFont(SOURCE / f"anek-latin-{source}-wdth-normal.woff2")
    font = instantiateVariableFont(font, {"wght": (400, 820), "wdth": (80, 125)})
    options = Options(flavor="woff2", layout_features=["kern", "liga", "tnum", "mark"])
    subset = Subsetter(options)
    subset.populate(unicodes=signs)
    subset.subset(font)
    font.flavor = "woff2"
    path = ROOT / f"src/fonts/{target}.woff2"
    path.parent.mkdir(exist_ok=True)
    font.save(path)
    print(path.name, path.stat().st_size)
