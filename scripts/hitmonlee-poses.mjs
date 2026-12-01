// Hitmonlee's guard and kick use the same striped leg, foot pad and torso throughout.
const rad = Math.PI / 180;
// Pixel origin of the original 57 × 69 figure inside the PokeAPI 96 × 96 front sprite.
const left = 17,
    top = 11;
const hip = [24.5, 36],
    knee = [17.5, 28],
    ankle = [10.5, 20];
const rearHip = [32.4, 47.7],
    rearKnee = [32.1, 55],
    rearAnkle = [29.6, 60.4];
const guardFootAngle = -100;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (n) => Math.max(0, Math.min(1, n));
function ease(t) {
    t = clamp(t);
    return t * t * (3 - 2 * t);
}

function region(x, y) {
    if (y >= 48 && x >= 24) return 'rearLeg';
    // The hanging hand passes behind the extended leg for six scanlines.
    if (y >= 33 && y <= 48 && x <= Math.min(y < 35 ? 20 : 19, 52 - y * 0.7)) return 'arm';
    if (y <= 37) {
        const outerEdge = y < 28 ? 22 : y < 32 ? 23 : y < 34 ? 25 : 26;
        const innerEdge = y < 32 ? 0 : y === 32 ? 19 : y < 35 ? 20 : 21;
        if (x >= innerEdge && x <= outerEdge) return 'kickLeg';
    }
    return 'body';
}

export function bindHitmonlee(pixels) {
    const parts = {};
    for (const part of ['body', 'arm', 'rearLeg', 'kickLeg']) parts[part] = Buffer.alloc(pixels.length);
    for (let y = 0; y < 69; y++)
        for (let x = 0; x < 57; x++) {
            const i = ((y + top) * 96 + x + left) * 4;
            if (pixels[i + 3]) pixels.copy(parts[region(x, y)], i, i, i + 4);
        }
    // Fill the far side of the torso formerly covered by the upraised thigh.
    const edge = [23, 23, 23, 22, 22, 21, 21, 21, 20, 20, 20, 21, 21, 22, 23, 24];
    for (let y = 25; y <= 40; y++) {
        const first = edge[y - 25];
        for (let x = first; x <= 28; x++) {
            const i = ((y + top) * 96 + x + left) * 4;
            if (parts.body[i + 3]) continue;
            const rgb = x === first ? [41, 41, 41] : x < first + 4 ? [164, 123, 115] : [205, 164, 131];
            parts.body.set([...rgb, 255], i);
        }
    }
    const layers = {};
    for (const [name, image] of Object.entries(parts)) {
        const tiles = [];
        for (let y = 0; y < 70; y += 2)
            for (let x = 0; x < 58; x += 2) {
                const i = ((y + top) * 96 + x + left) * 4 + 3;
                if (image[i] || image[i + 4] || image[i + 384] || image[i + 388]) {
                    tiles.push(
                        [
                            [x, y],
                            [x + 2, y],
                            [x + 2, y + 2],
                            [x, y + 2],
                        ].map(([u, v]) => ({ x: u + left, y: v + top })),
                    );
                }
            }
        layers[name] = { tiles, image };
    }
    return layers;
}

const attack = {
    // Local knee and ankle targets chamber toward the hip before uncoiling to full reach.
    knee: [[15.5,52],[14,50],[12,46],[10.5,40.5],[10,34],[11,28],[13,26],[11,28],[9,35],[12,46],[15.1,51.5],[15.5,52]],
    ankle: [[13.5,63],[14,61],[16,55],[19,48],[20,41],[12,32],[1.5,20],[5,25],[11,41],[15,55],[13.6,62],[13.5,63]],
    turn: [-100,-101,-106,-110,-104,-73,-21,-45,-83,-100,-101,-100],
    face: [0,.02,.09,.14,.28,.66,1,.9,.49,.11,.02,0],
    x: [0,.3,1,1.8,2.6,0,-3.8,-2.6,-1.3,.5,.3,0],
    y: [0,.2,.5,1.3,1.7,.3,-1.1,-.6,.1,.5,.2,0],
    lean: [0,.6,2.2,3.8,5.2,1.2,-7.6,-6.3,-1.1,2.2,1,0],
    arm: [0,2,5,10,14,0,-18,-14,-4,5,2,0],
};

export const hitmonleeMove = { durationMs: 840, distancePx: 10 };

function footStep(t) {
    const stance = 0.64,
        phase = (t + 1) % 1;
    if (phase <= stance) return { x: (phase - stance * 0.5) * hitmonleeMove.distancePx, y: 0 };
    const swing = (phase - stance) / (1 - stance);
    return {
        x: (0.5 - ease(swing)) * stance * hitmonleeMove.distancePx,
        y: -4.2 * Math.sin(Math.PI * swing) ** 2,
    };
}

