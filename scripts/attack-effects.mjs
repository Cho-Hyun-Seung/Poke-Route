import { directionalEffectAtlas, projectEffect } from './directional-effects.mjs';
export { directionalEffectAtlas, effectDrawsBehind } from './directional-effects.mjs';

// Drawing coordinates use positive x towards the opponent and positive y towards the floor.
export const effectAtlas = {
    frameWidth: 112, frameHeight: 80, columns: 4, rows: 3,
    origin: { x: 84, y: 41 }, nativeFacing: 'left',
};

const colors = {
    leaf: [0x215331, 0x448d3b, 0x9ddb46, 0xefffa3],
    sun: [0x94602f, 0xd7a23d, 0xf9e65a, 0xffffcb],
    fire: [0x9d3b36, 0xe45229, 0xffa32e, 0xffed9b],
    water: [0x24568a, 0x227db6, 0x63c8eb, 0xe1fcff],
    ice: [0x435d9e, 0x619dce, 0x9ee6f6, 0xf3ffff],
    bolt: [0x936034, 0xe2a131, 0xffde3c, 0xfffdac],
    mind: [0x6e487e, 0xb462ae, 0xef9fcf, 0xffe4f6],
    ghost: [0x393554, 0x605286, 0x9279c5, 0xf1b9fa],
    poison: [0x57345e, 0x874196, 0xb46bb2, 0xf2adcd],
    song: [0x825076, 0xbc668f, 0xf49fad, 0xffe1ce],
    wind: [0x48858b, 0x88b8b5, 0xbeefdc, 0xf0fff2],
    earth: [0x644b47, 0x946d52, 0xc69c6b, 0xeed5a2],
    claw: [0x655777, 0x997e9a, 0xe9bed1, 0xfff4de],
    hit: [0x974b3e, 0xd87442, 0xffbc62, 0xfff2bf],
    silk: [0x676a8d, 0x9aa3bc, 0xcbd9df, 0xfffcf0],
    dragon: [0x544387, 0x7860bc, 0x9aabff, 0xffb9db],
};
const tau = 2 * Math.PI;
const atlasWidth = effectAtlas.columns * effectAtlas.frameWidth;
const atlasHeight = effectAtlas.rows * effectAtlas.frameHeight;

function painter(pixels, frame, layout = effectAtlas, origin = effectAtlas.origin, bounds) {
    const left = frame % layout.columns * layout.frameWidth;
    const top = Math.floor(frame / layout.columns) * layout.frameHeight;
    const width = layout.columns * layout.frameWidth;

    function dot(x, y, color) {
        const u = origin.x - Math.round(x);
        const v = origin.y + Math.round(y);
        if (u < 1 || v < 1 || u >= layout.frameWidth - 1 || v >= layout.frameHeight - 1) {
            throw new Error('Attack effect exceeds cell at ' + [x, y]);
        }
        if (bounds) {
            if (u < bounds[0]) bounds[0] = u;
            if (v < bounds[1]) bounds[1] = v;
            if (u >= bounds[2]) bounds[2] = u + 1;
            if (v >= bounds[3]) bounds[3] = v + 1;
        }
        const index = ((top + v) * width + left + u) * 4;
        pixels.writeUInt32BE(color * 256 + 255, index);
    }

    function line(x0, y0, x1, y1, color, width = 1) {
        const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1));
        const radius = (width - 1) / 2;
        for (let i = 0; i <= steps; i++) {
            const x = x0 + (x1 - x0) * i / steps;
            const y = y0 + (y1 - y0) * i / steps;
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dy = -radius; dy <= radius; dy++) dot(x + dx, y + dy, color);
            }
        }
    }

    function poly(points, color) {
        const ys = points.map(point => point[1]);
        for (let y = Math.floor(Math.min(...ys)); y < Math.ceil(Math.max(...ys)); y++) {
            const intersections = [];
            for (let i = 0; i < points.length; i++) {
                const [x0, y0] = points[i];
                const [x1, y1] = points[(i + 1) % points.length];
                if ((y0 <= y + .5) === (y1 <= y + .5)) continue;
                intersections.push(x0 + (y + .5 - y0) * (x1 - x0) / (y1 - y0));
            }
            intersections.sort((a, b) => a - b);
            for (let i = 0; i < intersections.length; i += 2) {
                for (let x = Math.ceil(intersections[i] - .5); x < intersections[i + 1] - .5; x++) dot(x, y, color);
            }
        }
    }

    function oval(x, y, rx, ry, color) {
        rx = Math.max(.75, rx);
        ry = Math.max(.75, ry);
        for (let dy = -Math.floor(ry); dy <= ry; dy++) {
            const half = rx * Math.sqrt(1 - (dy / ry) ** 2);
            for (let dx = -Math.floor(half); dx <= half; dx++) dot(x + dx, y + dy, color);
        }
    }

    function arc(x, y, rx, ry, start, end, color, width = 1) {
        const steps = Math.ceil((end - start) * Math.max(rx, ry));
        let lastX = x + Math.cos(start) * rx;
        let lastY = y + Math.sin(start) * ry;
        for (let i = 1; i <= steps; i++) {
            const angle = start + (end - start) * i / steps;
            const nextX = x + Math.cos(angle) * rx;
            const nextY = y + Math.sin(angle) * ry;
            line(lastX, lastY, nextX, nextY, color, width);
            lastX = nextX;
            lastY = nextY;
        }
    }

    function path(points, color, width = 1) {
        for (let i = 1; i < points.length; i++) line(...points[i - 1], ...points[i], color, width);
    }

    const p = { dot, line, poly, oval, arc, path, upright: () => p, billboard: () => p };
    return p;
}

function glint(p, x, y, r, c) {
    p = p.billboard(x, y);
    p.line(x - r, y, x + r, y, c[2]);
    p.line(x, y - r - 1, x, y + r + 1, c[2]);
    p.dot(x, y, c[3]);
}

function jewel(p, x, y, rx, ry, c, skew = 0) {
    p.poly([[x - rx, y], [x + skew, y - ry], [x + rx, y], [x - skew, y + ry]], c[0]);
    p.poly([[x - rx + 1, y], [x + skew, y - ry + 1], [x + rx - 1, y]], c[2]);
    p.poly([[x + skew, y - ry + 1], [x + rx - 1, y], [x - skew, y + ry - 1]], c[1]);
    p.line(x + skew, y - ry + 1, x, y, c[3]);
}

function chargeGlints(p, f, c) {
    const distance = 2 + (5 - f) * 3;
    const angle = (f - 2) * .62;
    for (let i = 0; i < 3; i++) {
        glint(p, Math.cos(angle + i * tau / 3) * distance,
            Math.sin(angle + i * tau / 3) * distance * .78, f === 4 && i === 0 ? 2 : 1, c);
    }
    if (f > 3) p.oval(0, 0, f - 3, f - 3, c[3]);
}

