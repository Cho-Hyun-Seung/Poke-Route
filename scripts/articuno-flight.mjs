// Native pixel coordinates in PokeAPI's HeartGold/SoulSilver Articuno front sprite.
// The two wings have their own drawing planes so the downstroke can pass the body.
export const articunoSource =
    'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/versions/generation-iv/heartgold-soulsilver/144.png';
const rad = Math.PI / 180;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
function smooth(n) {
    const t = clamp(n, 0, 1);
    return t * t * (3 - 2 * t);
}
function atRow(points, y) {
    for (let i = 1; i < points.length; i++) {
        const [ay, ax] = points[i - 1],
            [by, bx] = points[i];
        if (y <= by) return ax + (bx - ax) * clamp((y - ay) / (by - ay), 0, 1);
    }
    return points.at(-1)[1];
}

const leftWingEdge = [
    [5, 32],
    [31, 32],
    [34, 35],
    [36, 38],
    [39, 40],
    [44, 39],
    [47, 36],
];
const rightWingEdge = [
    [5, 52],
    [28, 52],
    [32, 53],
    [35, 49],
    [39, 50],
    [43, 52],
    [47, 54],
];
const hipEdge = [
    [47, 38],
    [49, 35],
    [52, 33],
    [55, 33],
    [58, 34],
    [61, 35],
];
const leftShin = [
    [60, 35],
    [63, 35],
    [66, 34],
    [69, 33],
];
const rightShin = [
    [60, 46],
    [63, 47],
    [65, 48],
    [68, 50],
];

function region(x, y) {
    if ((y === 46 || y === 47) && x < 23) return null; // detached loop of the original tail
    if (y <= 47 && x <= atRow(leftWingEdge, y)) return 'farWing';
    if (y <= 46 && x >= atRow(rightWingEdge, y)) return 'nearWing';
    if (y >= 60) {
        if (y >= 69) return x >= 27 && x <= 39 ? 'farLeg' : x >= 48 && x <= 60 ? 'nearLeg' : null;
        const left = atRow(leftShin, y),
            right = atRow(rightShin, y);
        return x >= left && x < left + 3.7 ? 'farLeg' : x >= right && x < right + 3.8 ? 'nearLeg' : null;
    }
    if (y >= 46 && x < atRow(hipEdge, y)) return null;
    return 'body';
}

const legNames = ['farLeg', 'nearLeg'];
export function bindArticuno(pixels) {
    const regions = {};
    for (const name of ['farWing', 'nearWing', 'body', ...legNames]) regions[name] = Buffer.alloc(pixels.length);
    for (let y = 0; y < 80; y++)
        for (let x = 0; x < 80; x++) {
            const pos = 4 * (y * 96 + x);
            if (!pixels[pos + 3]) continue;
            const part = region(x, y);
            if (part) pixels.copy(regions[part], pos, pos, pos + 4);
        }
    // The raised wings obscure a few feathers on either shoulder in the source.
    // Complete the torso under their roots before the wings rotate away.
    for (let y = 35; y < 49; y++) {
        const left = Math.round(
            atRow(
                [
                    [35, 40],
                    [39, 37],
                    [44, 36],
                    [48, 36],
                ],
                y,
            ),
        );
        const right = Math.round(
            atRow(
                [
                    [35, 47],
                    [39, 50],
                    [44, 52],
                    [48, 53],
                ],
                y,
            ),
        );
        for (let x = left; x <= right; x++) {
            const p = (y * 96 + x) * 4;
            if (regions.body[p + 3]) continue;
            const rgb = x === left ? [25, 65, 108] : x < 40 ? [43, 105, 165] : [126, 177, 245];
            regions.body.set([...rgb, 255], p);
        }
    }
    const layers = {};
    for (const [name, image] of Object.entries(regions)) {
        // Mesh only the occupied tiles; the working texture keeps the native palette.
        const tiles = [];
        for (let y = 0; y < 80; y += 2)
            for (let x = 0; x < 80; x += 2) {
                const p = (y * 96 + x) * 4 + 3;
                if (image[p] || image[p + 4] || image[p + 384] || image[p + 388]) {
                    tiles.push([
                        { x, y },
                        { x: x + 2, y },
                        { x: x + 2, y: y + 2 },
                        { x, y: y + 2 },
                    ]);
                }
            }
        layers[name] = { image, tiles };
    }
    return layers;
}

