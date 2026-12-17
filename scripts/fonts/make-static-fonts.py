"""Create static font instances from the variable fonts (used by app, PDF and flattener).

Usage: download the upstream variable fonts from google/fonts (ofl/inter/Inter[opsz,wght].ttf,
ofl/inter/Inter-Italic[opsz,wght].ttf, ofl/jetbrainsmono/JetBrainsMono[wght].ttf) into
packages/shared/fonts as Inter-Variable.ttf, Inter-Italic-Variable.ttf and
JetBrainsMono-Variable.ttf, run this script from that directory (needs fonttools and
skia-pathops), then delete the variable files.
"""
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont, OverlapMode

jobs = [
    ("Inter-Variable.ttf", {"opsz": 14, "wght": 400}, "Inter-Regular.ttf", "Regular", 400),
    ("Inter-Variable.ttf", {"opsz": 14, "wght": 500}, "Inter-Medium.ttf", "Medium", 500),
    ("Inter-Variable.ttf", {"opsz": 14, "wght": 600}, "Inter-SemiBold.ttf", "SemiBold", 600),
    ("Inter-Variable.ttf", {"opsz": 14, "wght": 700}, "Inter-Bold.ttf", "Bold", 700),
    ("Inter-Italic-Variable.ttf", {"opsz": 14, "wght": 400}, "Inter-Italic.ttf", "Italic", 400),
    ("Inter-Italic-Variable.ttf", {"opsz": 14, "wght": 600}, "Inter-SemiBoldItalic.ttf", "SemiBold Italic", 600),
    ("JetBrainsMono-Variable.ttf", {"wght": 400}, "JetBrainsMono-Regular.ttf", "Regular", 400),
    ("JetBrainsMono-Variable.ttf", {"wght": 500}, "JetBrainsMono-Medium.ttf", "Medium", 500),
    ("JetBrainsMono-Variable.ttf", {"wght": 700}, "JetBrainsMono-Bold.ttf", "Bold", 700),
]
for src, axes, dst, style, weight in jobs:
    font = TTFont(src)
    family = font["name"].getDebugName(1)
    static = instantiateVariableFont(font, axes, overlap=OverlapMode.REMOVE, updateFontNames=False)
    static["OS/2"].usWeightClass = weight
    name = static["name"]
    for rec in list(name.names):
        if rec.nameID in (1, 2, 4, 6, 16, 17, 25):
            name.removeNames(nameID=rec.nameID)
    ps_family = family.replace(" ", "")
    ps_style = style.replace(" ", "")
    name.setName(family, 1, 3, 1, 0x409)
    name.setName(style, 2, 3, 1, 0x409)
    name.setName(f"{family} {style}", 4, 3, 1, 0x409)
    name.setName(f"{ps_family}-{ps_style}", 6, 3, 1, 0x409)
    static.save(dst)
    print(dst)
