// Native PMD cels share the walking sprite's ground registration and pixel scale.
// Keep that registration while restoring weight transfer and timing the active pose
// to the gameplay cue on column six. All positions use the character tile's pixels.
const bearings = [
    [0, 1],
    [0.707, 0.707],
    [1, 0],
    [0.707, -0.707],
    [0, -1],
    [-0.707, -0.707],
    [-1, 0],
    [-0.707, 0.707],
];
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

// Forward ground travel and lift, in fractions of the rendered character size.
// The body-slam apex precedes impact; ranged attackers brace, then recoil.
const bodyTracks = {
    lunge: [
        [0, -0.04, -0.09, -0.12, -0.09, 0.06, 0.29, 0.25, 0.16, 0.06, 0.01, 0],
        [0, 0, 0, 0, 0, 0.02, 0.03, 0.015, 0, 0, 0, 0],
    ],
    strike: [
        [0, -0.02, -0.04, -0.07, -0.06, 0.025, 0.12, 0.09, 0.045, 0.015, 0, 0],
        [0, 0, 0, 0, 0, 0.015, 0.02, 0.01, 0, 0, 0, 0],
    ],
    brace: [
        [0, 0, -0.015, -0.03, -0.035, -0.01, 0.055, -0.035, -0.05, -0.03, -0.01, 0],
        [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ],
    focus: [
        [0, 0, -0.01, -0.015, -0.02, -0.02, 0.02, 0, -0.02, -0.01, 0, 0],
        [0, 0, 0.01, 0.025, 0.035, 0.04, 0.025, 0.01, 0, 0, 0, 0],
    ],
    slam: [
        [0, 0, -0.015, -0.03, 0.01, 0.07, 0.14, 0.14, 0.095, 0.045, 0.01, 0],
        [0, 0, 0.04, 0.14, 0.28, 0.21, 0, 0, 0.04, 0.025, 0, 0],
    ],
    wing: [
        [0, -0.035, -0.06, -0.08, -0.065, 0.025, 0.14, 0.12, 0.075, 0.03, 0.01, 0],
        [0, 0.015, 0.045, 0.08, 0.11, 0.075, 0.01, -0.025, 0, 0.025, 0.01, 0],
    ],
    leap: [
        [0, -0.025, -0.06, -0.075, -0.04, 0.06, 0.18, 0.14, 0.09, 0.03, 0.01, 0],
        [0, 0, 0.01, 0.055, 0.15, 0.23, 0.21, 0.12, 0.045, 0, 0, 0],
    ],
    hover: [
        [0, -0.015, -0.03, -0.045, -0.04, -0.015, 0.05, 0.025, -0.035, -0.03, -0.01, 0],
        [0, 0.015, 0.04, 0.07, 0.09, 0.085, 0.055, 0.025, 0.01, 0, 0, 0],
    ],
};
function bodyTrack(style, technique, id) {
    if (style === 'burrow') return [Array(12).fill(0), Array(12).fill(0)];
    if (id === 30)
        return [
            [0, -0.03, -0.06, 0.07, 0.1, 0, 0.17, 0.13, 0.09, 0.035, 0.01, 0],
            [0, 0, 0.04, 0.14, 0.06, 0.025, 0.17, 0.12, 0.05, 0.01, 0, 0],
        ];
    if (technique.action === 'kick' || technique.action === 'flop') return bodyTracks.leap;
    if (['drop', 'hoof', 'hammer', 'emerge'].includes(technique.action)) return bodyTracks.slam;
    if (['swoop', 'flap', 'storm', 'wingcast'].includes(technique.action)) return bodyTracks.wing;
    if (['rush', 'bite', 'thrust'].includes(technique.action)) return bodyTracks.lunge;
    if (['punch', 'chop', 'toss', 'pinch', 'flurry', 'rake', 'lash'].includes(technique.action))
        return bodyTracks.strike;
    if (['flyer', 'hover'].includes(style) || id === 147 || id === 148) return bodyTracks.hover;
    if (['focus', 'guard', 'conduct', 'discharge', 'morph', 'haze', 'fan'].includes(technique.action))
        return bodyTracks.focus;
    return bodyTracks.brace;
}

function bounds(frame, width, height) {
    let left = width,
        top = height,
        right = -1,
        bottom = -1;
    let pixels = 0,
        sumX = 0,
        sumY = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!frame[(y * width + x) * 4 + 3]) continue;
            pixels++;
            sumX += x;
            sumY += y;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }
    }
    if (right < left) throw new Error('Empty directional attack cel');
    return {
        left,
        top,
        right,
        bottom,
        width: right - left + 1,
        height: bottom - top + 1,
        cx: sumX / pixels,
        cy: sumY / pixels,
    };
}

