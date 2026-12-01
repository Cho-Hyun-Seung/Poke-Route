import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { bakeDirectionalAnimations, attackAtlas, idleAtlas, moveAtlas } from './directional-travel.mjs';
import { signatureAttack } from './signature-attacks.mjs';
import { renderAttackEffect, effectAtlas, directionalEffectAtlas, renderDirectionalEffect, effectDrawsBehind } from './attack-effects.mjs';

// Run with Node.js 22.15+ and FFmpeg. Pass an output directory to bake a preview build.
const outputDirectory = resolve(process.argv[2] ?? fileURLToPath(
    new URL('../assets/pokemon/gen-1-animations/', import.meta.url),
));
const pokemonCount = 151;

const moveGroups = {
    quadruped: [1, 2, 19, 20, 29, 30, 32, 33, 37, 38, 53, 58, 59, 77, 78, 79, 111, 128, 133, 135, 136],
    biped: [4, 5, 7, 8, 16, 21, 25, 26, 27, 35, 44, 45, 52, 54, 55, 56, 57, 61, 62, 64, 65, 66, 67, 68, 69, 83, 84, 85, 94, 96, 97, 104, 105, 106, 107, 108, 112, 113, 114, 115, 122, 124, 125, 126, 127, 150],
    hopper: [10, 11, 13, 14, 28, 36, 39, 40, 43, 48, 102],
    heavy: [3, 9, 31, 34, 76, 80, 103, 143, 149],
    crawler: [46, 47, 74, 75, 86, 87, 88, 89, 90, 91, 98, 99, 132, 138, 139, 140, 141],
    slither: [23, 24, 95],
    flyer: [6, 12, 15, 17, 18, 22, 41, 42, 49, 123, 142, 144, 145, 146],
    hover: [63, 70, 71, 81, 82, 92, 93, 109, 110, 137, 151],
    swimmer: [60, 72, 73, 116, 117, 118, 119, 120, 121, 129, 130, 131, 134, 147, 148],
    burrow: [50, 51],
    roller: [100, 101],
};

function indexGroups(groups) {
    const index = {};
    for (const [style, ids] of Object.entries(groups)) {
        for (const id of ids) {
            if (index[id]) throw new Error('ID ' + id + ' listed under two styles');
            index[id] = style;
        }
    }
    for (let id = 1; id <= 151; id++) {
        if (!index[id]) throw new Error('Missing style for ID ' + id);
    }
    return index;
}

const manifest = {
    version: 1,
    frameWidth: 144,
    frameHeight: 120,
    columns: 8,
    rows: 4,
    origin: { x: 76, y: 107 },
    nativeFacing: 'left',
    effectAtlas, directionalEffectAtlas, attackAtlas, moveAtlas, idleAtlas, poseTransitions: [],
    clips: {
        idle: { startFrame: 0, frameCount: 8, loop: true },
        move: { startFrame: 8, frameCount: 12, loop: true },
        attack: { startFrame: 20, frameCount: 12, loop: false },
    },
    pokemon: {},
};

const impactFrame = 6;
const sheetWidth = manifest.columns * manifest.frameWidth;
const sheetHeight = manifest.rows * manifest.frameHeight;
function pngChunk(type, data) {
    const chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length);
    chunk.write(type, 4, 4, 'ascii');
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return chunk;
}

function encodeSheet(pixels, width = sheetWidth, height = sheetHeight) {
    const colors = new Map();
    const palette = [];
    const indexes = Buffer.alloc(pixels.length / 4);
    for (let i = 0; i < indexes.length; i++) {
        const rgba = pixels.readUInt32LE(i * 4);
        if (!colors.has(rgba)) {
            colors.set(rgba, palette.length);
            palette.push(rgba);
        }
        indexes[i] = colors.get(rgba);
    }

    const indexed = palette.length <= 256;
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = indexed ? 3 : 6;
    const chunks = [pngChunk('IHDR', header)];

    if (indexed) {
        const rgb = Buffer.alloc(palette.length * 3);
        const alpha = Buffer.alloc(palette.length);
        for (const [index, rgba] of palette.entries()) {
            rgb[index * 3] = rgba & 255;
            rgb[index * 3 + 1] = rgba >>> 8 & 255;
            rgb[index * 3 + 2] = rgba >>> 16 & 255;
            alpha[index] = rgba >>> 24;
        }
        chunks.push(pngChunk('PLTE', rgb), pngChunk('tRNS', alpha));
    }

    const source = indexed ? indexes : pixels;
    const rowBytes = width * (indexed ? 1 : 4);
    const lines = Buffer.alloc((rowBytes + 1) * height);
    for (let y = 0; y < height; y++) {
        source.copy(lines, y * (rowBytes + 1) + 1, y * rowBytes, (y + 1) * rowBytes);
    }
    chunks.push(pngChunk('IDAT', deflateSync(lines, { level: 9 })), pngChunk('IEND', Buffer.alloc(0)));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
}