function flame(p, f, move) {
    const c = colors.fire;
    if (f < 6) {
        for (let i = 0; i < f - 1; i++) {
            const x = i * 3 - 3;
            const y = -((f + i * 2) % 5);
            p.upright(x, y).poly([[x - 2, y], [x, y - 3 - i], [x, y - 2], [x + 2, y + 1], [x, y + 2]], c[1 + i % 3]);
        }
        return;
    }
    const k = f - 6;
    const muzzle = [0, 0, 4, 21, 39][k];
    const reach = [31, 52, 64, 70, 72][k];
    const amp = [5, 8, 10, 6, 3][k];
    const spin = move === 'fire-spin' || move === 'flame-wheel';
    for (let strand = 0; strand < (spin ? 2 : 1); strand++) {
        const top = [], bottom = [], coreTop = [], coreBase = [];
        for (let j = 0; j <= 16; j++) {
            const t = j / 16;
            const x = muzzle + t * (reach - muzzle);
            const y = -3 * t + (spin ? Math.sin(t * tau * 1.15 + k + strand * Math.PI) * (3 + 11 * t) : Math.sin(8 * t + k) * 1.7);
            const thick = (.6 + amp * Math.sin(t * Math.PI) * (.5 + .5 * t) + ((j + k) % 3 === 0 ? amp * .5 : 0)) * (spin ? .62 : 1);
            top.push([x, y - thick]);
            bottom.push([x, y + thick * .78]);
            coreTop.push([x, y - thick * .62]);
            coreBase.push([x, y + thick * .22]);
        }
        p.poly(top.concat(bottom.reverse()), c[strand === 0 ? 1 : 0]);
        p.poly(coreTop.concat(coreBase.reverse()), c[2]);
        if (k < 3) p.path(coreTop.slice(1, 8), c[3]);
    }
    for (let j = 0; j < 5; j++) {
        const x = reach - 22 + (j * 7 + k * 2) % 27;
        const y = -8 - ((j * 3 + k * 2) % 9);
        p.upright(x, y, (j - 2) * 2).line(x, y, x - 1 - j % 3, y + 2, c[1 + j % 2]);
    }
}

function liquid(p, f, move) {
    const c = colors.water;
    if (f < 6) {
        for (let i = 0; i < Math.min(f - 1, 3); i++) {
            const x = (i - 1) * (7 - f);
            p.oval(x, -1 - i % 2 * (6 - f), 1.5 + (f - 2) / 2, 1.5, c[1]);
            p.dot(x, -2 - i % 2 * (6 - f), c[3]);
        }
        return;
    }
    const k = f - 6;
    const start = [0, 0, 8, 23, 42][k], end = [29, 53, 66, 71, 72][k];
    const wave = move === 'surf' || move === 'aqua-tail';
    const cannon = move === 'hydro-pump';
    const thick = (move === 'hydro-pump' || wave ? 7 : 4.6) * [1, 1.25, 1.1, .76, .42][k];
    const top = [], bottom = [];
    for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        const x = start + (end - start) * t;
        const y = wave ? -10 * Math.sin(t * Math.PI) - 5 * t : cannon ? -x * .31 : -t * 3;
        const h = cannon
            ? thick * (.1 + .9 * Math.sin(Math.PI * t ** 1.55)) + .7
            : thick * (.28 + .72 * Math.sin(Math.PI * t)) + .6;
        top.push([x, y - h - Math.sin(t * 13 + k) * 1.3]);
        bottom.push([x, y + h]);
    }
    p.poly(top.concat([...bottom].reverse()), c[0]);
    p.poly(top.map(([x, y]) => [x, y + 1]).concat([...bottom].reverse().map(([x, y]) => [x, y - 1])), c[1]);
    for (let j = 0; j < 2; j++) {
        const wavelet = top.map(([x, y], i) => [x, y + 2 + (1 + Math.sin(i * .72 + j * Math.PI + k)) * thick * .6]);
        p.path(wavelet.slice(1 + j, 13 + j), c[2 + j], j === 0 && thick > 5 ? 2 : 1);
    }
    for (let i = 0; i < 5; i++) {
        const x = end - (i * 5 + k) % 27;
        const y = (cannon ? -x * .31 : 0) + (i % 2 ? -1 : 1) * (thick + (3 * i + k) % 7);
        p.line(x - 2, y, x, y - 1, c[i % 2 + 1]);
    }
}

function freeze(p, f, move) {
    const c = colors.ice;
    if (f < 6) {
        chargeGlints(p, f, c);
        if (f > 3) jewel(p, 0, 0, f - 1, f, c);
        return;
    }
    const k = f - 6;
    const start = [0, 0, 6, 24, 45][k], end = [37, 58, 65, 69, 72][k];
    if (!/icicle|shard/.test(move)) {
        const chain = [];
        for (let i = 0; i <= 9; i++) chain.push([start + (end - start) * i / 9, Math.sin(i * 2.45 + k * 1.1) * 2.1 - i * .4]);
        p.path(chain, c[1], k < 3 ? 4 : 2);
        p.path(chain, c[3]);
    }
    for (let j = 0; j < 3; j++) {
        const t = (j + 1) / 3;
        const side = j === 2 ? 0 : j % 2 ? 1 : -1;
        const x = start + (end - start) * t;
        const y = -4 * t + side * (3 + (k + j) % 3 * 2);
        const radius = (k < 3 ? 7 : 4) - j % 2;
        jewel(p, x, y, radius, radius * (move === 'ice-beam' ? .74 : .48), c, 2);
    }
    if (k === 1 || k === 3) glint(p, end - 9, -12, 2, c);
}

function zig(p, points, c, width) {
    p.path(points, c[0], width + 2);
    p.path(points, c[2], width);
    p.path(points, c[3]);
}

function electric(p, f, move) {
    const c = colors.bolt;
    if (f < 6) {
        const radius = 2 + f;
        for (const side of [-1, 1]) {
            const z = side * radius;
            p.path([[0, side], [z - 2, -3], [z - 2, 1], [z + 3, -radius]], c[1], 2);
            p.path([[0, side], [z - 2, -3], [z - 2, 1], [z + 3, -radius]], c[3]);
        }
        return;
    }
    const k = f - 6;
    const scale = move === 'thunder-shock' ? .6 : 1;
    const start = [0, 0, 8, 24, 41][k] * scale, end = [45, 62, 69, 70, 69][k] * scale;
    const thunder = move === 'thunder';
    const points = [[start, 0]];
    for (let i = 1; i <= 3; i++) {
        const x = start + (end - start) * (i - .3) / 3;
        const y = ((i + k) % 2 ? -1 : 1) * (3 + (i * 5 + k) % 8);
        points.push([x, y], [x - 3, y * -.4]);
    }
    points.push([end, -2]);
    if (k < 4) zig(p, points, c, thunder ? 3 : 2);
    const [xx, yy] = points[3];
    p.path([[xx, yy], [xx + 6, yy - 9], [xx + 4, yy - 7], [xx + 13, yy - 13]], c[1], 2);
    p.path([[xx, yy], [xx + 6, yy - 9], [xx + 4, yy - 7], [xx + 13, yy - 13]], c[3]);
    if (thunder && k < 3) {
        zig(p.upright(end, 0), [[end - 5, -35], [end + 1, -24], [end - 5, -24], [end + 4, -13], [end, -13], [end, -1]], c, 4);
    }
    glint(p, end, -2, 5 - k, c);
}