function translate(frame, box, dx, dy, width, height) {
    dx = clamp(Math.round(dx), 1 - box.left, width - 2 - box.right);
    dy = clamp(Math.round(dy), 1 - box.top, height - 2 - box.bottom);
    if (!dx && !dy) return { frame, dx, dy };
    const out = Buffer.alloc(frame.length),
        bytes = box.width * 4;
    for (let y = box.top; y <= box.bottom; y++) {
        const begin = (y * width + box.left) * 4;
        out.set(frame.subarray(begin, begin + bytes), ((y + dy) * width + box.left + dx) * 4);
    }
    return { frame: out, dx, dy };
}

// The engine's HitFrame can begin a wind-up that plays into the actual strike.
const contactCels = {
    9: { Shoot: 2 },
    13: { Strike: 4 },
    15: { Jab: 5 },
    16: { FlapAround: 16 },
    18: { FlapAround: 16 },
    25: { Shock: 7 },
    26: { Shock: 7 },
    27: { Strike: 5 },
    28: { Strike: 5 },
    34: { Attack: 4 },
    37: { Shoot: 3 },
    46: { Shoot: 7 },
    47: { Shoot: 7 },
    53: { Strike: 5 },
    54: { Shoot: 4 },
    55: { Shoot: 3 },
    56: { MultiStrike: 6 },
    57: { Strike: 5 },
    61: { Attack: 5 },
    62: { Attack: 3 },
    66: { Strike: 4 },
    67: { Punch: 5 },
    68: { Punch: 4 },
    69: { Strike: 4 },
    71: { Strike: 7 },
    77: { RearUp: 9 },
    83: { Strike: 6 },
    84: { MultiStrike: 6 },
    85: { Jab: 4 },
    86: { Attack: 4 },
    89: { Shoot: 3 },
    93: { MultiStrike: 4 },
    94: { Strike: 6 },
    96: { Shoot: 5 },
    99: { Strike: 6 },
    103: { Shoot: 3 },
    104: { Strike: 5 },
    105: { Shoot: 3, Strike: 4 },
    106: { Kick: 4 },
    107: { Punch: 5 },
    108: { Lick: 4 },
    109: { Gas: 7 },
    110: { Gas: 7 },
    113: { Shoot: 9 },
    115: { Strike: 5 },
    117: { Shoot: 2 },
    122: { Shoot: 8 },
    123: { Slice: 6 },
    124: { Shoot: 3 },
    125: { Punch: 5 },
    126: { Strike: 5 },
    130: { Shoot: 3 },
    131: { Shoot: 3 },
    134: { Shoot: 3 },
    135: { Shoot: 2 },
    137: { Shoot: 3 },
    138: { Shoot: 6 },
    139: { Shoot: 3 },
    142: { Attack: 4 },
    143: { Stomp: 7 },
    148: { Shoot: 4 },
    149: { Attack: 5 },
    150: { Shoot: 7 },
};
function schedule(source, id) {
    // Nidorina draws her hind legs in and pushes off twice; each kick needs its
    // own loaded pose and extension before both feet take her weight again.
    if (id === 30 && source.clip === 'Hop') return [null, 0, 2, 5, 7, 2, 7, 8, 5, 3, 0, null];
    const holds = source.durations,
        last = holds.length - 1;
    const contact = clamp(contactCels[id]?.[source.clip] ?? source.hitFrame ?? Math.round(last * 0.55), 0, last);
    const starts = [0];
    for (const hold of holds) starts.push(starts.at(-1) + hold);
    function celAt(t) {
        let i = 0;
        while (i < last && t >= starts[i + 1]) i++;
        return i;
    }
    // Sample actual source time on either side of contact: rapid turns and extended
    // native holds survive even where a clip has considerably more than twelve cels.
    const lead = [0, 0.15, 0.42, 0.74, 0.95],
        follow = [0.16, 0.39, 0.71, 1];
    return [
        null,
        ...lead.map((t) => celAt(t * starts[contact])),
        contact,
        ...follow.map((t) => celAt(starts[contact] + t * (starts[last + 1] - starts[contact]))),
        null,
    ];
}