function clipRects(sheet, atlas, first, count) {
    const {frameWidth,frameHeight,columns} = atlas, stride = columns*frameWidth;
    return Array.from({length:count},(_,i) => {
        const offset = first+i, sx = offset%columns*frameWidth, sy = Math.floor(offset/columns)*frameHeight;
        let left=frameWidth, right=0, top=frameHeight, bottom=0;
        for (let y=0;y<frameHeight;y++) for (let x=0;x<frameWidth;x++) {
            if (!sheet[((sy+y)*stride+sx+x)*4+3]) continue;
            left=Math.min(left,x); right=Math.max(right,x+1);
            top=Math.min(top,y); bottom=Math.max(bottom,y+1);
        }
        return right>left ? [left,top,right,bottom] : null;
    });
}

function attackExtent(actorRects, fxRects, anchors, origin) {
    const rects = [...actorRects];
    fxRects.forEach((rect,i) => {
        if (!rect) return;
        const dx = anchors[i][0]-origin.x, dy = anchors[i][1]-origin.y;
        rects.push([rect[0]+dx,rect[1]+dy,rect[2]+dx,rect[3]+dy]);
    });
    return [Math.min(...rects.map(r=>r[0])),Math.min(...rects.map(r=>r[1])),
        Math.max(...rects.map(r=>r[2])),Math.max(...rects.map(r=>r[3]))];
}

function unionBounds(rects) {
    return [Math.min(...rects.map(r => r[0])), Math.min(...rects.map(r => r[1])),
        Math.max(...rects.map(r => r[2])), Math.max(...rects.map(r => r[3]))];
}

// A single registration for the three west-facing clips keeps planted feet in the
// same place when an existing client changes animation using the original sheet.
function writeLegacyDirections(sheet, moveWest, idleWest, attackWest) {
    const {frameWidth:w, frameHeight:h} = manifest;
    const cell = {frameWidth:w, frameHeight:h, columns:1};
    const [l,t,r,b] = unionBounds([...moveWest, ...idleWest, ...attackWest].map(frame => clipRects(frame, cell, 0, 1)[0]));
    const dx = Math.max(1-l, Math.min(w-r-1, manifest.origin.x - moveAtlas.origin.x));
    const dy = Math.max(1-t, Math.min(h-b-1, manifest.origin.y - moveAtlas.origin.y));
    for (const [clip, frames] of [[manifest.clips.idle,idleWest], [manifest.clips.move,moveWest], [manifest.clips.attack,attackWest]]) {
        for (const [offset, frame] of frames.entries()) {
            const index = clip.startFrame + offset;
            const sx = (index % manifest.columns) * w, sy = Math.floor(index / manifest.columns) * h;
            for (let y = 0; y < h; y++) {
                const dest = ((sy+y)*sheetWidth+sx)*4;
                sheet.fill(0, dest, dest+w*4);
                const srcY = y-dy;
                if (srcY >= t && srcY < b) frame.copy(sheet, dest+(l+dx)*4, (srcY*w+l)*4, (srcY*w+r)*4);
            }
        }
    }
    return [dx, dy];
}

// Ship the continuous turning renderer alongside the baked eight-direction fallback.
const runtimeFiles = ['serpent-travel.mjs', 'serpent-heads.mjs'];
const bodyFolders = ['sheets', 'idle', 'travel', 'attack'];

function writeBodySheets(directory, id, poses, prefix = '') {
    const images = { image: prefix + 'sheets/' + id + '.png', idle: prefix + poses.idle.timing.image,
        move: prefix + poses.timing.image, attack: prefix + 'attack/' + id + '.png' };
    const sheet = Buffer.alloc(sheetWidth * sheetHeight * 4);
    const [dx, dy] = writeLegacyDirections(sheet, poses.west, poses.idle.west, poses.attack.west);
    writeFileSync(resolve(directory, images.image), encodeSheet(sheet));
    for (const [path, pixels, atlas] of [
        [images.move, poses.atlas, moveAtlas], [images.idle, poses.idle.atlas, idleAtlas],
        [images.attack, poses.attack.atlas, attackAtlas],
    ]) {
        writeFileSync(resolve(directory, path), encodeSheet(pixels,
            atlas.columns * atlas.frameWidth, atlas.rows * atlas.frameHeight));
    }
    return { images, sheet, dx, dy };
}

