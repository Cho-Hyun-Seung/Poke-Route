"""Prepare the shiny color tables and registered PMD sheets using Python and Pillow.

Run after prepare-directional-sprites.py. Pass --cache DIR to reuse upstream
files on subsequent runs. The game build uses only the bundled results.
"""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from importlib import import_module
import json
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

sprites = import_module("prepare-directional-sprites")
CLIPS = {"travel": "", "idle": "idle", "attack": "attack"}


def credit_names(data):
    return {key: name or key for name, key, *_ in
            (line.split("\t") for line in data.decode("utf-8-sig").splitlines()[1:])}


def artists_for(data, names, clips):
    artists = set()
    for line in data.decode("utf-8-sig").splitlines():
        fields = line.split("\t")
        if len(fields) < 2:
            continue
        # The original import recorded two fields. Newer credit rows also
        # specify withdrawn revisions and the animations the credit covers.
        if len(fields) >= 5 and (fields[2] != "CUR" or not clips.intersection(fields[4].split(","))):
            continue
        artists.add(names.get(fields[1], fields[1]))
    return artists


def prepare_species(dex, read, names, ordinary, stage):
    prefix = f"sprite/{dex:04d}/"
    variants = {}
    evidence = defaultdict(Counter)
    revisions = defaultdict(set)
    for motion, folder in CLIPS.items():
        meta = ordinary[motion].get(str(dex))
        if not meta:
            continue
        # The DigIn and DigOut cutscene drawings and their matching shinies
        # are archived under their original base form in the older revision.
        shiny_revision = sprites.ORIGINAL_IMPORT if dex in {50, 51} and motion == "attack" else sprites.REVISION

        def variant_source(revision, path):
            if path.endswith("-Anim.png"):
                filename = path.removeprefix(prefix)
                revisions[shiny_revision].add(filename.removesuffix("-Anim.png"))
                return read(shiny_revision, prefix + "0000/0001/" + filename)
            return read(revision, path)

        output = stage / "shiny" / motion
        variant = sprites.make_strip(dex, output, variant_source, resting=motion == "idle", attacking=motion == "attack")
        if variant != meta:
            raise ValueError(f"Changed registration for #{dex} {motion}")
        base_png = sprites.OUTPUT / folder / f"{dex}.png"
        dst = output / f"{dex}.png"
        with Image.open(base_png) as base, Image.open(dst) as shiny:
            base, shiny = base.convert("RGBA"), shiny.convert("RGBA")
            if base.size != shiny.size or base.getchannel("A").tobytes() != shiny.getchannel("A").tobytes():
                raise ValueError(f"Changed silhouette for #{dex} {motion}")
            pairs = Counter((a[:3], b[:3]) for a, b in zip(base.getdata(), shiny.getdata()) if a[3])
        for (before, after), count in pairs.items():
            evidence[before][after] += count
        variants[motion] = (dst, pairs)

    palette = {rgb: colors.most_common(1)[0][0] for rgb, colors in evidence.items()}
    artists = set()
    for rev, clips in revisions.items():
        artists.update(artists_for(read(rev, prefix + "0000/0001/credits.txt"), names, clips))
    entry = {"colors": {bytes(k).hex(): bytes(v).hex() for k, v in sorted(palette.items())},
             "artists": sorted(artists)}
    if not artists:
        raise ValueError(f"Missing artist credit for #{dex}")
    for motion, (dst, pairs) in variants.items():
        if any(palette[before] != after for before, after in pairs):
            entry.setdefault("images", {})[motion] = dst.relative_to(stage).as_posix()
    return entry


def prepare(cache, stage):
    def read(revision, path):
        filename = cache / revision / path
        if not filename.exists():
            data = sprites.download(revision, path)
            filename.parent.mkdir(parents=True, exist_ok=True)
            filename.write_bytes(data)
            return data
        return filename.read_bytes()

    for motion in CLIPS:
        (stage / "shiny" / motion).mkdir(parents=True)
    names = credit_names(read(sprites.REVISION, "credit_names.txt"))
    ordinary = {motion: json.loads((sprites.OUTPUT / folder / "manifest.json").read_text())["pokemon"]
                for motion, folder in CLIPS.items()}
    with ThreadPoolExecutor(max_workers=12) as pool:
        ids = range(1, 152)
        entries = dict(zip(ids, pool.map(lambda n: prepare_species(n, read, names, ordinary, stage), ids)))
    manifest = {"source": sprites.REPOSITORY, "revision": sprites.REVISION,
                "archivedAttackRevision": sprites.ORIGINAL_IMPORT, "pokemon": entries}
    name = "shiny-palettes.json"
    (stage / name).write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    for entry in entries.values():
        for relative in entry.get("images", {}).values():
            destination = sprites.OUTPUT / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            (stage / relative).replace(destination)
    (stage / name).replace(sprites.OUTPUT / name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path)
    args = parser.parse_args()
    with TemporaryDirectory(dir=sprites.OUTPUT.parent) as temp:
        stage = Path(temp)
        prepare(args.cache or stage / "cache", stage)