function spheres(p, x, y, r, c, hollow = false) {
    p = p.billboard(x, y);
    if (hollow) {
        p.arc(x, y, r, r * .89, 0, tau, c[1]);
        p.arc(x, y, r - 1, (r - 1) * .89, Math.PI * 1.04, Math.PI * 1.72, c[3]);
        p.dot(x + r - 1, y + 1, c[2]);
    } else {
        p.oval(x, y, r, r * .88, c[0]);
        p.oval(x, y - .6, r - .9, r * .88 - .9, c[1]);
        p.oval(x + r * .18, y - r * .28, r * .58, r * .31, c[2]);
        p.dot(x + r * .42, y - r * .44, c[3]);
    }
}

function globes(p, f, move, family) {
    const c = family === 'bubble' ? colors.water : family === 'shadow' ? colors.ghost : colors.poison;
    const gaseous = /gas|smog|mist|haze/.test(move);
    const ghost = family === 'shadow';
    if (f < 6) {
        const r = 1.1 + (f - 2) * 1.24;
        spheres(p, 1, -1, r, c, family === 'bubble');
        if (f > 3) p.arc(1, -1, r + 3, r + 2, f * .9, f * .9 + Math.PI, c[2]);
        return;
    }
    const k = f - 6;
    const head = [15, 31, 49, 62, 70][k];
    if (ghost) {
        const radius = [6, 9, 10, 8, 3][k];
        p.arc(head - radius * .5, -1, radius + 4, radius * .7, .1 + k, 3.9 + k, c[1], 2);
        spheres(p, head, -2, radius, c);
        p.arc(head + 1, -2, radius, radius * .65, 2.4 + k, 5.6 + k, c[2]);
        for (let j = 0; j < 3; j++) p.path([[head - radius - 8 + j, j * 4 - 4], [head - radius - 3 + j, j * 4 - 6], [head - radius + 2, j * 3 - 4]], c[1 + j % 2]);
        return;
    }
    if (move === 'sludge-bomb') {
        const y = -2 - 9 * Math.sin(k * Math.PI / 4);
        spheres(p.upright(head, y), head, y, [5, 7, 8, 6, 4][k], c);
        for (let i = 1; i <= 3; i++) {
            const x = head - i * 4, height = y - 2 + i % 2 * 3;
            spheres(p.upright(x, height, i % 2 ? 2 : -2), x, height, 3.4 - i * .55, c);
        }
        return;
    }
    const broad = /bomb|beam|sludge/.test(move);
    for (let i = 4; i >= 0; i--) {
        const x = head - i * (broad ? 6 : 4);
        const y = (move === 'sludge-wave' ? -7 * Math.sin(k + i * .8) : (i % 2 ? 1 : -1) * (i === 0 ? 1 : i + k)) + (gaseous ? -k * 2 : 0);
        const radius = Math.max(1.7, (i === 0 ? 6.5 : 5.7 - i * .64) + (gaseous ? k : 0) - (k > 2 ? (k - 2) * 1.3 : 0));
        spheres(p.upright(x, y, (i % 2 ? 1 : -1) * i * 1.5), x, y, radius, c, family === 'bubble');
    }
}

function rings(p, f, c, singing = false) {
    if (f < 6) {
        const r = 7.5 - f;
        p.arc(1, 0, r, r + 1, -1 + .5 * f, 3 + .5 * f, c[1], 2);
        if (f > 2) p.arc(1, 0, r + 3, r + 3, 2.9 - f, 5.8 - f, c[2]);
        return;
    }
    const k = f - 6;
    const reach = [15, 31, 48, 59, 70][k];
    for (let i = 0; i < 3; i++) {
        const x = reach - i * 11;
        if (x < 1) continue;
        const y = singing ? -7 * Math.sin(i * 1.72 + f * .75) - k * 2 : -2;
        const h = 5 + (3 - i) * 1.4 + k;
        if (singing) {
            const note = p.upright(x, y, 3 * (i - 1));
            note.oval(x, y + 3, 2.6, 2, c[0]);
            note.line(x + 2, y + 3, x + 2, y - 7, c[0], 2);
            note.path([[x + 2, y - 7], [x - 2, y - 6], [x - 4, y - 3]], c[1], 2);
            note.dot(x + 1, y + 2, c[3]);
        } else {
            p.arc(x, y, 3 + k, h, -1.82, 1.82, c[0], 2);
            p.arc(x, y, 3 + k, h, -1.48, 1.15, c[2]);
            p.arc(x - 2, y, 3 + k, h - 2, 1.7, 4.1, c[1]);
        }
    }
}

function vine(p, f, move) {
    const c = colors.leaf;
    const reach = [0, 0, 4, 7, 9, 13, 54, 67, 51, 35, 13][f];
    const amplitude = f < 6 ? 5 + f : [8, 5, 13, 11, 5][f - 6];
    const path = [];
    for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const x = reach * t - (f < 6 ? 9 * Math.sin(t * tau) : 0);
        const y = Math.sin(t * (f < 6 ? tau : 4.9) + (f < 6 ? f * .25 : (f - 6) * .65)) * amplitude * Math.sin(t * 2.12);
        path.push([x, y]);
    }
    if (move === 'power-whip') {
        const second = path.slice(0, 25).map(([x, y], i) => [x - 1.5, y + Math.sin(i * .31) * 3.5]);
        p.path(second, c[0], 3);
        p.path(second, c[2]);
    }
    p.path(path.slice(0, 20), c[0], 4);
    p.path(path.slice(18), c[0], 2);
    p.path(path.slice(0, 21), c[1], 2);
    p.path(path.slice(9, 27), c[2]);
}

function leaves(p, f, move) {
    const petals = move === 'petal-dance';
    const c = petals ? colors.song : colors.leaf;
    if (f < 6) { chargeGlints(p, f, c); return; }
    const k = f - 6;
    const reach = [14, 29, 45, 58, 67][k];
    for (let i = 0; i < 3; i++) {
        const x = reach - i * 8;
        const y = Math.sin(k * .94 + i * 2.2) * (petals ? 12 + i * 2 : 5 + i * 2);
        const tilt = Math.cos(k * .81 + i) * 3;
        p.poly([[x - 6, y + tilt], [x - 2, y - 3], [x + 2, y - 4], [x + 6, y - tilt], [x + 3, y + 2], [x, y + 3]], c[0]);
        p.poly([[x - 5, y + tilt], [x - 1, y - 2], [x + 5, y - tilt], [x, y + 1]], c[2]);
        p.line(x - 4, y + tilt, x + 4, y - tilt, c[1]);
    }
}