function rotate(x, y, ox, oy, degrees) {
    const t = degrees * rad,
        c = Math.cos(t),
        s = Math.sin(t);
    return { x: ox + (x - ox) * c - (y - oy) * s, y: oy + (x - ox) * s + (y - oy) * c };
}

const attack = {
    beat: [0.1, -0.03, -0.13, -0.22, -0.27, -0.07, 0.29, 0.68, 0.84, 0.68, 0.33, 0.1],
    curl: [0, 0.08, 0.28, 0.6, 0.85, 0.52, -0.18, -0.66, -0.78, -0.53, -0.2, 0],
    reach: [0, -0.14, -0.35, -0.66, -0.86, -0.23, 1, 0.86, 0.48, 0.17, 0.04, 0],
    lift: [0, -0.5, -2, -3.5, -4.5, -3, -1, 0.5, 1, 0, -0.3, 0],
    drift: [0, 1, 2, 3, 4, 2, -4, -3, -2, -1, 0, 0],
    tail: [0, 0.1, 0.26, 0.44, 0.61, 0.71, 0.56, 0.22, -0.1, -0.23, -0.14, 0],
};

function flightPose(clip, frame) {
    if (clip === 'attack') {
        const reach = attack.reach[frame];
        return {
            beat: attack.beat[frame],
            curl: attack.curl[frame],
            phase: attack.tail[frame] * 3,
            dx: attack.drift[frame],
            dy: attack.lift[frame],
            pitch: -4 - 9 * reach,
            reach,
            tuck: 0.2 + 0.22 * reach,
        };
    }
    const travel = clip === 'move',
        t = (frame * 2 * Math.PI) / (travel ? 12 : 8);
    const wave = (1 - Math.cos(t)) * 0.5;
    return {
        beat: (travel ? 0.04 : 0.1) + (travel ? 1.02 : 0.79) * wave,
        curl: Math.sin(t - 0.1) + (travel ? -0.15 : 0),
        phase: t,
        dx: (travel ? 1.3 : 0.6) * Math.sin(t),
        dy: (travel ? 3.5 : 2.7) * Math.sin(t - 0.82) + 1.9,
        pitch: (travel ? -12 : -4) + (travel ? 4 : 2.2) * Math.sin(t),
        reach: travel ? 0.2 : 0,
        tuck: 0.24 + (travel ? 0.48 : 0.28) * wave,
    };
}

function project(x, y, p) {
    const v = rotate(x, y, 43, 46, p.pitch);
    return { x: v.x + 32 + p.dx, y: v.y + 15 + p.dy };
}

function bodyPart(name, x, y, p) {
    let v = { x, y };
    if (name === 'farWing' || name === 'nearWing') {
        const near = name === 'nearWing',
            sign = near ? 1 : -1;
        const sx = near ? 49 : 39,
            sy = 40,
            ex = near ? 56 : 29,
            ey = 32,
            wx = near ? 63 : 24,
            wy = 22;
        const span = (x - sx) * sign * 0.62 - (y - sy) * 0.78;
        const wrist = smooth((span - 16) / 11),
            elbow = smooth((span - 5) / 11);
        v = rotate(v.x, v.y, wx, wy, sign * (p.beat * 20 + p.curl * 22) * wrist);
        v = rotate(v.x, v.y, ex, ey, sign * (p.beat * 19 + p.curl * 11) * elbow);
        v = rotate(v.x, v.y, sx, sy, sign * (p.beat * (near ? 67 : 60) - p.curl * 8));
        v.x = sx + (v.x - sx) * (near ? 1 : 0.9) - Math.max(0, p.curl) * wrist * 2;
    } else if (legNames.includes(name)) {
        const near = name === 'nearLeg',
            hx = near ? 47 : 36,
            ax = near ? 51 : 35;
        v = rotate(v.x, v.y, ax, 67, -(12 + p.tuck * 28) * smooth((y - 64) / 7));
        v = rotate(v.x, v.y, hx, 58, -(near ? 12 : 19) - p.tuck * (near ? 21 : 28));
    } else {
        const neck = smooth((43 - y) / 12);
        v = rotate(x, y, 43, 41, -p.reach * 8 * neck);
        v.x -= p.reach * 2.6 * neck;
        v.y += p.reach * 1.4 * neck;
    }
    return project(v.x, v.y, p);
}