// Attachment follows the limb that delivers each species' selected technique.
// Head, hand and body landmarks come from the artist's Offsets.png for each cel.
const anatomyGroups = {
    bulb: [1, 2, 3, 43, 45, 46, 47, 103, 135],
    hand: [
        15, 27, 28, 35, 53, 56, 57, 61, 62, 64, 65, 66, 67, 68, 69, 71, 74, 75, 88, 89, 93, 94, 96, 97, 98, 99, 114,
        115, 122, 123, 125, 126, 141, 150, 151,
    ],
    wing: [12, 16, 17, 18, 145],
    horn: [13, 29, 32, 33, 34, 86, 111, 112, 118, 127],
    foot: [30, 31, 50, 51, 76, 77, 95, 106, 129, 143],
    core: [11, 14, 36, 73, 81, 82, 90, 92, 100, 101, 102, 109, 110, 113, 120, 121, 132],
    cheek: [25, 26],
    weapon: [83, 104, 105],
    cannon: [9],
    brow: [48, 49, 52, 54, 63, 80, 91],
};
const attachment = new Map(Object.entries(anatomyGroups).flatMap(([key, ids]) => ids.map((id) => [id, key])));

function closestVisible(frame, width, box, x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom && frame[(y * width + x) * 4 + 3])
        return [x, y];
    let nearest = [box.left, box.top],
        cost = Infinity;
    for (let v = box.top; v <= box.bottom; v++) {
        const vertical = (v - y) ** 2;
        if (vertical >= cost) continue;
        for (let u = box.left; u <= box.right; u++) {
            const distance = (u - x) ** 2 + vertical;
            if (distance < cost && frame[(v * width + u) * 4 + 3]) {
                cost = distance;
                nearest = [u, v];
            }
        }
    }
    return nearest;
}

function landmark(source, row, cel, key, origin, scale, shift) {
    const point = source.markers?.[key]?.[row]?.[cel];
    return point
        ? [origin.x + (point[0] + 0.5) * scale + shift[0], origin.y + (point[1] + 0.5) * scale + shift[1]]
        : null;
}

