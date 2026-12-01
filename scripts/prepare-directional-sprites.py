"""Extract eight-way walk, idle and attack sprites and their registration from PMD.

Run from any directory with Python 3 and Pillow to refresh the bundled sources.
The regular animation build uses only the prepared PNGs and manifest.
"""

from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import sleep
from urllib.request import urlopen
from xml.etree import ElementTree

from PIL import Image


REPOSITORY = "https://github.com/PMDCollab/SpriteCollab"
RAW = "https://raw.githubusercontent.com/PMDCollab/SpriteCollab"
REVISION = "45a8856335c0ce5332a24ef02e98376b60d3c51c"
ORIGINAL_IMPORT = "61fb49ad8f511e514b12479cf0c2a282a56f3259"
# These four walks have additional community revisions on the newer snapshot.
ORIGINAL_WALKS = {28, 38, 135, 150}
DIRECTIONS = ["s", "se", "e", "ne", "n", "nw", "w", "sw"]
OUTPUT = Path(__file__).resolve().parents[1] / "assets/pokemon/directional-source"

# Match the motions in signature-attacks.mjs to poses actually drawn for each
# species. The same technique can have different source clips on different rigs.
ATTACK_CLIPS = {
    dex: clip for clip, species in {
        "Attack": [1, 4, 17, 19, 20, 21, 22, 23, 24, 29, 32, 33, 34, 42, 58, 61, 62, 76, 78,
                   86, 90, 94, 95, 98, 100, 111, 112, 114, 118, 119, 120, 121, 127, 128, 129,
                   133, 136, 140, 142, 149],
        "Shoot": [2, 3, 5, 6, 7, 8, 9, 10, 11, 37, 39, 40, 41, 43, 44, 46, 47, 48, 49, 52,
                  54, 55, 60, 63, 70, 72, 73, 74, 79, 82, 87, 88, 89, 91, 92, 96, 102, 103,
                  105, 110, 113, 116, 117, 122, 124, 130, 131, 134, 135, 137, 138, 139, 146,
                  148, 150, 151],
        "Strike": [13, 27, 28, 53, 57, 66, 69, 71, 83, 99, 104, 115, 126],
        "FlapAround": [12, 16, 18], "Jab": [15, 85], "Shock": [25, 26],
        "Dance": [35, 36], "RearUp": [38, 77, 144, 147], "Twirl": [14, 45, 101],
        "MultiStrike": [56, 84, 93, 141], "QuickStrike": [59], "SpAttack": [64, 65, 81, 97],
        "Punch": [67, 68, 107, 125], "Shake": [80], "Hop": [30, 31], "Slam": [75],
        "Kick": [106], "Lick": [108], "Gas": [109], "Slice": [123], "Rotate": [132],
        "Stomp": [143], "Emit": [145], "DigOut": [50, 51],
    }.items() for dex in species
}


def download(revision, path):
    url = f"{RAW}/{revision}/{path}"
    for attempt in range(3):
        try:
            with urlopen(url, timeout=20) as response:
                return response.read()
        except OSError:
            if attempt == 2:
                raise
            sleep(attempt + 1)


def action_markers(tile, ground):
    """Decode SpriteCollab's RGB bitmask, including overlapping hand/body points."""
    points = {}
    for pixel, (r, g, b, a) in enumerate(tile.getdata()):
        if a != 255:
            continue
        x, y = pixel % tile.width - ground[0], pixel // tile.width - ground[1]
        if r == g == b == 0:
            points["head"] = [x, y]
        for key, value in (("leftHand", r), ("center", g), ("rightHand", b)):
            if value == 255:
                points[key] = [x, y]
    points.setdefault("head", points["center"])
    return points


def load_clip(clips, motion, read, revision, source, attacking):
    clip = clips[motion]
    while clip.findtext("CopyOf"):
        motion = clip.findtext("CopyOf")
        clip = clips[motion]
    w, h = int(clip.findtext("FrameWidth")), int(clip.findtext("FrameHeight"))
    durations = [int(d.text) for d in clip.findall("Durations/Duration")]

    def layer(kind):
        image = Image.open(BytesIO(read(revision, f"{source}/{motion}-{kind}.png"))).convert("RGBA")
        if image.size != (w * len(durations), h * len(DIRECTIONS)):
            raise ValueError(f"Unexpected {motion}-{kind} grid for {source}")
        return image

    return motion, clip, durations, w, h, layer("Anim"), layer("Shadow"), layer("Offsets") if attacking else None


