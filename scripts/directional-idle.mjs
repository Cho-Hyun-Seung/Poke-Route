// Eight-frame rest loops share the travel atlas registration and native pixel scale.
// Native holds drive gestures such as blinking or lifting a foreleg. An otherwise
// static pose breathes with its soles anchored at the same world coordinates.
const idleCount = 8;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const airborne = new Set(['swimmer', 'flyer', 'hover']);

function visibleBounds(frame, width) {
    const height = frame.byteLength / (4 * width);
    let left = width, top = height, right = 0, bottom = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!frame[(y * width + x) * 4 + 3]) continue;
            left = Math.min(left, x);
            top = Math.min(top, y);
            right = Math.max(right, x + 1);
            bottom = Math.max(bottom, y + 1);
        }
    }
    return { left, top, right, bottom };
}

function pixelDifference(a, b) {
    if (a === b) return 0;
    let change = 0;
    for (let i = 0; i < a.length; i += 4) {
        const alpha = a[i + 3];
        if (alpha !== b[i + 3]) change += 2;
        else if (alpha && (a[i] !== b[i] || a[i+1] !== b[i+1] || a[i+2] !== b[i+2])) change++;
    }
    return change;
}

function compressSequence(frames, holds) {
    const sequence = [];
    for (let i = 0; i < frames.length; i++) {
        const hold = holds[i];
        const change = sequence.length ? pixelDifference(sequence.at(-1).frame, frames[i]) : 0;
        if (sequence.length && change === 0) {
            sequence.at(-1).hold += hold;
        } else {
            sequence.push({ frame: frames[i], hold, change });
        }
    }
    const total = sequence.reduce((sum, p) => sum + p.hold, 0);
    const longest = Math.max(...sequence.map(p => p.hold * idleCount / total));
    const slotsAfterOtherPoses = idleCount - (sequence.length - 1);
    if (sequence.length <= idleCount && longest <= slotsAfterOtherPoses + .75) {
        // Preserve even a one-frame blink. Distribute the remaining slots to
        // minimize the difference between actual and authored pose durations.
        const counts = sequence.map(() => 1);
        for (let slot = sequence.length; slot < idleCount; slot++) {
            let best = 0, largest = -Infinity;
            for (let i = 0; i < sequence.length; i++) {
                const deficit = sequence[i].hold * idleCount / total - counts[i];
                if (deficit > largest) { best = i; largest = deficit; }
            }
            counts[best]++;
        }
        return sequence.flatMap((p, i) => Array(counts[i]).fill(p.frame));
    }

    // Long actions may include many tiny tweens after a prolonged rest. Retain
    // the source clock, giving a small share of time to fast silhouette changes.
    const seam = pixelDifference(sequence[0].frame, sequence.at(-1).frame);
    const novelty = sequence.map((p, i) => Math.sqrt((i ? p.change : seam) +
        (i + 1 < sequence.length ? sequence[i + 1].change : seam)));
    const travel = novelty.reduce((sum, n) => sum + n, 0);
    const weights = sequence.map((p, i) => .82 * p.hold / total + .18 * novelty[i] / travel);
    let index = 0, until = weights[0];
    return Array.from({ length: idleCount }, (_, slot) => {
        if (!slot) return sequence[0].frame;
        const time = (slot + .5) / idleCount;
        while (index + 1 < sequence.length && time > until) until += weights[++index];
        return sequence[index].frame;
    });
}

function restFromWalk(frames, width) {
    // When no separate rest art is available, use a single low, balanced pose.
    // First minimize rocking across the cycle, then favour feet touching the ground.
    const poses = [];
    for (const frame of frames) {
        if (!poses.some(p => !pixelDifference(frame, p.frame))) {
            poses.push({ frame, box: visibleBounds(frame, width), score: 0 });
        }
    }
    for (let a = 0; a < poses.length; a++) {
        for (let b = a + 1; b < poses.length; b++) {
            const cost = pixelDifference(poses[a].frame, poses[b].frame);
            poses[a].score += cost;
            poses[b].score += cost;
        }
    }
    const floor = Math.max(...poses.map(p => p.box.bottom));
    for (const p of poses) p.score += (floor - p.box.bottom) * (p.box.right - p.box.left);
    return poses.reduce((best, candidate) => best.score <= candidate.score ? best : candidate).frame;
}

// Rows with long native holds contain byte-identical cells. Intern the cells
// before evaluating cross-clip pairs, including poses that occur in both clips.
function internPoses(clips) {
    const cells = [];
    const ids = clips.map(frames => frames.map(frame => {
        const bytes = Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength);
        const same = cells.findIndex(cell => bytes.equals(cell));
        if (same !== -1) return same;
        cells.push(bytes);
        return cells.length - 1;
    }));
    return { cells, ids };
}