function ray(p, f, c, dragon = false) {
    if (f < 6) { chargeGlints(p, f, c); return; }
    const k = f - 6;
    const start = [0, 0, 10, 29, 49][k], end = [41, 62, 70, 73, 72][k];
    const w = [3.6, 5.4, 4, 2.3, 1.4][k];
    const points = [];
    for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        points.push([start + (end - start) * t, -2 * t + (dragon ? Math.sin(t * tau * 1.3 + k) * 3.8 : 0)]);
    }
    p.path(points, c[1], Math.max(2, Math.round(2 * w)));
    p.path(points, c[2], Math.max(1, Math.round(w)));
    p.path(points, c[3]);
    for (let i = 0; i < 3; i++) {
        const x = start + (end - start) * (i + .55) / 3;
        const y = dragon ? -2 + Math.sin(i * 2.3 + k) * 3.8 : -1;
        p.arc(x, y, 2 + w * .55, 3 + w * 1.3, .7 + k * .7 + i, 4.5 + k * .7 + i, c[2]);
    }
    glint(p, end - 2, -2, Math.max(1, 4 - k), c);
}

function seeds(p, f, move) {
    const c = /sleep|cotton/.test(move) ? colors.ice : /stun/.test(move) ? colors.sun : /poison/.test(move) ? colors.poison : colors.leaf;
    const start = Math.max(0, f - 5);
    const count = f < 6 ? f - 1 : 11;
    for (let j = 0; j < count; j++) {
        const x = f < 6 ? j * 2 - 2 : start * (4.7 + j % 4 * 1.9) + .6 * j;
        const y = Math.sin(f * .41 + j * 2.31) * (1.8 + start + j % 3 * 2.3) - 3 - start;
        const particle = p.upright(x, y, Math.sin(j * 1.93) * (3 + start));
        if (j % 4 === 0) {
            particle.oval(x, y, 2.3, 1.8, c[1]);
            particle.dot(x, y - 1, c[3]);
        } else if (j % 3 === 0) glint(particle, x, y, 1, c);
        else particle.dot(x, y, c[j % 3]);
    }
}

function air(p, f) {
    const c = colors.wind;
    const k = Math.max(0, f - 6);
    const lead = f < 6 ? f - 1 : [17, 33, 48, 59, 68][k];
    const r = f < 6 ? f - 1.2 : [6, 9, 10, 8, 5][k];
    for (let i = 0; i < (f < 6 ? 2 : 3); i++) {
        const x = lead - i * (f < 6 ? 2 : 7.5);
        const y = -2 - i * 2;
        const a = -.7 + i * 1.6 + k * .75;
        const rx = r * (1.1 - i * .11);
        const ry = r * (.7 + i * .19);
        p.arc(x, y, rx, ry, a, a + 4.2, c[1], 2);
        p.arc(x, y, rx, ry, a + .18, a + 2.7, c[3]);
        p.arc(x, y, rx + 2, ry + 2, a + 1, a + 2.8, c[0]);
    }
}

function chippedStone(p, x, y, s, c) {
    p = p.upright(x, y, Math.sin(x * .42) * 2.5);
    const offsets = [[-1, -.4], [-.3, -1], [.57, -.9], [1, -.1], [.5, .8], [-.6, 1], [-1.1, .25]];
    p.poly(offsets.map(([u, v]) => [x + u * s, y + v * s]), c[0]);
    p.poly([[x - s + 1, y], [x - s * .35, y - s + 1], [x + s * .57, y - s * .8], [x + s * .28, y + s * .12]], c[2]);
    p.poly([[x - s + 1, y + 1], [x + s * .28, y + s * .12], [x + s * .42, y + s * .67], [x - s * .55, y + s * .75]], c[1]);
}

function geology(p, f, ground) {
    const c = colors.earth;
    if (f < 6) {
        for (let i = 0; i < f - 1; i++) chippedStone(p, (i % 2 ? -1 : 1) * (4 + i * 2), -((f + i) % 4), 1.7, c);
        return;
    }
    const k = f - 6;
    const reach = [15, 30, 45, 58, 65][k];
    if (ground) {
        const crack = [];
        for (let i = 0; i < 9; i++) {
            const t = i / 8;
            crack.push([reach * t, Math.sin(i * 2 + .2) * (2 + t)]);
        }
        p.path(k > 2 ? crack.slice(k - 2) : crack, c[0], k === 1 ? 3 : 2);
        p.path(crack.slice(4), c[2]);
        p.path([[reach * .65, -1], [reach * .65 + 2, -4], [reach * .78, -5]], c[1]);
    }
    for (let j = 0; j < 5; j++) {
        const x = reach - j * 6 + (j % 2 ? -2 : 1);
        const y = ground ? -3 - Math.abs(Math.sin((k + 1) * .59 + j)) * (8 - j)
            : -5 - Math.sin((k + j * .2) * .67) * (10 + j);
        const s = (ground ? 3.3 : 6.4) - (ground ? .36 : .82) * j - (k === 4 ? .4 : 0);
        chippedStone(p, x, y, s, c);
    }
}

function slashes(p, f, move) {
    const c = colors.claw;
    if (f < 5) return;
    const k = f - 5;
    const n = move === 'scratch' ? 2 : /cut|slash|swipe|scissor|claw/.test(move) ? 3 : 2;
    const progress = [0, .48, .86, 1, 1, 1][k];
    for (let i = 0; i < n; i++) {
        const points = [];
        for (let j = 0; j <= 12; j++) {
            const t = j / 12;
            const x = 2 + i * 4 + 24 * t - t * t * 8;
            const y = -15 + i * 3 + 27 * t * t + (move === 'fury-swipes' && k > 2 ? (1 - 2 * t) * 14 : 0);
            if (t <= progress && t >= (k < 3 ? 0 : (k - 2) * .24)) points.push([x, y]);
        }
        if (points.length > 1) {
            p.path(points, c[0], k === 1 || k === 2 ? 3 : 2);
            p.path(points, c[3]);
        }
    }
}

