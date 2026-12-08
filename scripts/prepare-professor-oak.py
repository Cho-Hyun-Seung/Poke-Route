"""Rebuild both Professor Oak sprites with Python 3 and Pillow.

Pass --references DIR to also save the source sprite and the TCGdex design
reference used for the dialogue portrait. The game uses the bundled artwork.
"""

import argparse
import base64
from bisect import bisect_right
from io import BytesIO
import json
from pathlib import Path
from urllib.request import urlopen

from PIL import Image, ImageDraw, ImageOps


REVISION = "ce6406d8c2eaf46d543c8a2606de0c3cb1951982"
SPRITE = ("https://api.github.com/repos/pret/pokefirered/contents/"
          f"graphics/oak_speech/oak/pic.png?ref={REVISION}")
CARD = "https://api.tcgdex.net/v2/en/cards/base1-88"
OUTPUT = Path(__file__).resolve().parents[1] / "public/oak"

# FireRed palette indices on the left, the research lab's colors on the right.
RAMPS = {
    97: ("f7cca0", "e7b284", "cf916e", "765752"),             # skin
    103: ("b6ab81", "938866", "645f4f"),                      # khakis
    107: ("d4d9c7", "9eafa4", "647973", "f5efda", "343e43"), # coat and outline
    113: ("b07983", "915e70", "6d4b5b"),                      # shirt
    116: ("dfe3d7", "c6cec2", "a7b3ac", "919f9c", "677777"), # silver hair
    121: ("574b47",),                                         # shoes
}

# Tracings in the illustration crop (172, 187, 440, 457) of the Base Set scan.
# The silhouette excludes the card border and the printed shadow behind Oak.
SILHOUETTE = [
    (93, 7), (113, 16), (128, 24), (157, 31), (176, 40), (184, 51), (190, 67),
    (191, 82), (187, 101), (188, 104), (196, 112), (200, 121), (192, 133),
    (181, 144), (177, 146), (177, 156), (162, 168), (154, 174), (164, 179),
    (183, 187), (212, 200), (232, 210), (243, 228), (251, 245), (259, 269),
    (13, 269), (22, 242), (30, 226), (30, 216), (40, 212), (46, 202),
    (52, 202), (58, 197), (77, 190), (94, 182), (104, 174), (109, 172),
    (94, 165), (84, 159), (82, 143), (78, 143), (66, 134), (59, 128),
    (59, 123), (64, 111), (70, 104), (70, 99), (54, 73), (69, 69),
    (68, 65), (52, 43), (76, 38), (72, 34), (98, 29), (90, 22), (97, 21),
]
FACE = [
    (68, 56), (177, 56), (189, 102), (203, 120), (183, 149), (177, 150),
    (176, 159), (154, 175), (153, 184), (156, 203), (121, 218), (105, 203),
    (106, 185), (110, 174), (85, 164), (82, 145), (69, 143), (57, 131), (57, 117),
]
HAIR = [
    (0, 0), (268, 0), (268, 99), (188, 104), (177, 116), (172, 98),
    (171, 72), (164, 64), (138, 68), (133, 73), (126, 70), (128, 82),
    (120, 69), (88, 63), (83, 73), (81, 90), (80, 117), (73, 109), (0, 105),
]
EYES = [[(91, 114), (110, 118), (107, 128), (95, 129)],
        [(142, 116), (164, 110), (161, 126), (146, 128)]]

# Each ramp maps the scan's brightness to the lab's ink, midtones and highlights.
PORTRAIT_RAMPS = {
    "coat":  ([74, 121, 166, 208, 241],     "343e43 627670 95a59a bdcbbd e0e4cf f5efda"),
    "skin":  ([66, 111, 153, 195, 231, 250], "343e43 755852 ac7960 d29972 e9b589 f7cca0 fae0b3"),
    "hair":  ([72, 125, 168, 199, 230],      "343e43 657974 91a098 adb9aa c8ceba dfe3d5"),
    "eyes":  ([90, 157, 200],                "343e43 756965 c7c9ba fff5db"),
    "plum":  ([58, 98, 145, 191],            "343e43 664858 885b70 aa7583 c6959b"),
}