// Selected anatomical tips are occluded by the artist's native motion arcs. These
// coordinates were traced on the source cels (south clockwise through southwest).
// The cannon follows Blastoise's head/body recoil; the recoiling muzzle is behind
// its flash. At release the bone leaves Marowak's gripping hand and the kick
// meets the target at the toe, which is independent of PMD's two hand markers.
const cannonTips = [
    [31, 18],
    [16, 21],
    [23, 20],
    [31, 15],
    [31, 7],
    [12, 15],
    [21, 21],
    [28, 20],
];
const farCannonTips = [
    [11, 18],
    [31, 16],
    [32, 8],
    [19, 9],
    [11, 7],
    [24, 9],
    [10, 7],
    [10, 16],
];
const raisedBone = [
    [28, 18],
    [15, 22],
    [7, 7],
    [6, 7],
    [27, 8],
    [31, 9],
    [27, 19],
    [28, 16],
];
const throwingHand = [
    [11, 20],
    [27, 17],
    [25, 12],
    [13, 10],
    [9, 17],
    [8, 18],
    [11, 19],
    [12, 21],
];
const kickToes = {
    4: [
        [29, 35],
        [39, 28],
        [38, 17],
        [29, 14],
        [14, 9],
        [10, 14],
        [4, 21],
        [16, 36],
    ],
    5: [
        [35, 30],
        [37, 18],
        [31, 14],
        [15, 10],
        [11, 13],
        [4, 21],
        [14, 33],
        [29, 36],
    ],
};
const tongueTip = [
    [23, 36],
    [38, 31],
    [43, 27],
    [37, 17],
    [23, 13],
    [9, 17],
    [3, 27],
    [7, 31],
];
function socket({ frame, box, id, dx, dy, width, marks, source, cel, row, origin, scale, shift, secondary = false }) {
    const { left: l, top: t, width: w, height: h } = box;
    const middle = [l + (w - 1) / 2, t + (h - 1) / 2];
    const center = marks.center ?? middle;
    const head = marks.head ?? [middle[0] + dx * w * 0.2, t + h * (0.38 + dy * 0.09)];
    const kind = attachment.get(id) ?? 'mouth';
    const point = (x, y) => closestVisible(frame, width, box, x, y);
    const inCell = (x, y) =>
        point(
            origin.x + shift[0] + (x - source.origin[0] + 0.5) * scale,
            origin.y + shift[1] + (y - source.origin[1] + 0.5) * scale,
        );
    if (id === 9 && source.clip === 'Shoot') {
        // The two barrels lean with the upper shell. Match one visible muzzle
        // on cell 1 and carry its offset using the changing body landmark.
        const reference = source.markers.center[row][1];
        const current = source.markers.center[row][cel ?? 0];
        const [x, y] = (secondary ? farCannonTips : cannonTips)[row];
        return inCell(x + current[0] - reference[0], y + current[1] - reference[1]);
    }
    if (cel !== null) {
        if (id === 105 && source.clip === 'Shoot') return inCell(...(cel < 3 ? raisedBone : throwingHand)[row]);
        if (id === 106 && source.clip === 'Kick' && kickToes[cel]) return inCell(...kickToes[cel][row]);
        if (id === 108 && source.clip === 'Lick' && cel === 4) return inCell(...tongueTip[row]);
    }
    const forward = (p) => (p[0] - center[0]) * dx + (p[1] - center[1]) * dy * 0.72;
    const hands = [marks.rightHand, marks.leftHand].filter(Boolean);
    const hand = hands.sort((a, b) => forward(b) - forward(a))[0] ?? [
        middle[0] + dx * w * 0.33,
        t + h * (0.58 + dy * 0.19),
    ];
    switch (kind) {
        case 'core':
            return point(...center);
        case 'brow':
            return point(head[0], head[1] - h * 0.06);
        case 'bulb':
            return point(center[0] - dx * w * 0.08, t + h * (0.24 - dy * 0.055));
        case 'cheek':
            return point(head[0] - (dx ? dx : 1) * w * 0.105, head[1] + h * (0.035 + dy * 0.02));
        case 'hand':
            return point(...hand);
        case 'weapon':
            return point(hand[0] + dx * w * 0.1, hand[1] + h * dy * 0.08);
        case 'cannon':
            return point(center[0] + (dx || 1) * w * 0.22, t + h * (0.29 + dy * 0.04));
        case 'wing':
            return point(...hand);
        case 'horn':
            return point(head[0] + dx * w * 0.12, head[1] - h * 0.105 + dy * h * 0.06);
        case 'foot':
            return point(
                middle[0] + dx * w * (id === 106 ? 0.32 : 0.17),
                t + h * (id === 106 ? 0.61 + dy * 0.15 : 0.91),
            );
        default:
            return point(head[0] + dx * w * 0.075, head[1] + h * (0.045 + dy * 0.075));
    }
}

// Some battle cels start airborne or end in a lunge, even on their last source
// frame. Ease the weight into and out of that offset over the two adjacent cels.
// Preserve the feet on a fixed floor when the apparent shift is a lifting wing.
function settleLargeTransition(indices, frames, locations, anchors, secondaryAnchors, size, width, height) {
    const [end, adjacent, next, held] = indices;
    const rest = locations[end],
        first = locations[adjacent],
        far = locations[held];
    if (Math.hypot(first.cx - rest.cx, first.cy - rest.cy) <= Math.max(4, size * 0.15)) return;
    for (const [column, weight] of [
        [adjacent, 0.2],
        [next, 0.62],
    ]) {
        const box = locations[column];
        const targetX = rest.cx + (far.cx - rest.cx) * weight;
        const targetY = rest.cy + (far.cy - rest.cy) * weight;
        let dy = targetY - box.cy;
        if (Math.abs(rest.bottom - box.bottom) <= 3 && Math.abs(rest.bottom - far.bottom) <= 3) dy = 0;
        const moved = translate(frames[column], box, targetX - box.cx, dy, width, height);
        frames[column] = moved.frame;
        for (const sockets of [anchors, secondaryAnchors]) {
            if (!sockets) continue;
            sockets[column][0] += moved.dx;
            sockets[column][1] += moved.dy;
        }
    }
}