function impact(p, f, move, c = colors.hit) {
    if (f < 5) return;
    const k = f - 5;
    const cx = 3 + Math.min(k, 3) * 1.6, cy = -2;
    const force = /mega|dynamic|headbutt/.test(move) ? 1.25 : /peck|jab|mach/.test(move) ? .8 : 1;
    const radius = [2, 10, 13, 12, 11, 9][k] * force;
    const inner = [0, .27, .4, .66, .81, .9][k];
    for (let j = 0; j < 8; j++) {
        const a = j * tau / 8 + .22;
        const r = radius * (.69 + .25 * (j % 2) + .15 * Math.sin(j * 3.1));
        const ux = Math.cos(a), uy = Math.sin(a);
        const x = cx + ux * r, y = cy + uy * r;
        const h = (k === 1 || k === 2 ? 2.8 : 1.3);
        const rootX = cx + ux * r * inner, rootY = cy + uy * r * inner;
        p.poly([[rootX - uy * h, rootY + ux * h], [x, y], [rootX + uy * h, rootY - ux * h]], c[j % 2 ? 1 : 0]);
        p.line(rootX, rootY, x, y, c[j % 2 ? 2 : 3]);
    }
    if (k === 1) p.oval(cx, cy, 3, 3, c[3]);
    if (/kick|punch|chop|hammer|jab/.test(move) && k < 4) {
        p.path([[-12, 6], [-5, 4], [cx - 1, 1]], c[1]);
        p.line(-10, 0, cx - 1, -1, c[2]);
    }
}

function stars(p, f, move) {
    const c = colors.sun;
    if (f < 6) { chargeGlints(p, f, c); return; }
    const k = f - 6, reach = [13, 27, 43, 57, 68][k];
    for (let i = 0; i < 3; i++) {
        const x = reach - i * 8, y = Math.sin(k * .72 + i * 2.3) * (3 + i * 2);
        const r = 5.7 - i * .8;
        if (move === 'pay-day') {
            const coin = p.upright(x, y, i * 2 - 2);
            spheres(coin, x, y, r, c);
            coin.line(x - 1, y - r * .4, x - 1, y + r * .48, c[3]);
        } else {
            const points = [];
            for (let j = 0; j < 10; j++) {
                const a = -Math.PI / 2 + j * Math.PI / 5 + k * .27;
                const v = r * (j % 2 ? .47 : 1);
                points.push([x + Math.cos(a) * v, y + Math.sin(a) * v]);
            }
            p.poly(points, c[0]);
            p.poly(points.map(([px, py]) => [x + (px - x) * .79, y + (py - y) * .79]), c[2]);
            p.dot(x, y - 1, c[3]);
        }
    }
}

function thread(p, f) {
    const c = colors.silk;
    if (f < 6) {
        p.arc(0, 0, f - 1, f - 1, f * .4, f * .4 + 4, c[2]);
        return;
    }
    const k = f - 6, reach = [24, 46, 60, 65, 69][k];
    const start = [0, 0, 6, 23, 40][k];
    for (let j = 0; j < 3; j++) {
        const points = [];
        for (let i = 0; i <= 16; i++) {
            const t = i / 16;
            points.push([start + (reach - start) * t, Math.sin(t * 11 + j * 2 + k) * (1 + t * 5)]);
        }
        p.path(points, c[0], 2);
        p.path(points, c[2 + j % 2]);
    }
}

function gleam(p, f, move) {
    const c = /harden|armor/.test(move) ? colors.silk : move === 'metronome' ? colors.sun : colors.mind;
    const spread = f < 6 ? 11 - f : [8, 12, 15, 17, 18][f - 6];
    for (let j = 0; j < 5; j++) {
        const a = j * tau / 5 + f * .28;
        const x = Math.cos(a) * spread;
        const y = Math.sin(a) * spread * .76 - 3;
        if (f < 6 || f > 8 || j % 2 === 0) glint(p, x, y, (f + j) % 3 + 1, c);
        else jewel(p, x, y, 3, 5, c, .5);
    }
}

function needles(p, f, move) {
    const c = move === 'poison-sting' ? colors.poison : colors.sun;
    if (f < 6) {
        if (f >= 4) glint(p, 2, -2, f - 3, c);
        return;
    }
    const k = f - 6;
    const amount = move === 'pin-missile' ? 4 : move === 'twineedle' ? 2 : 1;
    const reach = move === 'pin-missile' ? [14, 32, 48, 60, 69][k] : [7, 12, 14, 12, 9][k];
    for (let i = 0; i < amount; i++) {
        const x = reach - i * (amount === 4 ? 5 : 2);
        const y = (i - (amount - 1) / 2) * (3 + k * .55);
        jewel(p, x, y, k < 3 ? 8 : 5, 2.3, c, -3);
        if (k < 3 && amount !== 1) p.line(x - 13, y, x - 9, y, c[1]);
    }
}

function jaws(p, f, move) {
    const c = move === 'fire-fang' ? colors.fire : move === 'poison-fang' ? colors.poison : colors.hit;
    if (f < 4) return;
    const gap = [5, 9, 3, 1, 4, 6, 8][f - 4];
    const width = [3, 5, 8, 10, 9, 7, 4][f - 4] * (/crunch|hyper/.test(move) ? 1.25 : 1);
    for (const side of [-1, 1]) {
        const y = side * gap;
        for (let i = 0; i < 3; i++) {
            const x = i * width * .66;
            const r = i === 1 ? 3.9 : 2.4;
            p.poly([[x - r, y + side * 3], [x + r, y + side * 2], [x + 1, y - side * r]], c[0]);
            p.poly([[x - r + 1, y + side * 2], [x + r - 1, y + side], [x + 1, y - side * (r - 1)]], c[2]);
        }
    }
    if (f === 6 || f === 7) glint(p, width, 0, 3, c);
}

function elementalHit(p, f, move) {
    const c = /fire|flame|flare/.test(move) ? colors.fire : /thunder|spark/.test(move) ? colors.bolt
        : /wing/.test(move) ? colors.wind : /shadow/.test(move) ? colors.ghost : /dragon/.test(move) ? colors.dragon : colors.water;
    const rush = /charge|blitz|rush|jet|spark|waterfall/.test(move);
    const k = Math.max(0, f - 6);
    const radius = f < 6 ? 2 + f : [10, 15, 17, 14, 10][k];
    for (let j = 0; j < (rush ? 6 : 7); j++) {
        const a = rush ? -1.2 + j * .48 : j * tau / 7 + f * .24;
        const x = Math.cos(a) * radius;
        const y = Math.sin(a) * radius * .78;
        const points = rush
            ? [[x - 10 - k, y * 1.08], [x - 2, y], [x, y * .8]]
            : [[x * .48, y * .48], [x * .8 - 2, y * .6], [x - 1, y]];
        p.path(points, c[0], f < 6 || f > 8 ? 2 : 3);
        p.path(points, c[j % 2 ? 2 : 3]);
    }
    if (!rush && f === 6) glint(p, 1, 0, 5, c);
}

function splash(p, f) {
    const c = colors.water;
    if (f < 6) {
        if (f > 3) p.arc(0, 0, f - 2, 1, .1, Math.PI - .1, c[1]);
        return;
    }
    const k = f - 6;
    for (let j = 0; j < 7; j++) {
        const side = j % 2 ? -1 : 1;
        const x = side * (j % 4 + 1) * (1.4 + k * .9);
        const y = (k - 1.65) ** 2 * 1.2 - 9 - j * .9;
        p.line(x, y + 1, x + side, y - 1, c[1 + j % 2], 2);
        p.dot(x + side, y - 1, c[3]);
    }
    p.arc(0, 0, 5 + k * 2.8, 1.5 + k * .32, -.2, 3.2, c[1]);
    p.arc(0, 0, 5 + k * 2.8, 1.5 + k * .32, .7, 2.7, c[3]);
}

