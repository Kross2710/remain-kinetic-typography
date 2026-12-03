"""Read-only, deterministic bundled-font cmap and identity evidence."""
import hashlib
import json
from pathlib import Path
from fontTools import __version__
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1] / "assets" / "fonts"
glyphs = "ỪờệừƠ"
rows = []
for filename in ("cormorant-garamond-medium-italic.ttf", "liberation-serif-italic.ttf"):
    path = root / filename
    data = path.read_bytes()
    if filename.startswith("cormorant"):
        assert len(data) == 469436, "Preserve the complete 469436-byte Vietnamese Cormorant font"
    with TTFont(path, lazy=False) as font:
        cmap = font.getBestCmap()
        assert cmap is not None, f"{filename} has no Unicode cmap"
        coverage = []
        for char in glyphs:
            codepoint = ord(char)
            name = cmap.get(codepoint)
            assert name and name != ".notdef", f"{filename} missing U+{codepoint:04X} {char}"
            glyph_id = font.getGlyphID(name)
            assert glyph_id > 0, f"{filename} resolves {char} to .notdef"
            glyph = font["glyf"][name]
            assert glyph.numberOfContours != 0, f"{filename} has blank outline for {char}"
            coverage.append({"glyph": char, "codepoint": f"U+{codepoint:04X}", "name": name, "glyphId": glyph_id, "contours": glyph.numberOfContours})
        rows.append({"file": str(path), "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                     "family": font["name"].getDebugName(1), "subfamily": font["name"].getDebugName(2),
                     "postScriptName": font["name"].getDebugName(6), "coverage": coverage})
assert len(rows) == 2
assert sum(len(row["coverage"]) for row in rows) == 10
print(json.dumps({"passed": True, "fontTools": __version__, "fonts": rows,
                  "passCounts": {"fonts": 2, "cmapAndNonemptyOutlineChecks": 10}}, ensure_ascii=False, indent=2))