def download(url):
    with urlopen(url, timeout=20) as response:
        return response.read()


def standing_sprite(source):
    with Image.open(BytesIO(source)) as indexed:
        sprite = ImageOps.mirror(indexed.crop(indexed.getbbox()))
    height = 54
    width = round(sprite.width * height / sprite.height)
    sprite = sprite.resize((width, height), Image.Resampling.NEAREST)

    # Redraw the brows and eye whites lost between sampling rows at scene scale.
    eyes = Image.frombytes("P", (8, 3), bytes((
        100, 100, 100, 97, 97, 97, 100, 100,
        98, 98, 100, 97, 97, 98, 98, 98,
        110, 111, 98, 97, 97, 110, 111, 98,
    )))
    sprite.paste(eyes, (10, 6))
    palette = sprite.getpalette()
    for start, colors in RAMPS.items():
        for index, color in enumerate(colors, start):
            palette[index * 3:index * 3 + 3] = bytes.fromhex(color)
    sprite.putpalette(palette)
    sprite.info["transparency"] = 0
    return sprite.convert("RGBA")


def dialogue_portrait(source):
    with Image.open(BytesIO(source)) as card:
        if card.size != (600, 825):
            raise ValueError("The TCGdex scan has changed. Check the portrait tracing.")
        art = card.convert("RGB").crop((172, 187, 440, 457))

    silhouette = Image.new("L", art.size)
    ImageDraw.Draw(silhouette).polygon(SILHOUETTE, fill=255)
    regions = Image.new("L", art.size)
    draw = ImageDraw.Draw(regions)
    draw.polygon(FACE, fill=1)
    draw.polygon(HAIR, fill=2)
    for eye in EYES:
        draw.polygon(eye, fill=3)

    bounds = silhouette.getbbox()
    size = (64, 68)
    art = art.crop(bounds).resize(size, Image.Resampling.LANCZOS)
    silhouette = silhouette.crop(bounds).resize(size, Image.Resampling.BOX)
    regions = regions.crop(bounds).resize(size, Image.Resampling.NEAREST)
    result = Image.new("RGBA", size)
    for y in range(result.height):
        for x in range(result.width):
            if silhouette.getpixel((x, y)) < 128:
                continue
            r, g, b = art.getpixel((x, y))
            material = ("coat", "skin", "hair", "eyes")[regions.getpixel((x, y))]
            if material == "coat":
                if r > g + 12 and g > b + 15 and y > size[1] * .74:
                    material = "skin"  # fingers holding the book
                elif r > g + 16:
                    material = "plum"  # shirt and book cover
            thresholds, swatches = PORTRAIT_RAMPS[material]
            shade = bisect_right(thresholds, .299 * r + .587 * g + .114 * b)
            color = bytes.fromhex(swatches.split()[shade])
            result.putpixel((x, y), (*color, 255))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--references", type=Path, metavar="DIR")
    args = parser.parse_args()

    metadata = json.loads(download(SPRITE))
    source = base64.b64decode(metadata["content"])
    card = json.loads(download(CARD))
    if card["id"] != "base1-88" or card["name"] != "Professor Oak":
        raise ValueError("Unexpected design reference from TCGdex")
    art = download(card["image"] + "/high.png")
    standing = standing_sprite(source)
    portrait = dialogue_portrait(art)
    if args.references:
        args.references.mkdir(parents=True, exist_ok=True)
        (args.references / "professor-oak-card.png").write_bytes(art)
        (args.references / "professor-oak-firered.png").write_bytes(source)

    standing.save(OUTPUT / "professor-standing.png", optimize=True)
    portrait.save(OUTPUT / "professor.png", optimize=True)


if __name__ == "__main__":
    main()
