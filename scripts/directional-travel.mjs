import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nativeFootfallDistance } from './directional-strides.mjs';
import { bakeSerpentFrame, bakeSerpentIdleFrame, bakeSerpentAttackFrame, serpentIdleDuration, serpentTiming } from './serpent-travel.mjs';
import { bindDirectionalIdle, renderDirectionalIdle, matchDirectionalPhases } from './directional-idle.mjs';
import { composeDirectionalAttack } from './directional-attack.mjs';

const resources = new URL('../assets/pokemon/directional-source/', import.meta.url);
const sources = JSON.parse(readFileSync(new URL('manifest.json', resources), 'utf8'));
const idleResources = new URL('idle/', resources);
const restSources = JSON.parse(readFileSync(new URL('manifest.json', idleResources), 'utf8'));
const attackResources = new URL('attack/', resources);
const attackSources = JSON.parse(readFileSync(new URL('manifest.json', attackResources), 'utf8'));
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export const moveAtlas = {
    frameWidth: 144,
    frameHeight: 120,
    columns: 12,
    rows: 8,
    origin: { x: 72, y: 78 },
    directions: ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'],
    renderers: { serpent: 'runtime/serpent-travel.mjs' },
    credits: 'travel/CREDITS.md',
};

export const idleAtlas = {
    frameWidth: moveAtlas.frameWidth, frameHeight: moveAtlas.frameHeight,
    columns: 8, rows: moveAtlas.rows, origin: moveAtlas.origin, directions: moveAtlas.directions,
};
export const attackAtlas = {
    frameWidth: moveAtlas.frameWidth, frameHeight: moveAtlas.frameHeight,
    columns: 12, rows: moveAtlas.rows, origin: moveAtlas.origin, directions: moveAtlas.directions,
    renderers: moveAtlas.renderers, credits: moveAtlas.credits,
};

// Travel relative to apparent body size per cycle, and playback rates for different
// contact patterns. Individual frame holds come from the original directional art.
const gait = {
    quadruped: [0.59, 1],
    biped: [0.53, 1],
    heavy: [0.45, 1.2],
    hopper: [0.55, 0.98],
    crawler: [0.4, 0.97],
    burrow: [0.81, 1.14],
    flyer: [0.98, 0.94],
    hover: [0.72, 1.12],
    swimmer: [0.87, 1],
    slither: [0.7, 1.06],
    roller: [0.95, 0.92],
};

function poseSchedule(durations) {
    const ticks = durations.reduce((a, b) => a + b, 0);
    const exact = durations.map((t) => (t / ticks) * moveAtlas.columns),
        holds = exact.map((n) => Math.max(1, Math.floor(n)));
    let assigned = holds.reduce((a, b) => a + b, 0);
    while (assigned !== moveAtlas.columns) {
        const dir = assigned < moveAtlas.columns ? 1 : -1;
        let best = -1,
            score = -Infinity;
        for (let i = 0; i < holds.length; i++) {
            if (dir < 0 && holds[i] === 1) continue;
            const priority = dir * (exact[i] - holds[i]);
            if (priority > score) {
                score = priority;
                best = i;
            }
        }
        if (best < 0) throw Error('Directional source has too many poses for the game clip');
        holds[best] += dir;
        assigned += dir;
    }
    return holds.flatMap((count, i) => Array(count).fill(i));
}

function sourceImage(id, source, folder, motion, appearance) {
    const texWidth = source.width * source.durations.length,
        texHeight = source.height * 8;
    const alternate = appearance?.images?.[motion];
    const url = alternate ? new URL(alternate, resources) : new URL(id + '.png', folder);
    const image = execFileSync(
        'ffmpeg',
        [
            '-v',
            'error',
            '-i',
            fileURLToPath(url),
            '-frames:v',
            '1',
            '-pix_fmt',
            'rgba',
            '-f',
            'rawvideo',
            '-threads:v',
            '1',
            'pipe:1',
        ],
        { maxBuffer: texWidth * texHeight * 4 + 1024 },
    );
    if (image.length !== texWidth * texHeight * 4) throw Error('Unexpected directional source dimensions for #' + id);
    const rgba = new Uint32Array(image.buffer, image.byteOffset, texWidth * texHeight);
    if (appearance && !alternate) {
        const palette = new Map(Object.entries(appearance.colors).map(([from, to]) => [
            Buffer.from(from, 'hex').readUIntLE(0, 3), Buffer.from(to, 'hex').readUIntLE(0, 3),
        ]));
        for (let i = 0; i < rgba.length; i++) {
            const color = rgba[i], alpha = color >>> 24;
            if (!alpha) continue;
            const shiny = palette.get(color & 0xffffff);
            if (shiny === undefined) throw Error('Missing shiny ' + motion + ' color for #' + id);
            rgba[i] = shiny | (alpha << 24);
        }
    }
    return { rgba, width: texWidth };
}