// A ribbon grows out of the rump, sweeps behind the right wing and narrows to a tip.
// Thickness varies along the curve as the ribbon twists, independently of the torso.
const tailPath = [
    [40, 54],
    [55, 60],
    [68, 68],
    [81, 72],
    [90, 68],
    [93, 60],
    [91, 52],
    [93, 47],
    [100, 45],
];
function drawTail(frame, w, h, p) {
    const knots = tailPath.map(([x, y], i) => {
        const t = i / (tailPath.length - 1);
        return project(
            x + t * (4 * Math.sin(p.phase - t * 4) + p.reach * 3),
            y + t * (7 * Math.sin(p.phase - t * 4.8) + p.reach * 5),
            p,
        );
    });
    const sample = (u) => {
        const s = clamp(u, 0, 1) * (knots.length - 1),
            i = Math.min(knots.length - 2, Math.floor(s)),
            t = s - i;
        const a = knots[Math.max(0, i - 1)],
            b = knots[i],
            c = knots[i + 1],
            d = knots[Math.min(knots.length - 1, i + 2)];
        const coord = (k) =>
            0.5 *
            (2 * b[k] +
                (-a[k] + c[k]) * t +
                (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
                (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t * t * t);
        return { x: coord('x'), y: coord('y') };
    };
    const colors = [
        [22, 56, 92],
        [35, 85, 143],
        [48, 115, 184],
        [111, 165, 237],
    ];
    for (let i = 0; i < 220; i++) {
        const t = i / 219,
            a = sample(t),
            b = sample(t + 0.003),
            dx = b.x - a.x,
            dy = b.y - a.y,
            len = Math.hypot(dx, dy) || 1;
        const twist = Math.sin(t * 7.5 - p.phase * 0.45);
        const radius = 0.46 + (1 - t) ** 0.68 * (3.1 + 3.3 * Math.abs(twist));
        for (let j = -radius; j <= radius; j += 0.3) {
            const x = Math.round(a.x - (dy / len) * j),
                y = Math.round(a.y + (dx / len) * j);
            if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) throw Error('Articuno tail outside frame');
            const v = j / radius,
                c = colors[v > 0.73 ? 0 : v > twist * 0.19 ? 1 : v < -0.45 + 0.16 * twist ? 3 : 2],
                k = (y * w + x) * 4;
            frame[k] = c[0];
            frame[k + 1] = c[1];
            frame[k + 2] = c[2];
            frame[k + 3] = 255;
        }
    }
}

export function renderArticuno(layers, clip, offset, width, height, drawTriangle, frameIndex) {
    const p = flightPose(clip, offset),
        frame = Buffer.alloc(width * height * 4);
    drawTail(frame, width, height, p);
    for (const name of ['farWing', 'farLeg', 'nearLeg', 'body', 'nearWing']) {
        const { image, tiles } = layers[name];
        for (const tile of tiles) {
            const v = tile.map(({ x, y }) => bodyPart(name, x, y, p));
            for (const [a, b, c] of [
                [0, 1, 2],
                [0, 2, 3],
            ]) {
                drawTriangle(image, frame, [tile[a], tile[b], tile[c]], [v[a], v[b], v[c]], 144, frameIndex);
            }
        }
    }
    return { frame, anchor: bodyPart('body', 35.5, 33.5, p) };
}
