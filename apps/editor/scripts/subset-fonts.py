"""
Makes the two UI font files of the editor's first load.

VT323 and Silkscreen come from @fontsource as full Latin faces (18 kB and 8 kB). The editor's chrome uses ASCII and a few
punctuation marks, so the first load carries a subset of each (the same outlines and hinting, fewer glyphs); the full faces are
declared too, with a `unicode-range` that covers the rest, and the browser downloads them only when a text uses one of those
characters (a project named "Café"). Run it after upgrading @fontsource (needs `pip install fonttools brotli`):

    python apps/editor/scripts/subset-fonts.py
"""
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
OUT = ROOT / "apps" / "editor" / "src" / "theme" / "fonts"
# ASCII, no-break space, middle dot, en and em dash, curly quotes, bullet, ellipsis.
UNICODES = "U+0020-007E,U+00A0,U+00B7,U+2013-2014,U+2018-201D,U+2022,U+2026"
FACES = {"vt323": "vt323", "silkscreen": "silkscreen"}

for pkg, stem in FACES.items():
    src = next((ROOT / "node_modules" / ".pnpm").glob(f"@fontsource+{pkg}@*/node_modules/@fontsource/{pkg}/files/{stem}-latin-400-normal.woff2"))
    dst = OUT / f"{stem}-ui.woff2"
    subprocess.run(
        [sys.executable, "-m", "fontTools.subset", str(src), f"--unicodes={UNICODES}", "--flavor=woff2", f"--output-file={dst}"],
        check=True,
    )
    print(f"{dst.name}: {src.stat().st_size} -> {dst.stat().st_size} bytes")