function sourcePoseBounds(texture, src, row, first = 0, end = src.durations.length) {
    let left = src.width,
        right = 0,
        top = src.height,
        bottom = 0;
    for (let f = first; f < end; f++)
        for (let y = 0; y < src.height; y++)
            for (let x = 0; x < src.width; x++) {
                if (!(texture.rgba[(row * src.height + y) * texture.width + f * src.width + x] >>> 24)) continue;
                left = Math.min(left, x);
                right = Math.max(right, x + 1);
                top = Math.min(top, y);
                bottom = Math.max(bottom, y + 1);
            }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function registerAttack(texture, source, scale, row, id) {
    const { origin, frameWidth, frameHeight } = attackAtlas;
    const registration = [];
    const attackFrames = source.durations.map((_, i) => {
        const bounds = sourcePoseBounds(texture, source, row, i, i + 1);
        const edge = (n, axis, start) => Math.ceil(start + (n - source.origin[axis]) * scale - .5);
        const left = edge(bounds.left, 0, origin.x), right = edge(bounds.right, 0, origin.x);
        const top = edge(bounds.top, 1, origin.y), bottom = edge(bounds.bottom, 1, origin.y);
        if (bounds.width <= 0 || bounds.height <= 0 || right - left > frameWidth - 4 || bottom - top > frameHeight - 4)
            throw Error('Native attack does not fit for #' + id + ' row ' + row + ' pose ' + i);
        const dx = clamp(0, 2 - left, frameWidth - 2 - right);
        const dy = clamp(0, 2 - top, frameHeight - 2 - bottom);
        registration.push([dx, dy]);
        return Buffer.from(nativeFrame(texture, source, scale, row, i, { x: origin.x + dx, y: origin.y + dy }));
    });
    return { attackFrames, registration };
}

// Species sizes calibrated against the original battle silhouettes, in native
// game pixels per source pixel. Every action uses the same registration.
const sizeGroups = [
    [1, [130]],
    [1.25, [11, 32, 95]],
    [1.5, [1, 13, 14, 21, 29, 39, 90, 132, 140, 144, 146]],
    [1.75, [7, 10, 16, 19, 27, 33, 35, 43, 51, 54, 58, 60, 74, 100, 102, 104, 114, 116, 117,
        131, 133, 134, 135, 137, 138, 145, 147, 148, 151]],
];
const speciesScale = new Map(sizeGroups.flatMap(([scale, ids]) => ids.map(id => [id, scale])));
function characterScale(id, src) {
    const wanted = speciesScale.get(id) ?? 2;
    const { origin, frameWidth, frameHeight } = moveAtlas,
        [cx, cy] = src.origin;
    return Math.min(
        wanted,
        (origin.x - 2) / Math.max(1, cx),
        (frameWidth - origin.x - 2) / Math.max(1, src.width - cx),
        (origin.y - 2) / Math.max(1, cy),
        (frameHeight - origin.y - 2) / Math.max(1, src.height - cy),
    );
}

function nativeFrame(texture, src, scale, row, pose, origin = moveAtlas.origin) {
    const { frameWidth, frameHeight } = moveAtlas,
        [cx, cy] = src.origin;
    const out = new Uint32Array(frameWidth * frameHeight);
    const left = Math.floor(origin.x - cx * scale),
        top = Math.floor(origin.y - cy * scale);
    const right = Math.ceil(origin.x + (src.width - cx) * scale),
        bottom = Math.ceil(origin.y + (src.height - cy) * scale);
    for (let y = Math.max(0, top); y < Math.min(frameHeight, bottom); y++) {
        const v = Math.floor((y + 0.5 - origin.y) / scale + cy);
        if (v < 0 || v >= src.height) continue;
        for (let x = Math.max(0, left); x < Math.min(frameWidth, right); x++) {
            const u = Math.floor((x + 0.5 - origin.x) / scale + cx);
            if (u < 0 || u >= src.width) continue;
            out[y * frameWidth + x] = texture.rgba[(row * src.height + v) * texture.width + pose * src.width + u];
        }
    }
    return new Uint8Array(out.buffer);
}

function writeCell(sheet, atlas, frame, row, column) {
    const rowBytes = atlas.frameWidth * 4;
    for (let y = 0; y < atlas.frameHeight; y++) {
        const to = ((row * atlas.frameHeight + y) * atlas.columns + column) * rowBytes;
        frame.copy(sheet, to, y * rowBytes, (y + 1) * rowBytes);
    }
}

function includePose(extent, data) {
    const { frameWidth, frameHeight } = moveAtlas;
    for (let y = 0; y < frameHeight; y++) {
        for (let x = 0; x < frameWidth; x++) {
            if (!data[(y * frameWidth + x) * 4 + 3]) continue;
            extent[0] = Math.min(extent[0], x);
            extent[1] = Math.min(extent[1], y);
            extent[2] = Math.max(extent[2], x + 1);
            extent[3] = Math.max(extent[3], y + 1);
        }
    }
}

export function bakeDirectionalAnimations(id, style, technique, appearance, normalIdlePlans) {
    const { columns, rows, frameWidth, frameHeight } = moveAtlas;
    const atlas = Buffer.alloc(columns * rows * frameWidth * frameHeight * 4);
    const rests = Buffer.alloc(idleAtlas.columns * rows * frameWidth * frameHeight * 4);
    const attacks = Buffer.alloc(attackAtlas.columns * rows * frameWidth * frameHeight * 4);
    const extent = [frameWidth, frameHeight, 0, 0];
    const idleExtent = [...extent];
    const west = [], idleWest = [], attackWest = [], facings = [], transitions = [];
    const idlePlans = [];
    const serpent = id === 23 || id === 24;
    const src = sources.pokemon[id], rest = restSources.pokemon[id], attack = attackSources.pokemon[id];
    const schedule = poseSchedule(src.durations);
    let scale, texture, restTexture, attackTexture, timing, idleMs;
    if (serpent) {
        timing = serpentTiming(id);
        idleMs = serpentIdleDuration(id);
    } else {
        texture = sourceImage(id, src, resources, 'travel', appearance);
        if (rest) restTexture = sourceImage(id, rest, idleResources, 'idle', appearance);
        attackTexture = sourceImage(id, attack, attackResources, 'attack', appearance);
        const side = sourcePoseBounds(texture, src, 6);
        scale = characterScale(id, src);
        const [strideFactor, tempo] = gait[style];
        const durationMs = Math.round(clamp(src.durations.reduce((a,b) => a+b,0) * 1000/60 * tempo, 350, 1320));
        const measured = nativeFootfallDistance[id];
        const stride = measured === undefined
            ? clamp(scale * Math.max(side.width, side.height * 0.67) * strideFactor, 10, 78)
            : scale * measured;
        timing = { durationMs, distancePx: Math.round(stride * 10) / 10 };
    }
    for (let row = 0; row < rows; row++) {
        const cache = new Map(), moveFrames = [], idleFrames = [];
        for (let col = 0; col < columns; col++) {
            const pose = serpent ? col : schedule[col];
            if (!cache.has(pose)) {
                const data = serpent ? bakeSerpentFrame(id, row, col / columns, moveAtlas, !!appearance)
                    : nativeFrame(texture, src, scale, row, pose);
                cache.set(pose, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
                includePose(extent, data);
            }
            const frame = cache.get(pose);
            moveFrames.push(frame);
            writeCell(atlas, moveAtlas, frame, row, col);
        }
        const resting = serpent ? undefined : bindDirectionalIdle({
            id, style, row, moveFrames, atlas: idleAtlas,
            idleFrames: rest?.durations.map((_, i) => nativeFrame(restTexture, rest, scale, row, i)),
            idleHolds: rest?.durations, plan: normalIdlePlans?.[row],
        });
        if (resting) {
            idleMs = resting.durationMs;
            if (!appearance) idlePlans.push(resting.plan);
        }
        for (let col = 0; col < idleAtlas.columns; col++) {
            const data = serpent ? bakeSerpentIdleFrame(id, row, col / idleAtlas.columns, idleAtlas, !!appearance)
                : renderDirectionalIdle(resting, col);
            const frame = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
            idleFrames.push(frame);
            writeCell(rests, idleAtlas, frame, row, col);
            includePose(idleExtent, frame);
        }
        let strike;
        if (serpent) {
            const poses = Array.from({length: attackAtlas.columns}, (_, i) => bakeSerpentAttackFrame(id, row, i, attackAtlas, !!appearance));
            strike = { frames: poses.map(p => Buffer.from(p.pixels.buffer)), anchors: poses.map(p => p.anchor) };
        } else {
            if (!appearance) transitions.push(matchDirectionalPhases(moveFrames, idleFrames));
            strike = composeDirectionalAttack({id, style, technique, row, source: attack, scale,
                ...registerAttack(attackTexture, attack, scale, row, id), idleFrames, atlas: attackAtlas});
        }
        const bounds = [frameWidth, frameHeight, 0, 0];
        for (const [col, frame] of strike.frames.entries()) {
            writeCell(attacks, attackAtlas, frame, row, col);
            includePose(bounds, frame);
        }
        if (bounds[0] < 1 || bounds[1] < 1 || bounds[2] >= frameWidth || bounds[3] >= frameHeight) {
            throw Error('Attack cropped for #' + id + ' row ' + row + ' ' + bounds);
        }
        const facing = { anchors: strike.anchors, extent: bounds };
        if (strike.secondaryAnchors) facing.secondaryAnchors = strike.secondaryAnchors;
        facings.push(facing);
        if (row === 6) { west.push(...moveFrames); idleWest.push(...idleFrames); attackWest.push(...strike.frames); }
    }
    for (const [left, top, right, bottom] of [extent, idleExtent]) {
        if (!left || !top || right >= frameWidth || bottom >= frameHeight) throw Error('Directional silhouette clipped for #' + id);
    }
    return {
        atlas, west, timing: { ...timing, image: 'travel/' + id + '.png', extent },
        idle: { atlas: rests, west: idleWest, transitions, plans: idlePlans, timing: { image: 'idle/' + id + '.png', durationMs: idleMs, extent: idleExtent } },
        attack: { atlas: attacks, west: attackWest, facings },
    };
}