export function matchDirectionalPhases(moveFrames, idleFrames) {
    const { cells, ids: [move, idle] } = internPoses([moveFrames, idleFrames]);
    const costs = cells.map(() => new Map());
    function nearest(from, to) {
        return from.map((a, sourceIndex) => {
            let best = 0, bestCost = Infinity, bestPhase = Infinity;
            for (let i = 0; i < to.length; i++) {
                const b = to[i];
                if (!costs[a].has(b)) {
                    const cost = a === b ? 0 : pixelDifference(cells[a], cells[b]);
                    costs[a].set(b, cost);
                    costs[b].set(a, cost);
                }
                const cost = costs[a].get(b);
                const difference = Math.abs(sourceIndex / from.length - i / to.length);
                const phase = Math.min(difference, 1 - difference);
                if (cost < bestCost || (cost === bestCost && phase < bestPhase)) {
                    best = i;
                    bestCost = cost;
                    bestPhase = phase;
                }
            }
            return best;
        });
    }
    return { toIdle: nearest(move, idle), toMove: nearest(idle, move) };
}

export function bindDirectionalIdle({ id, style, atlas, moveFrames, idleFrames, idleHolds, plan }) {
    const { frameWidth: width, frameHeight: height } = atlas;
    if (plan) {
        const frames = plan.fromTravel ? moveFrames : idleFrames;
        return { ...plan, style, width, height, poses: plan.indices.map(i => frames[i]) };
    }
    const flyingFromTravel = id === 15 || id === 17 || id === 18;
    let frames = idleFrames, holds = idleHolds;
    if (flyingFromTravel || !frames?.length) {
        frames = flyingFromTravel ? moveFrames : [restFromWalk(moveFrames, width)];
        holds = frames.map(() => 1);
    }
    if (!holds || holds.length !== frames.length || holds.some(h => !Number.isFinite(h) || h <= 0)) {
        throw new Error('Missing native idle pose durations for #' + id);
    }
    const poses = compressSequence(frames, holds);
    const isStatic = poses.every(frame => frame === poses[0] || !pixelDifference(frame, poses[0]));
    const box = isStatic ? visibleBounds(poses[0], width) : undefined;
    const durationMs = flyingFromTravel ? 980 : airborne.has(style)
        ? clamp(Math.round(holds.reduce((sum, t) => sum + t, 0) * 1000 / 60), 860, 2000)
        : clamp(Math.round(holds.reduce((sum, t) => sum + t, 0) * 1000 / 60), 1250, 2550);
    // A change of palette can alter the measured pixel difference between two
    // drawings. Both appearances must still pick the same cels and breath cycle.
    const fromTravel = flyingFromTravel || !idleFrames?.length;
    const original = fromTravel ? moveFrames : idleFrames;
    plan = { indices: poses.map(frame => original.indexOf(frame)), fromTravel, isStatic, box, durationMs };
    return { poses, style, width, height, isStatic, box, durationMs, plan };
}

export function renderDirectionalIdle(idle, index) {
    const { poses, style, width, height, isStatic, box } = idle;
    const frame = poses[index];
    if (!isStatic || !index) return frame;

    // Ease in and out of the inhale, with a shorter release. Keep the entire
    // facial region rigid so soft idle motion never ripples an eye or a tooth.
    const breath = [0, .25, .65, .95, 1, .68, .31, .08][index];
    const amplitude = clamp(Math.round((box.bottom - box.top) * .045), 1, 3);
    const rise = Math.min(Math.round(breath * amplitude), box.top - 1);
    if (!rise) return frame;
    const out = new Uint8Array(frame.length);
    const suspended = airborne.has(style);
    // Diglett and Dugtrio keep the sediment at the base stationary.
    const anchor = box.bottom - Math.max(1, Math.round((box.bottom - box.top) * (style === 'burrow' ? .28 : .22)));
    const ribs = Math.max(box.top + 1, Math.round((box.top + anchor) * .5));
    for (let y = box.top - rise; y < box.bottom; y++) {
        let sourceY = y;
        if (suspended || y < ribs - rise) sourceY = y + rise;
        else if (y < anchor) sourceY = Math.floor(ribs + (y + .5 - (ribs - rise)) * (anchor - ribs) / (anchor - ribs + rise));
        if (sourceY < box.top || sourceY >= box.bottom) continue;
        const start = (sourceY * width + box.left) * 4;
        out.set(frame.subarray(start, start + 4 * (box.right - box.left)), (y * width + box.left) * 4);
    }
    return out;
}