def make_strip(dex, directory, read=download, resting=False, attacking=False):
    # The original archive has the burrowing pair's two cutscene actions and
    # Charizard's game-drawn Shoot. Later submissions replace these files.
    use_original = dex in ORIGINAL_WALKS or (attacking and dex in {6, 50, 51})
    revision = ORIGINAL_IMPORT if use_original else REVISION
    source = f"sprite/{dex:04d}"
    metadata = ElementTree.fromstring(read(revision, f"{source}/AnimData.xml"))
    clips = {anim.findtext("Name"): anim for anim in metadata.findall(".//Anims/Anim")}
    if attacking:
        motions = [ATTACK_CLIPS[dex]]
        if dex in {50, 51}:
            motions.append("DigIn")
    elif resting:
        motions = ["Idle"]
    else:
        # The birds' action sheets contain a full airborne wingbeat.
        motions = ["Attack" if dex in {17, 18} else "Walk"]

    durations = []
    frame_rows = [[] for _ in DIRECTIONS]
    markers = {key: [[] for _ in DIRECTIONS] for key in ("head", "center", "leftHand", "rightHand")}
    roots = [[] for _ in DIRECTIONS]
    segments = []
    for motion in motions:
        motion, clip, holds, w, h, color, shadows, offsets = load_clip(
            clips, motion, read, revision, source, attacking)
        columns = list(range(len(holds)))
        if motion == "Attack" and not attacking:
            columns = [0, 4, 1, 4]
            durations.extend([8, 6, 8, 6])
        else:
            if motion == "DigOut":
                columns = [0, 4, 5, 8, 11, 13]
            elif motion == "DigIn":
                columns = [0, 4, 8, 9, 10, 11, 12, 14, 16, len(holds) - 1]
            durations.extend(holds[col] for col in columns)
        segments.append({"clip": motion, "columns": columns})

        # Register each pose on its authored ground point; the attack player
        # also gets the original root displacement to reconstruct a lunge.
        for row in range(len(DIRECTIONS)):
            for index, col in enumerate(columns):
                rect = (col * w, row * h, (col + 1) * w, (row + 1) * h)
                image = color.crop(rect)
                bbox = image.getbbox()
                marker = [divmod(i, w) for i, pixel in enumerate(shadows.crop(rect).getdata())
                          if pixel == (255, 255, 255, 255)]
                if not bbox or len(marker) != 1:
                    raise ValueError(f"Expected one figure and ground marker for #{dex} {motion} row {row} frame {col}")
                y, x = marker[0]
                bounds = (bbox[0] - x, bbox[1] - y, bbox[2] - x, bbox[3] - y)
                frame_rows[row].append((image.crop(bbox), bounds))
                if attacking:
                    if index == 0:
                        first_x, first_y = x, y
                    roots[row].append([x - first_x, y - first_y])
                    points = action_markers(offsets.crop(rect), (x, y))
                    for key, rows in markers.items():
                        rows[row].append(points.get(key))
    frames = [frame for row in frame_rows for frame in row]

    def union(rects):
        return [op(rect[i] for rect in rects)
                for i, op in enumerate((min, min, max, max))]

    left, top, right, bottom = union([rect for _, rect in frames])
    width, height = right - left, bottom - top
    sheet = Image.new("RGBA", (width * len(durations), height * len(DIRECTIONS)))
    for i, (image, rect) in enumerate(frames):
        row, col = divmod(i, len(durations))
        sheet.paste(image, (col * width + rect[0] - left, row * height + rect[1] - top))
    sheet.save(directory / f"{dex}.png", optimize=True)
    entry = {
        "width": width, "height": height, "origin": [-left, -top],
        "durations": durations, "revision": revision, "clip": segments[0]["clip"],
    }
    if attacking:
        for key in ("RushFrame", "HitFrame", "ReturnFrame"):
            value = clip.findtext(key)
            entry[key[0].lower() + key[1:]] = int(value) if value is not None else None
        if len(segments) > 1:
            entry["segments"] = segments
            # Contact is the first column where the Pokémon breaks through the ground.
            entry.update(rushFrame=2, hitFrame=10, returnFrame=13)
        entry.update(markers=markers, rootOffsets=roots)
    return entry


def build(resting=False, read=download, attacking=False):
    destination = OUTPUT / "attack" if attacking else (OUTPUT / "idle" if resting else OUTPUT)
    # Beedrill and Dragonair reuse Walk for Idle. Our two airborne birds and
    # the two path-following snakes also rest using their travel rigs.
    ids = [dex for dex in range(1, 152) if not resting or dex not in {15, 17, 18, 23, 24, 148}]
    destination.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as temp:
        directory = Path(temp)
        with ThreadPoolExecutor(max_workers=10) as pool:
            results = list(pool.map(lambda dex: make_strip(dex, directory, read, resting, attacking), ids))
        manifest = {
            "directions": DIRECTIONS,
            "source": REPOSITORY, "credit": "CHUNSOFT",
            "pokemon": {str(dex): result for dex, result in zip(ids, results)},
        }
        if attacking:
            # Keep the large per-frame marker table compact, with one entry per species.
            entries = ",\n".join(f'    "{key}": {json.dumps(value, separators=(",", ":"))}'
                                  for key, value in manifest["pokemon"].items())
            header = json.dumps({key: value for key, value in manifest.items() if key != "pokemon"})
            serialized = header[:-1] + ',\n  "pokemon": {\n' + entries + '\n  }\n}'
        else:
            serialized = json.dumps(manifest, ensure_ascii=False, indent=2)
        (directory / "manifest.json").write_text(serialized + "\n")
        for i in ids:
            (directory / f"{i}.png").replace(destination / f"{i}.png")
        (directory / "manifest.json").replace(destination / "manifest.json")


if __name__ == "__main__":
    build()
    build(resting=True)
    build(attacking=True)