function windupOrb(p, f, c) {
    spheres(p, 1, -1, (f - 1) * 1.13, c);
    if (f > 3) p.arc(0, -1, f + 2, f + 1, f, f + 2.6, c[2]);
}

function missiles(p, f, move) {
    const c = move === 'power-gem' ? colors.poison : move === 'aura-sphere' ? colors.water : move === 'zap-cannon' ? colors.bolt
        : move === 'seed-bomb' ? colors.leaf : /psy|moon|gem/.test(move) ? colors.mind : colors.sun;
    if (f < 6) { windupOrb(p, f, c); return; }
    const k = f - 6;
    const distance = [14, 30, 47, 60, 69][k];
    const height = -2 - (move.includes('bomb') || move === 'barrage' ? 11 * Math.sin(k * Math.PI / 4) : 0);
    if (move === 'egg-bomb' || move === 'barrage' || move === 'seed-bomb') {
        for (let i = 0; i < (move === 'barrage' ? 3 : 1); i++) {
            const x = distance - i * 8, y = height + i * 3;
            const egg = move !== 'seed-bomb';
            const shell = p.upright(x, y, i * 2);
            shell.oval(x, y, egg ? 4 : 5, egg ? 6 : 5, c[0]);
            shell.oval(x, y, egg ? 3 : 4, egg ? 5 : 4, egg ? c[3] : c[1]);
            shell.line(x - 1, y + 1, x, y + 2, c[2], 2);
            shell.dot(x + 1, y - 2, egg ? c[2] : c[3]);
        }
    } else if (move === 'power-gem' || move === 'psystrike') {
        for (let i = 0; i < 3; i++) jewel(p, distance - i * 8, -3 + Math.sin(k + i * 2) * 5, 5, 6.5 - i, c, 1.5);
    } else {
        const r = [5, 7, 8, 7, 4][k];
        spheres(p, distance, -2, r, c);
        if (move === 'moonblast') p.arc(distance, -2, r - 2, r - 1, 2, 4.7, c[3], 2);
        else if (move === 'zap-cannon') zig(p, [[distance - r - 2, 2], [distance - 2, -6], [distance - 1, -2], [distance + r + 1, -7]], c, 1);
        else p.arc(distance, -2, r + 3, r * .68, .3 + k, 4.9 + k, c[2]);
    }
}

function bone(p, f) {
    // Continue the club's native charcoal outline and cool ash-white highlight in flight.
    const outline = 0x524a39, shadow = 0xc5c5cd, highlight = 0xf7f7f7;
    if (f < 6) return;
    const k = f - 6;
    const x = [10, 30, 48, 28, 6][k], y = -3 - 8 * Math.sin(k / 4 * Math.PI);
    p = p.upright(x, y);
    const sin = Math.sin(k * 1.8 - .65), cos = Math.cos(k * 1.8 - .65);
    const ends = [-1, 1].map(side => [x + cos * side * 8, y + sin * side * 8]);
    p.line(...ends[0], ...ends[1], outline, 4);
    p.line(...ends[0], ...ends[1], highlight, 2);
    p.line(ends[0][0], ends[0][1] + 1, ends[1][0], ends[1][1] + 1, shadow, 1);
    for (const [xx, yy] of ends) {
        for (const side of [-1, 1]) {
            p.oval(xx + sin * side * 1.6, yy - cos * side * 1.6, 2.6, 2.4, outline);
            p.oval(xx + sin * side * 1.6, yy - cos * side * 1.6, 1.7, 1.5, highlight);
        }
    }
}

function hearts(p, f) {
    const c = colors.song;
    if (f < 6) { chargeGlints(p, f, c); return; }
    const k = f - 6;
    for (let j = 0; j < 3; j++) {
        const x = 10 + k * 12 - j * 7, y = -1 - k * 2 + Math.sin(k * .9 + j * 1.9) * 4;
        const heart = p.upright(x, y, (j - 1) * 3);
        const points = [[-5, -1], [-4, -4], [-2, -5], [0, -3], [2, -5], [4, -4], [5, -1], [0, 5]];
        heart.poly(points.map(([u, v]) => [x + u, y + v]), c[0]);
        heart.poly(points.map(([u, v]) => [x + .78 * u, y + .78 * v]), c[2]);
        heart.dot(x + 2, y - 3, c[3]);
    }
}

function tricolor(p, f) {
    const palettes = [colors.fire, colors.bolt, colors.ice];
    const k = Math.max(0, f - 6);
    const x = f < 6 ? 1 : [12, 28, 44, 57, 68][k];
    const spread = f < 6 ? 8 - f : 5 + k * .85;
    const targets = palettes.map((c, i) => [x + Math.cos(f * .55 + i * tau / 3) * spread, -2 + Math.sin(f * .55 + i * tau / 3) * spread]);
    if (f >= 6) p.path([...targets, targets[0]], colors.silk[1]);
    for (const [i, [xx, yy]] of targets.entries()) spheres(p, xx, yy, f < 6 ? 1.7 : 3, palettes[i]);
}

function explosion(p, f) {
    const c = colors.fire;
    if (f < 6) {
        chargeGlints(p, f, c);
        return;
    }
    const k = f - 6;
    const r = [6, 13, 17, 19, 20][k];
    for (let j = 0; j < 9; j++) {
        const a = j * tau / 9;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        if (k < 3) p.poly([[x * .38, y * .38], [x - Math.sin(a) * 3, y + Math.cos(a) * 3], [x * 1.28, y * 1.28], [x + Math.sin(a) * 3, y - Math.cos(a) * 3]], c[2]);
        spheres(p, x, y, Math.max(2, 7 - Math.abs(k - 1) * 1.45 - j % 2), k < 3 ? c : colors.earth);
    }
    if (k < 3) { p.oval(0, 0, 4 + k, 4 + k, c[2]); glint(p, 0, 0, 5 - k, c); }
}

function crossing(p, f, move) {
    if (f < 5) return;
    const h = [3, 8, 13, 14, 12, 7][f - 5], c = move === 'x-scissor' ? colors.leaf : colors.claw;
    for (const side of [-1, 1]) {
        const streak = [[5 - h * .4, side * -h], [8, side * -2], [11, side * 3], [8 + h, side * h]];
        p.path(streak, c[0], f < 9 ? 3 : 2);
        p.path(streak, c[3]);
    }
}