export function composeDirectionalAttack({
    id,
    row,
    technique,
    style,
    source,
    attackFrames,
    idleFrames,
    scale,
    atlas,
    registration,
}) {
    const { frameWidth: width, frameHeight: height, origin } = atlas;
    const indices = schedule(source, id);
    const [dx, dy] = bearings[row],
        [forward, lift] = bodyTrack(style, technique, id);
    const neutral = idleFrames[0],
        neutralBox = bounds(neutral, width, height);
    const size = clamp(Math.sqrt(neutralBox.width * neutralBox.height), 17, 64);
    const frameBounds = new Map([[neutral, neutralBox]]),
        frames = [],
        locations = [],
        anchors = [],
        secondaryAnchors = id === 9 ? [] : undefined;
    for (let col = 0; col < indices.length; col++) {
        const cel = indices[col],
            frame = cel === null ? neutral : attackFrames[cel];
        if (!frameBounds.has(frame)) frameBounds.set(frame, bounds(frame, width, height));
        const box = frameBounds.get(frame);
        const authored = cel === null ? [0, 0] : (source.rootOffsets?.[row]?.[cel] ?? [0, 0]);
        // Scripted PMD clips can travel a room tile or more. The game character
        // stays on its logical tile, so keep the direction/weight and cap the range.
        const settling = [1, 1, 1, 1, 1, 1, 1, 1, 0.86, 0.55, 0.22, 0][col];
        const nativeX = clamp(authored[0] * scale, -size * 0.28, size * 0.28) * settling;
        const nativeY = clamp(authored[1] * scale, -size * 0.23, size * 0.23) * settling;
        const longitudinal = nativeX * dx + nativeY * dy;
        const extra = forward[col] * size * (Math.abs(longitudinal) > size * 0.07 ? 0.38 : 1);
        const moved =
            cel === null
                ? { frame, dx: 0, dy: 0 }
                : translate(
                      frame,
                      box,
                      nativeX + dx * extra,
                      nativeY + dy * extra * 0.78 - lift[col] * size,
                      width,
                      height,
                  );
        const marks = {};
        for (const key of ['head', 'center', 'leftHand', 'rightHand']) {
            // Neutral sockets use the first native pose only when the registration
            // agrees; visual attachment is always snapped to an actual opaque pixel.
            marks[key] = landmark(source, row, cel ?? 0, key, origin, scale, registration?.[cel ?? 0] ?? [0, 0]);
        }
        const parameters = {
            frame,
            box,
            id,
            dx,
            dy,
            width,
            marks,
            source,
            cel,
            row,
            origin,
            scale,
            shift: registration?.[cel ?? 0] ?? [0, 0],
        };
        const [x, y] = socket(parameters);
        if (secondaryAnchors) {
            const [bx, by] = socket({ ...parameters, secondary: true });
            secondaryAnchors.push([bx + moved.dx, by + moved.dy]);
        }
        anchors.push([x + moved.dx, y + moved.dy]);
        frames.push(moved.frame);
        locations.push({
            ...box,
            left: box.left + moved.dx,
            right: box.right + moved.dx,
            top: box.top + moved.dy,
            bottom: box.bottom + moved.dy,
            cx: box.cx + moved.dx,
            cy: box.cy + moved.dy,
        });
    }
    for (const edge of [
        [0, 1, 2, 3],
        [11, 10, 9, 8],
    ]) {
        settleLargeTransition(edge, frames, locations, anchors, secondaryAnchors, size, width, height);
    }
    return { frames, anchors, secondaryAnchors };
}
