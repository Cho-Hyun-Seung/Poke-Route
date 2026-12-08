# /// script
# requires-python = ">=3.10"
# dependencies = ["CairoSVG==2.8.2", "Pillow==12.0.0"]
# ///
"""Run `uv run scripts/prepare-type-icons.py` to rebuild the bundled Pokédex symbols."""

from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

import cairosvg
from PIL import Image


# The Pokémon Company's Asia Pokédex pairs each symbol with its type on the
# species pages, e.g. https://sg.portal-pokemon.com/pokedex/0001/ (Grass, Poison).
SOURCE = "https://sg.portal-pokemon.com/public_assets/images/type/type{}.svg"
TYPE_IDS = {
    "normal": 1, "fire": 2, "water": 3, "electric": 4, "grass": 5,
    "fighting": 7, "poison": 8, "ground": 9, "flying": 10, "bug": 12, "rock": 13,
}
OUTPUT = Path(__file__).resolve().parents[1] / "public" / "types"


def pixel_icon(svg):
    # The official 30-unit badge has a two-unit white frame. Use the colored
    # inner tile at game scale so the wing, flame and other small cuts survive.
    png = cairosvg.svg2png(bytestring=svg, output_width=240, output_height=240)
    with Image.open(BytesIO(png)) as badge:
        tile = badge.convert("RGB").crop((16, 16, 224, 224))
    brand = max((count, rgb) for count, rgb in tile.getcolors(tile.width * tile.height)
                if rgb != (255, 255, 255))[1]
    # Keep the original type color, white, and two intermediate edge shades.
    palette = Image.new("P", (1, 1))
    palette.putpalette([round(c + (255 - c) * step / 3) for step in range(4) for c in brand])
    small = tile.resize((16, 16), Image.Resampling.LANCZOS)
    icon = small.quantize(palette=palette, dither=Image.Dither.NONE).convert("RGBA")
    for corner in ((0, 0), (0, 15), (15, 0), (15, 15)):
        icon.putpixel(corner, (0, 0, 0, 0))
    return icon


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, source_id in TYPE_IDS.items():
        with urlopen(SOURCE.format(source_id), timeout=15) as response:
            icon = pixel_icon(response.read())
        icon.save(OUTPUT / f"{name}.png", optimize=True)