function wisp(p, f) {
    const c = colors.ghost;
    if (f < 6) { windupOrb(p, f, c); return; }
    const k = f - 6;
    for (let i = 0; i < 3; i++) {
        const x = 13 + k * 12 - i * 6, y = -3 + Math.sin(k * 1.1 + i * 2) * 7;
        const flame = p.upright(x, y, (i - 1) * 3);
        flame.poly([[x - 4, y], [x - 3, y - 5], [x - 1, y - 3], [x + 2, y - 9], [x + 2, y - 4], [x + 4, y - 1], [x + 3, y + 2], [x, y + 4]], c[0]);
        flame.oval(x, y, 2.4, 2.6, c[2]);
        flame.dot(x, y - 1, c[3]);
    }
}

function absorb(p, f) {
    const c = colors.leaf;
    if (f < 6) { chargeGlints(p, f, c); return; }
    const k = f - 6;
    for (let j = 0; j < 5; j++) {
        const x = (4 - k) * (9 + j * 1.2) + j;
        const y = Math.sin(k * .78 + j * 1.7) * (.22 * x + 1);
        spheres(p, x, y, j % 2 ? 2.3 : 3.4, c);
    }
}

function gustTrail(p, f, move) {
    if (f < 5) return;
    const c = colors.wind, k = f - 5;
    const len = [4, 11, 16, 15, 11, 7][k] * (move === 'extreme-speed' ? 1.23 : .88);
    for (let j = 0; j < 4; j++) {
        const y = -8 + j * 5;
        p.line(1, y, 1 - len - j % 2 * 3, y + 1, c[0], 2);
        p.line(1, y, 1 - len - j % 2 * 3, y + 1, c[3]);
    }
}

function cinders(p, f) {
    const c = colors.fire;
    if (f < 6) { flame(p, f, 'ember'); return; }
    const k = f - 6, front = [13, 25, 39, 51, 60][k];
    for (let i = 0; i < 4; i++) {
        const x = front - i * 5, y = Math.sin(i * 2.1 + k * .65) * (2.3 + i);
        p.poly([[x - 5, y - 3], [x - 2, y - 2], [x - 3, y - 5], [x + 3, y - 1], [x + 3, y + 1], [x, y + 3], [x - 4, y + 1]], c[1]);
        p.line(x - 2, y - 1, x + 1, y + 1, c[2], 2);
        p.dot(x + 1, y, c[3]);
    }
}

function cyclone(p, f, move) {
    if (f < 6) { air(p, f); return; }
    const c = colors.wind, k = f - 6;
    const reach = [15, 31, 45, 56, 64][k];
    const r = move === 'hurricane' ? 12 : 9;
    p = p.upright(reach, 0);
    for (let layer = 0; layer < 4; layer++) {
        const x = reach - layer * 1.5, y = 6 - layer * 5;
        const rx = (r * (.3 + .27 * layer)) * (k === 4 ? .75 : 1);
        const a = k * .96 + layer * .6;
        p.arc(x, y, rx, 2.5 + layer * .38, a, a + 5.1, c[0], 2);
        p.arc(x, y, rx, 2.5 + layer * .38, a + .2, a + 3.95, c[2]);
        p.arc(x, y, rx - .5, 2.5 + layer * .38, a + .4, a + 2.35, c[3]);
    }
}

function drill(p, f, move) {
    const c = move === 'horn-drill' ? colors.earth : colors.wind;
    if (f < 6) { if (f > 3) glint(p, 1, -1, f - 3, c); return; }
    const k = f - 6, end = [14, 23, 25, 18, 11][k];
    const points = [];
    for (let i = 0; i <= 26; i++) {
        const t = i / 26;
        points.push([end * t, Math.sin(t * tau * 2.6 - k) * (1.2 + 6.3 * (1 - t))]);
    }
    p.path(points, c[0], 2); p.path(points, c[2]);
    if (k < 3) glint(p, end + 1, 0, 3, c);
}

function groundImpact(p, f, move) {
    const c = colors.earth;
    if (f < 6) {
        if (move === 'dig' && f >= 3) {
            for (let i = 0; i < f; i++) chippedStone(p, i * 3 - 4, -1 - (i + f) % 3, 2 + i % 2, c);
        }
        return;
    }
    const k = f - 6;
    const spread = [4, 9, 14, 17, 19][k];
    for (let i = 0; i < 8; i++) {
        const side = i % 2 ? -1 : 1;
        const t = .42 + .22 * Math.floor(i / 2);
        const x = side * t * spread;
        const y = -2 - (1 + Math.sin((k + .62) / 4 * Math.PI)) * (2 + i % 3);
        const r = Math.max(1.6, 4.3 - k * .54 + i % 3 * .3);
        if (move === 'dig') chippedStone(p, x, y - (i % 2 ? k : 0), r, c);
        else spheres(p, x, y, r + (move === 'body-slam' ? 1 : 0), c);
    }
    p.arc(0, 0, spread + 1, 2 + .5 * k, 0, Math.PI, c[1]);
    p.arc(0, 0, spread + 1, 2 + .5 * k, .43, 2.15, c[2]);
}

function pebbles(p, f, move) {
    if (move === 'rock-blast' || f < 6) { geology(p, f, false); return; }
    const c = colors.earth, k = f - 6;
    const x = [17, 32, 46, 59, 69][k];
    if (move === 'rock-throw') chippedStone(p, x, -2 - 12 * Math.sin(k * .74), 6.3 - (k === 4 ? 1 : 0), c);
    else {
        for (let i = 0; i < 4; i++) {
            const y = move === 'rock-tomb' ? -14 + (k * 3) + i * 1.5 : -17 + k * 3 - i % 2 * 6;
            chippedStone(p, (move === 'rock-tomb' ? 19 + k * 5 : x) - i * 6, y, 6.7 - i * .65, c);
        }
    }
}

function mindMove(p, f, move) {
    const c = colors.mind;
    if (move === 'psybeam') { ray(p, f, c, true); return; }
    if (move !== 'hypnosis' && move !== 'psyshock' && move !== 'psychic') { rings(p, f, c); return; }
    if (f < 6) { chargeGlints(p, f, c); return; }
    const k = f - 6, x = [12, 27, 43, 56, 67][k];
    if (move === 'psyshock') {
        for (let i = 0; i < 5; i++) {
            const h = (8 - i) * (1 - Math.abs(k - 2) * .14);
            jewel(p, x - i * 4, (i % 2 ? 1 : -1) * h / 2, 2.6, h, c, 1);
        }
    } else {
        const points = [];
        for (let i = 0; i <= 36; i++) {
            const t = i / 36, a = t * tau * (move === 'hypnosis' ? 2 : 1.4) + k * .68;
            points.push([x + Math.cos(a) * (1 + t * 9), -2 + Math.sin(a) * (1 + t * 11)]);
        }
        p.path(points, c[0], 3);
        p.path(points, c[2]);
        if (move === 'psychic') {
            p.arc(x - 9, -2, 3, 8 + k, 1.4 + k, 5.9 + k, c[1], 2);
            glint(p, x + 7, -10, 2, c);
        }
    }
}

