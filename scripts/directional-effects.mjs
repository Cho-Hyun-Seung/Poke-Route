// Attack drawings use signed distance towards the target and an offset across
// that line. Suspended objects also have a height above their ground track.
const d = Math.SQRT1_2;
const bearings = [[0, 1], [d, d], [1, 0], [d, -d], [0, -1], [-d, -d], [-1, 0], [-d, d]];
const directions = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];

export const directionalEffectAtlas = {
    frameWidth: 112, frameHeight: 136, columns: 12, rows: 8,
    directions,
    origins: bearings.map(([x, y]) => ({ x: 56 - Math.round(29 * x), y: 69 - Math.round((y < 0 ? 42 : 28) * y) })),
};

const uprightEffects = new Set(['body-slam', 'dig', 'stomp', 'splash', 'explosion', 'harden', 'transform', 'metronome']);
const contactFlashes = new Set(['kick', 'punch', 'chop', 'hammer', 'flurry', 'rake']);
export function effectDrawsBehind(technique, row) {
    // Auras and bursts read over the body. A trail forms on the opposite side
    // from the strike; an ordinary projectile exits on the side being faced.
    // Sparks at a striking limb must stay visible when its extension is
    // foreshortened against the attacker's back in the north-facing drawing.
    if (uprightEffects.has(technique.move) || contactFlashes.has(technique.action)) return false;
    const vertical = bearings[row][1];
    if (technique.move === 'quick-attack' || technique.move === 'extreme-speed') return vertical > 0;
    return vertical < 0;
}

// Transform primitive geometry before rasterization, so diagonal beams keep
// solid outlines. Moving objects can carry independent, upright pixel art.
function transformed(base, point, axes) {
    const projectPoints = points => points.map(([x, y]) => point(x, y));
    function oval(x, y, rx, ry, color) {
        if (axes === 'straight') return base.oval(...point(x, y), rx, ry, color);
        if (axes === 'turn') return base.oval(...point(x, y), ry, rx, color);
        const points = [];
        const steps = Math.max(12, Math.ceil(2 * Math.PI * Math.max(rx, ry)));
        for (let i = 0; i < steps; i++) {
            const a = 2 * Math.PI * i / steps;
            points.push(point(x + rx * Math.cos(a), y + ry * Math.sin(a)));
        }
        base.poly(points, color);
        base.dot(...point(x, y), color);
    }
    function arc(x, y, rx, ry, start, end, color, width = 1) {
        const steps = Math.ceil((end - start) * Math.max(rx, ry));
        let previous = point(x + rx * Math.cos(start), y + ry * Math.sin(start));
        for (let i = 1; i <= steps; i++) {
            const a = start + (end - start) * i / steps;
            const next = point(x + rx * Math.cos(a), y + ry * Math.sin(a));
            base.line(...previous, ...next, color, width);
            previous = next;
        }
    }
    const out = {
        dot: (x, y, color) => base.dot(...point(x, y), color),
        line: (x0, y0, x1, y1, color, width) => base.line(...point(x0, y0), ...point(x1, y1), color, width),
        path: (points, color, width) => base.path(projectPoints(points), color, width),
        poly: (points, color) => base.poly(projectPoints(points), color),
        oval, arc,
        upright: () => out, billboard: () => out,
    };
    return out;
}

export function projectEffect(base, technique, row, frame) {
    if (uprightEffects.has(technique.move)) return base;
    const [dx, dy] = bearings[row];
    const flip = dx > 0 ? -1 : 1;
    const sx = flip * dy, sy = -flip * dx;
    // The old battle drawing of Hydro Pump follows the battle sprite's raised
    // barrel. Directional cannons aim along the new barrel's ground heading.
    const pitch = technique.move === 'hydro-pump' && frame >= 6 ? .31 : 0;
    if (dx === -1 && !pitch) return base;
    const point = (x, y) => [-(dx * x + sx * (y + pitch * x)), dy * x + sy * (y + pitch * x)];
    const axes = pitch || (dx && dy) ? 'oblique' : dy ? 'turn' : 'straight';
    const p = transformed(base, point, axes);
    function uprightAt(x, y, u, v) {
        return transformed(base, (px, py) => [u + px - x, v + py - y], 'straight');
    }
    p.billboard = (x, y) => uprightAt(x, y, ...point(x, y));
    p.upright = (x, height, lateral = 0) => uprightAt(x, height,
        -dx * x - lateral * Math.abs(dy), dy * x + height);
    return p;
}
