// Optional hinge landmarks use the same 0–10 image grid as the shoulder/hip and fingertip/toe.
const hinges = {
    6: { arm: [[2.7,6.2],[6.6,6.4]], wing: [[2.3,2.0],[7.1,1.4]] },
    25: { arm: [[1.9,6.8],[5.7,6.3]], leg: [[2,8.7],[5.2,8.6]] },
    42: { wing: [[2.3,4.3],[7.8,3.7]] },
    53: { leg: [[3.1,7.7],[3.9,7.7],[5.6,7.5],[7.1,7.5]] },
    66: { arm: [[1.8,3.5],[8.1,3.3]], leg: [[3.4,8.2],[6.8,7.9]] },
    68: { arm: [[1.8,2.9],[8,3.0],[2.0,4.5],[8,4.4]], leg: [[2.7,8.1],[7.8,8.3]] },
    106: { leg: [[3.7,3.1],[5.7,8.3]] },
    107: { arm: [[2.8,5.2],[7.6,5.2]], leg: [[2.5,7.5],[7.3,7.2]] },
    143: { arm: [[2.1,5.1],[8.2,4.7]], leg: [[2.8,8.5],[7.4,8.9]] },
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function bindLimb(id, joint, bounds, pixels, poseHinges) {
    const {part, index, rootX, rootY, vx, vy, length} = joint;
    if (!['arm', 'leg', 'wing'].includes(part) || length < 3.5) return;
    const nx = -vy / length;
    const ny = vx / length;
    const midpointX = rootX + vx * .5;
    const midpointY = rootY + vy * .5;
    const landmark = (poseHinges ?? hinges[id])?.[part]?.[index];
    let x, y;
    if (landmark) {
        x = bounds.left + landmark[0] * bounds.width / 10 - rootX;
        y = bounds.top + landmark[1] * bounds.height / 10 - rootY;
    } else {
        // Trace the occupied cross-section to put the hinge on the drawn limb.
        const radius = Math.max(1, Math.round(length * .25));
        let sum = 0, count = 0;
        for (let d = -radius; d <= radius; d++) {
            const px = Math.floor(midpointX + nx * d);
            const py = Math.floor(midpointY + ny * d);
            if (px >= 0 && py >= 0 && px < 96 && py < 96 && pixels[(py * 96 + px) * 4 + 3]) {
                sum += d;
                count++;
            }
        }
        let bend = sum / Math.max(1, count);
        if (Math.abs(bend) < length * .1) {
            const naturalSide = part === 'arm' ? (ny >= 0 ? 1 : -1) : (nx <= 0 ? 1 : -1);
            bend = naturalSide * length * .13;
        }
        x = vx * .5 + nx * bend;
        y = vy * .5 + ny * bend;
    }
    const upper = Math.hypot(x, y);
    const lower = Math.hypot(vx - x, vy - y);
    if (Math.min(upper, lower) < 1) return;
    joint.hinge = { x, y, upper, lower, side: Math.sign(vx * y - vy * x) || 1 };
}

// Solve a shoulder–elbow–hand or hip–knee–foot chain for the requested end position.
export function solveLimb(joint, pose) {
    const h = joint.hinge;
    if (!h || (pose.cos === 1 && pose.sin === 0 && !pose.x && !pose.y)) return null;
    const endX = pose.cos * joint.vx - pose.sin * joint.vy + pose.x;
    const endY = pose.sin * joint.vx + pose.cos * joint.vy + pose.y;
    const reach = Math.max(.001, Math.hypot(endX, endY));
    const extension = Math.max(1, reach / (h.upper + h.lower));
    const upper = h.upper * extension;
    const lower = h.lower * extension;
    const along = clamp((upper ** 2 - lower ** 2 + reach ** 2) / (2 * reach), -upper, upper);
    const bend = h.side * Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
    const elbowX = (endX * along - endY * bend) / reach;
    const elbowY = (endY * along + endX * bend) / reach;
    const lowerX = joint.vx - h.x, lowerY = joint.vy - h.y;
    return {
        upperCos: (elbowX * h.x + elbowY * h.y) / h.upper ** 2,
        upperSin: (elbowY * h.x - elbowX * h.y) / h.upper ** 2,
        lowerCos: ((endX-elbowX) * lowerX + (endY-elbowY) * lowerY) / h.lower ** 2,
        lowerSin: ((endY-elbowY) * lowerX - (endX-elbowX) * lowerY) / h.lower ** 2,
        elbowX, elbowY, h,
    };
}

export function bendSpine(point, bounds, hipX, hipY, body) {
    let {x, y} = point;
    if (body.spine) {
        const t = clamp((hipY - y) / (bounds.height * .42), 0, 1);
        const angle = body.spine * Math.PI / 180 * t * t * (3 - 2 * t);
        const dx = x - hipX, dy = y - hipY;
        x = hipX + dx * Math.cos(angle) - dy * Math.sin(angle);
        y = hipY + dx * Math.sin(angle) + dy * Math.cos(angle);
    }
    if (body.wave) {
        const vertical = body.wave.axis === 'vertical';
        const t = vertical ? (y - bounds.top) / bounds.height : (x - bounds.left) / bounds.width;
        const delta = Math.sin(body.wave.phase - t * 4.4) * body.wave.amplitude * (.22 + .78 * t);
        if (vertical) x += delta;
        else y += delta;
    }
    return {x, y};
}

export function locomotionPose(body, style, phase, bounds, quickWings) {
    const beat = Math.sin(phase);
    switch (style) {
    case 'swimmer':
    case 'slither':
        return { ...body, spine: 2 * beat, wave: {
            phase, axis: style === 'slither' ? 'vertical' : 'horizontal',
            amplitude: Math.min(4, bounds.width * .055),
        } };
    case 'flyer': {
        const stroke = phase * (quickWings ? 2 : 1);
        return { ...body, y: body.y + 1.3 * Math.sin(stroke - .6),
            spine: 3.8 * Math.sin(stroke - .5), angle: body.angle + 2 * Math.sin(stroke - .75) };
    }
    case 'hopper':
        return { ...body, spine: 5 * Math.cos(phase), stretch: body.stretch + .07 * Math.cos(phase) };
    case 'burrow':
        return { ...body, spine: 3 * beat, stretch: body.stretch * 1.3 };
    case 'hover':
        return { ...body, spine: 2.8 * Math.sin(phase - .45) };
    case 'crawler':
        return { ...body, spine: 3.2 * Math.sin(phase - .45), wave: {
            axis: 'horizontal', phase, amplitude: Math.min(2, bounds.height * .034),
        } };
    default:
        return body;
    }
}

// A paw and the pixels immediately around its sole follow the same leg.
// Horizontal runs distinguish neighboring legs wherever the source has a visible gap.
export function bindSoles(mesh, pixels, bounds) {
    const legs = mesh.joints.map((joint, index) => ({joint, index})).filter(({joint}) =>
        joint.part === 'leg' && joint.vy > 1 && joint.rootY + joint.vy >= bounds.top + .7 * bounds.height);
    if (legs.length === 0) return;
    const firstHip = Math.min(...legs.map(({joint}) => joint.rootY));
    const rows = new Map();
    for (let row = Math.floor(firstHip); row < bounds.bottom; row++) {
        const runs = [];
        let x = bounds.left;
        while (x < bounds.right) {
            if (!pixels[(row * 96 + x) * 4 + 3]) { x++; continue; }
            const left = x;
            do { x++; } while (x < bounds.right && pixels[(row * 96 + x) * 4 + 3]);
            runs.push({ left, right: x });
        }
        rows.set(row, runs);
    }

    const points = [];
    const triangles = [];
    const vertexCache = new Map();
    // Give separated paws independent vertices even where their projected outlines touch.
    for (let k = 0; k < mesh.triangles.length; k += 3) {
        const indices = mesh.triangles.slice(k, k + 3);
        const corners = indices.map(index => mesh.points[index]);
        const cx = Math.floor(Math.min(...corners.map(p => p.x))) + .5;
        const cy = Math.floor(Math.min(...corners.map(p => p.y))) + .5;
        const run = rows.get(Math.floor(cy))?.find(r => cx >= r.left && cx < r.right);
        const owners = run ? legs.filter(({joint}) => {
            const t = (cy - joint.rootY) / joint.vy;
            const center = joint.rootX + joint.vx * clamp(t, 0, 1);
            return t >= -.12 && center >= run.left - 1.5 && center <= run.right + 1.5 &&
                Math.abs(cx - center) < Math.max(5, joint.length * .9);
        }) : [];
        const suffix = owners.map(owner => owner.index).join(',');
        for (const index of indices) {
            const key = index + ':' + suffix;
            if (!vertexCache.has(key)) {
                const p = mesh.points[index];
                let weights = p.weights;
                if (owners.length) {
                    const candidates = owners.map(({joint, index}) => {
                        const t = clamp((p.y - joint.rootY) / joint.vy, 0, 1);
                        const center = joint.rootX + joint.vx * t;
                        const width = Math.max(2, joint.length * .32);
                        const near = Math.exp(-.5 * ((p.x - center) / width) ** 2);
                        return { joint, index, near, reach: t * t * (3 - 2 * t) };
                    });
                    const mass = candidates.reduce((sum, c) => sum + c.near, 0);
                    const owned = candidates.reduce((sum, c) => sum + c.reach * c.near / mass, 0);
                    const others = weights.filter(w => mesh.joints[w.index].part !== 'leg');
                    const otherMass = others.reduce((sum, w) => sum + w.weight, 0);
                    weights = others.map(w => ({ ...w, weight: w.weight * Math.min(1, (1 - owned) / Math.max(.001, otherMass)) }));
                    for (const {joint, index, reach, near} of candidates) {
                        const u = p.x - joint.rootX, v = p.y - joint.rootY;
                        const t = clamp(((u * joint.vx + v * joint.vy) / joint.length ** 2 - .39) / .22, 0, 1);
                        weights.push({ index, x: u, y: v, weight: reach * near / mass, lower: t * t * (3 - 2 * t) });
                    }
                }
                vertexCache.set(key, points.length);
                points.push({x: p.x, y: p.y, weights});
            }
            triangles.push(vertexCache.get(key));
        }
    }
    mesh.points = points;
    mesh.triangles = triangles;
}