function posture(clip, i) {
    if (clip === 'attack') {
        return {
            x: attack.x[i],
            y: attack.y[i],
            lean: attack.lean[i],
            arm: attack.arm[i],
            knee: attack.knee[i],
            ankle: attack.ankle[i],
            footTurn: attack.turn[i],
            face: attack.face[i],
            rearAnkle,
            rearLift: 0,
            rearBend: i >= 3 && i <= 8 ? -1.6 : 0,
        };
    }
    const walking = clip === 'move',
        phase = i / (walking ? 12 : 8),
        t = phase * Math.PI * 2;
    const front = walking ? footStep(phase) : { x: 0, y: 0 };
    const back = walking ? footStep(phase + 0.5) : { x: 0, y: 0 };
    return {
        x: (walking ? 0.7 : 0.45) * Math.sin(t),
        y: walking ? -0.8 * Math.sin(t) ** 2 : -0.8 * (1 - Math.cos(t)) * 0.5,
        lean: (walking ? 2.1 : 1.4) * Math.sin(t),
        arm: walking ? -9 * Math.cos(t) : 3 * Math.sin(t),
        knee: [15.5 + front.x * 0.52 + front.y * 0.5, 52 + front.y * 0.55],
        ankle: [13.5 + front.x, 63 + front.y],
        footTurn: guardFootAngle + (walking ? front.y * 1.1 : 0),
        face: 0,
        rearAnkle: [rearAnkle[0] + back.x, rearAnkle[1] + back.y],
        rearLift: back.y,
        rearBend: walking ? 0.4 * back.x + 0.37 * back.y : 0,
    };
}

function rotate(x, y, cx, cy, angle) {
    const a = angle * rad,
        c = Math.cos(a),
        s = Math.sin(a);
    return [cx + c * (x - cx) - s * (y - cy), cy + s * (x - cx) + c * (y - cy)];
}

function transformBody(x, y, p) {
    const v = rotate(x, y, 32, 46, p.lean);
    return [v[0] + p.x, v[1] + p.y];
}
// Change length along the spring while preserving the thickness of its rings.
function segment(x, y, a, b, d, e) {
    const ux = b[0] - a[0],
        uy = b[1] - a[1],
        l = Math.hypot(ux, uy);
    const vx = e[0] - d[0],
        vy = e[1] - d[1],
        m = Math.hypot(vx, vy) || 1;
    const f = ((x - a[0]) * ux + (y - a[1]) * uy) / (l * l);
    const side = ((y - a[1]) * ux - (x - a[0]) * uy) / l;
    return [d[0] + f * vx - (side * vy) / m, d[1] + f * vy + (side * vx) / m];
}
function limb(x, y, chain, targets) {
    const [a, b, c] = chain,
        [d, e, f] = targets;
    const upper = segment(x, y, a, b, d, e),
        lower = segment(x, y, b, c, e, f);
    const dx = c[0] - a[0],
        dy = c[1] - a[1],
        length = Math.hypot(dx, dy);
    const w = ease(0.5 + ((x - b[0]) * dx + (y - b[1]) * dy) / length / 4);
    return [mix(upper[0], lower[0], w), mix(upper[1], lower[1], w)];
}

function kickFoot(x, y, p) {
    const u = (x - ankle[0]) * mix(0.54, 1, p.face),
        v = (y - ankle[1]) * mix(0.56, 1, p.face);
    const [dx, dy] = rotate(u, v, 0, 0, p.footTurn);
    return [p.ankle[0] + dx, p.ankle[1] + dy];
}

function project(part, x, y, p) {
    if (part === 'body') return transformBody(x, y, p);
    if (part === 'arm') {
        const [u, v] = rotate(x, y, 20.4, 33.5, p.arm + 34 * (1 - p.face));
        return transformBody(u, v, p);
    }
    if (part === 'rearLeg') {
        const rear = transformBody(...rearHip, p);
        const pivot = [rearKnee[0] + p.rearBend + p.x * 0.35, rearKnee[1] + p.rearLift * 0.45 + p.y * 0.4];
        const leg = limb(x, y, [rearHip, rearKnee, rearAnkle], [rear, pivot, p.rearAnkle]);
        const onFoot = ease((y - 57.7) / 3.2);
        return [
            mix(leg[0], x + p.rearAnkle[0] - rearAnkle[0], onFoot),
            mix(leg[1], y + p.rearAnkle[1] - rearAnkle[1], onFoot),
        ];
    }
    const hipNow = transformBody(mix(27.8, hip[0], p.face), mix(45.3, hip[1], p.face), p);
    const leg = limb(x, y, [hip, knee, ankle], [hipNow, p.knee, p.ankle]);
    const boot = kickFoot(x, y, p);
    // The lower edge of the original foreshortened foot runs diagonally over its ankle.
    const onFoot = 1 - ease((y + 0.46 * (x - 10) - 18.3) / 3.4);
    return [mix(leg[0], boot[0], onFoot), mix(leg[1], boot[1], onFoot)];
}

export function renderHitmonlee(layers, clip, offset, width, height, drawTriangle, frameIndex) {
    const pose = posture(clip, offset),
        frame = Buffer.alloc(width * height * 4);
    // The lowest point of either planted sole lands on the atlas ground line (y = 107).
    const dx = 47,
        dy = 38;
    for (const part of ['rearLeg', 'arm', 'body', 'kickLeg']) {
        const { tiles, image } = layers[part];
        for (const tile of tiles) {
            const v = tile.map((pt) => {
                const [x, y] = project(part, pt.x - left, pt.y - top, pose);
                return { x: x + dx, y: y + dy };
            });
            for (const [a, b, c] of [
                [0, 1, 2],
                [0, 2, 3],
            ]) {
                drawTriangle(image, frame, [tile[a], tile[b], tile[c]], [v[a], v[b], v[c]], 106, frameIndex);
            }
        }
    }
    const [x, y] = kickFoot(5, 13, pose);
    return { frame, anchor: { x: x + dx, y: y + dy } };
}