function build(directory) {
    const moves = indexGroups(moveGroups);
    const palettes = JSON.parse(readFileSync(new URL('../assets/pokemon/directional-source/shiny-palettes.json', import.meta.url), 'utf8')).pokemon;
    mkdirSync(resolve(directory, 'runtime'), { recursive: true });
    for (const name of runtimeFiles) {
        copyFileSync(new URL('./' + name, import.meta.url), resolve(directory, 'runtime', name));
    }
    const effects = new Map();
    const transitionIds = new Map();
    const attackClip = manifest.clips.attack;
    mkdirSync(resolve(directory, 'effects'), { recursive: true });
    for (const folder of bodyFolders) {
        mkdirSync(resolve(directory, folder), { recursive: true });
        mkdirSync(resolve(directory, 'shiny', folder), { recursive: true });
    }
    mkdirSync(resolve(directory, 'directional-effects'), { recursive: true });
    copyFileSync(new URL('../assets/pokemon/directional-source/CREDITS.md', import.meta.url), resolve(directory, moveAtlas.credits));
    for (let id = 1; id <= pokemonCount; id++) {
        const travelStyle = id === 6 ? 'biped' : moves[id];
        const technique = signatureAttack(id);
        const travel = bakeDirectionalAnimations(id, travelStyle, technique);
        const { images, sheet, dx, dy } = writeBodySheets(directory, id, travel);
        if (!palettes[id]) throw Error('Missing shiny appearance for #' + id);
        const variant = bakeDirectionalAnimations(id, travelStyle, technique, palettes[id], travel.idle.plans);
        const { images: shiny } = writeBodySheets(directory, id, variant, 'shiny/');
        const west = travel.attack.facings[6];
        const shift = ([x, y]) => [x + dx, y + dy];
        const anchors = west.anchors.map(shift);
        const secondaryAnchors = west.secondaryAnchors?.map(shift);
        if (travel.idle.transitions.length) {
            travel.idle.timing.transitions = travel.idle.transitions.map(phases => {
                const key = JSON.stringify(phases);
                if (!transitionIds.has(key)) {
                    transitionIds.set(key, manifest.poseTransitions.length);
                    manifest.poseTransitions.push(phases);
                }
                return transitionIds.get(key);
            });
        }
        const effectImage = 'effects/' + technique.move + '.png';
        const directionalImage = 'directional-effects/' + technique.move + '.png';
        if (!effects.has(effectImage)) {
            const rgba = renderAttackEffect(technique);
            writeFileSync(resolve(directory, effectImage), encodeSheet(rgba,
                effectAtlas.columns * effectAtlas.frameWidth, effectAtlas.rows * effectAtlas.frameHeight));
            const directionalRects = [];
            const directional = renderDirectionalEffect(technique, directionalRects);
            writeFileSync(resolve(directory, directionalImage), encodeSheet(directional,
                directionalEffectAtlas.columns * directionalEffectAtlas.frameWidth,
                directionalEffectAtlas.rows * directionalEffectAtlas.frameHeight));
            effects.set(effectImage, { directionalRects, legacy: clipRects(rgba, effectAtlas, 0, attackClip.frameCount) });
        }
        const fx = effects.get(effectImage);
        let extent = attackExtent(clipRects(sheet, manifest, attackClip.startFrame, attackClip.frameCount),
            fx.legacy, anchors, effectAtlas.origin);
        if (secondaryAnchors) extent = attackExtent([extent], fx.legacy, secondaryAnchors, effectAtlas.origin);
        const stanceExtent = unionBounds(clipRects(sheet, manifest, manifest.clips.idle.startFrame, manifest.clips.idle.frameCount));
        const facings = travel.attack.facings.map(({anchors, secondaryAnchors, extent}, row) => {
            const rects = fx.directionalRects[row], origin = directionalEffectAtlas.origins[row];
            const facing = { anchors, extent: attackExtent([extent], rects, anchors, origin), effectBehind: effectDrawsBehind(technique, row) };
            if (secondaryAnchors) {
                facing.secondaryAnchors = secondaryAnchors;
                facing.extent = attackExtent([facing.extent], rects, secondaryAnchors, origin);
            }
            return facing;
        });
        manifest.pokemon[id] = {
            image: images.image, shiny, nameKo: technique.speciesNameKo, moveStyle: travelStyle, attackStyle: technique.style,
            idle: travel.idle.timing,
            move: travel.timing,
            attack: {
                image: images.attack, facings, renderer: travel.timing.renderer,
                durationMs: technique.durationMs, move: technique.move, nameKo: technique.nameKo, action: technique.action,
                event: { type: technique.event, frameOffset: impactFrame },
                effect: { image: effectImage, directionalImage, anchors, secondaryAnchors }, extent, stanceExtent,
            },
        };
    }
    writeFileSync(resolve(directory, 'animations.json'), JSON.stringify(manifest, null, 2) + '\n');
}

const parentDirectory = dirname(outputDirectory);
mkdirSync(parentDirectory, { recursive: true });
const stagedDirectory = mkdtempSync(resolve(parentDirectory, '.pokemon-motion-'));
try {
    build(stagedDirectory);
    for (const folder of [...bodyFolders, ...bodyFolders.map(name => 'shiny/' + name), 'effects', 'directional-effects', 'runtime']) {
        mkdirSync(resolve(outputDirectory, folder), { recursive: true });
    }
    const entries = Object.values(manifest.pokemon);
    const paths = [...entries.flatMap(entry => [entry.image, entry.idle.image, entry.move.image, entry.attack.image, ...Object.values(entry.shiny)]),
        ...new Set(entries.flatMap(entry => [entry.attack.effect.image, entry.attack.effect.directionalImage])),
        ...runtimeFiles.map(name => 'runtime/' + name), moveAtlas.credits, 'animations.json'];
    for (const path of paths) {
        renameSync(resolve(stagedDirectory, path), resolve(outputDirectory, path));
    }
} finally {
    rmSync(stagedDirectory, { recursive: true, force: true });
}