function leafBlade(p, f) {
    const c = colors.leaf;
    if (f < 5) return;
    const k = f - 5, r = [4, 11, 15, 14, 11, 7][k];
    p.poly([[0, -r], [6, -r + 3], [12, -r * .22], [r + 5, r], [8, 3], [4, -3]], c[0]);
    p.poly([[2, -r + 2], [6, -r + 4], [r + 3, r - 2], [6, 0]], c[2]);
    p.line(6, -r * .4, r, r * .62, c[3]);
}

function howl(p, f, move) {
    const c = move === 'supersonic' ? colors.mind : colors.wind;
    rings(p, f, c);
    if (move === 'hyper-voice' && f >= 6 && f < 10) {
        const x = [15, 31, 48, 59][f - 6];
        p.arc(x + 4, -2, 5, 13 + f - 6, -1, 1.1, c[1], 2);
    }
}

function closeContact(p, f, move) {
    const c = move === 'lick' ? colors.song : colors.hit;
    if (f < 5) return;
    const k = f - 5, length = [3, 10, 15, 13, 8, 4][k];
    if (move === 'lick') {
        // Moist highlight follows the tongue already painted on the character.
        const stroke = [[0, -2], [length * .45, 0], [length * .85, 2], [length, 1]];
        p.path(stroke, c[1], 3);
        p.path(stroke, c[2]);
        if (k === 2 || k === 3) glint(p, length + 3, 0, 2, c);
    } else if (move === 'wrap' || move === 'clamp' || move === 'vice-grip') {
        // Opposed compression arcs close onto the point of contact.
        const gap = [6, 3, 1, 2, 4, 5][k];
        for (const side of [-1, 1]) {
            const x = side * gap;
            const path = [[x + side * 4, -8], [x, -5], [x - side, 0], [x, 5], [x + side * 3, 7]];
            p.path(path, move === 'wrap' ? colors.ghost[1] : c[0], 2);
            p.path(path, c[3]);
        }
    } else {
        const flurry = move === 'close-combat' || move === 'double-slap' || move === 'fury-attack';
        const copies = flurry && k >= 1 && k < 5 ? (move === 'close-combat' ? 3 : 2) : 1;
        impact(p, f, move, c);
        for (let i = 1; i < copies; i++) {
            const x = 5 + 6 * i, y = (i % 2 ? 1 : -1) * (3 + k);
            glint(p, x, y, Math.max(1, 4 - i), c);
        }
    }
}

// Contact moves stay on the striking limb, even when their type also has a
// traveling projectile. Characteristic projectiles keep their own silhouettes.
const moveRenderers = {
    'fire-fang': jaws, 'poison-fang': jaws, bite: jaws, crunch: jaws, 'hyper-fang': jaws,
    clamp: closeContact, 'vice-grip': closeContact, wrap: closeContact, lick: closeContact,
    'close-combat': closeContact, 'double-slap': closeContact, 'fury-attack': closeContact, metronome: gleam,
    'fire-punch': elementalHit, 'thunder-punch': elementalHit, 'shadow-punch': elementalHit,
    spark: elementalHit, 'flame-charge': elementalHit, 'flare-blitz': elementalHit, 'dragon-rush': elementalHit,
    'aqua-jet': elementalHit, waterfall: elementalHit, crabhammer: elementalHit,
    splash, 'will-o-wisp': wisp, 'explosion': explosion,
    'aura-sphere': missiles, 'zap-cannon': missiles, 'egg-bomb': missiles, barrage: missiles, 'seed-bomb': missiles,
    'power-gem': missiles, 'moonblast': missiles, psystrike: missiles,
    'tri-attack': tricolor, bonemerang: bone, 'lovely-kiss': hearts,
    'x-scissor': crossing, 'cross-chop': crossing, 'quick-attack': gustTrail, 'extreme-speed': gustTrail,
    'water-pulse': (p, f) => rings(p, f, colors.water), 'signal-beam': (p, f) => ray(p, f, colors.dragon, true),
    absorb, ember: cinders, hurricane: cyclone, twister: cyclone, 'drill-peck': drill, 'horn-drill': drill,
    'body-slam': groundImpact, dig: groundImpact, stomp: groundImpact, 'take-down': impact,
    'wing-attack': (p, f) => elementalHit(p, f, 'wingrush'), 'leaf-blade': leafBlade,
    'rock-throw': pebbles, 'rock-tomb': pebbles, 'rock-slide': pebbles,
    psybeam: mindMove, confusion: mindMove, hypnosis: mindMove, psychic: mindMove, psyshock: mindMove,
    'hyper-voice': howl, supersonic: howl,
    'hyper-beam': (p, f) => ray(p, f, colors.hit),
};

const renderers = {
    needle: needles, vine, leaf: leaves, solar: (p, f) => ray(p, f, colors.sun),
    fire: flame, water: liquid, bubble: (p, f, m) => globes(p, f, m, 'bubble'),
    frost: freeze, bolt: electric, psychic: (p, f) => rings(p, f, colors.mind),
    shadow: (p, f, m) => globes(p, f, m, 'shadow'), poison: (p, f, m) => globes(p, f, m, 'poison'),
    spore: seeds, sound: (p, f, m) => rings(p, f, m === 'sing' ? colors.song : colors.wind, m === 'sing'),
    wind: air, stone: (p, f) => geology(p, f, false), earth: (p, f) => geology(p, f, true),
    slash: slashes, impact, star: stars, silk: thread, dragon: (p, f) => ray(p, f, colors.dragon, true), gleam,
};

function effectRenderer(technique) {
    const render = moveRenderers[technique.move] ?? renderers[technique.effect];
    if (!render) throw new Error('Unknown attack effect ' + technique.effect + ' for ' + technique.move);
    return render;
}

export function renderAttackEffect(technique) {
    const render = effectRenderer(technique);
    const pixels = Buffer.alloc(atlasWidth * atlasHeight * 4);
    // A clear entry and exit allow the overlay to be used with a one-shot game event.
    for (let frame = 2; frame <= 10; frame++) render(painter(pixels, frame), frame, technique.move);
    return pixels;
}

// Optional bounds[row][frame] is null for a clear frame or [left, top, right, bottom]
// in cell coordinates with exclusive right and bottom.
export function renderDirectionalEffect(technique, bounds) {
    const render = effectRenderer(technique);
    const layout = directionalEffectAtlas;
    const pixels = Buffer.alloc(layout.frameWidth * layout.frameHeight * layout.columns * layout.rows * 4);
    for (let row = 0; row < layout.rows; row++) {
        if (bounds) bounds[row] = Array(layout.columns).fill(null);
        for (let frame = 2; frame <= 10; frame++) {
            const rect = bounds && [layout.frameWidth, layout.frameHeight, 0, 0];
            const brush = painter(pixels, row * layout.columns + frame, layout, layout.origins[row], rect);
            render(projectEffect(brush, technique, row, frame), frame, technique.move);
            if (rect && rect[2]) bounds[row][frame] = rect;
        }
    }
    return pixels;
}
