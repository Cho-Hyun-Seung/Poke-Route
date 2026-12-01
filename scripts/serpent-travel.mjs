// The root is the leading end of the neck. Distances are measured on the ground
// plane, before the camera foreshortens its depth. No browser API is needed to bake a pose.
import { serpentHeads } from './serpent-heads.mjs';

const depth = 0.55;
const tau = 2 * Math.PI;
const configs = {
    23: { length: 61, radius: 4.4, amplitude: 9.5, wavelength: 43, durationMs: 760, lift: 3, headScale: 1.05 },
    24: { length: 64, radius: 5.4, amplitude: 10, wavelength: 48, durationMs: 850, lift: 5, headScale: 1.17 },
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const mix = (a, b, t) => a + (b - a) * t;
function packed(r, g, b) {
    return (r | (g << 8) | (b << 16) | (255 << 24)) >>> 0;
}
const normalSkin = {
    ink: packed(42, 28, 56),
    body: [
        packed(76, 45, 110),
        packed(115, 75, 151),
        packed(145, 102, 187),
        packed(177, 137, 211),
        packed(198, 161, 223),
    ],
    rattle: [packed(124, 77, 30), packed(190, 128, 42), packed(245, 186, 63), packed(255, 222, 104)],
};
const tongue = packed(184, 69, 98);

// Head colors come from the paired SpriteCollab Walk sheets at 45a8856.
// The five tube shades fill in the same olive or ochre ramp for the curved body.
const shinySwatches = {
    23: {
        '000000': '000000', 'ffffff': 'ffffff', 'b84562': 'b84562',
        '572f9f': '376840', '8f67bf': '7ea26a', 'b797df': 'b9cc8e',
        'a76f00': '9b7322', 'dfb700': 'deb941', 'fff700': 'ffec6f',
        '2a1c38': '253124', '4c2d6e': '305537', '734b97': '598650',
        '9166bb': '80a46c', 'b189d3': 'a9bf83', 'c6a1df': 'c7d79c',
        '7c4d1e': '755021', 'be802a': 'af8135', 'f5ba3f': 'efbe59', 'ffde68': 'ffdc77',
    },
    24: {
        '000000': '000000', 'ffffff': 'ffffff', 'b84562': 'b84562', 'fff7da': 'fff7da',
        '572f9f': '635431', '8f67bf': 'a58c52', 'b797df': 'd8b86c',
        '9f0000': '002787', 'd73f00': '2757b7', 'dfb700': 'e7c727',
        '2a1c38': '372e22', '4c2d6e': '52462b', '734b97': '85713f',
        '9166bb': 'a68e53', 'b189d3': 'c9aa61', 'c6a1df': 'e6c87d',
    },
};

export function serpentShinyPalette(id) {
    return shinySwatches[id];
}

function packHex(hex) {
    const value = parseInt(hex, 16);
    return packed(value >> 16, (value >> 8) & 255, value & 255);
}

const shinySkins = {};
for (const [id, swatches] of Object.entries(shinySwatches)) {
    const map = new Map(Object.entries(swatches).map(([from, to]) => [packHex(from), packHex(to)]));
    const tint = color => map.get(color) ?? color;
    shinySkins[id] = {
        ink: tint(normalSkin.ink), body: normalSkin.body.map(tint), rattle: normalSkin.rattle.map(tint),
        faces: serpentHeads[id].map(head => head.pixels.map(tint)),
    };
}

function groundHeading(row) {
    const angle = (row * Math.PI) / 4;
    return Math.atan2(Math.cos(angle) / depth, Math.sin(angle));
}
function headRow(angle) {
    return (Math.round((Math.atan2(Math.cos(angle), Math.sin(angle) * depth) * 4) / Math.PI) + 8) % 8;
}
export function serpentTiming(id) {
    return { durationMs: configs[id].durationMs, distancePx: configs[id].wavelength, renderer: 'serpent' };
}
export function createSerpentTrail(id, shiny = false) {
    if (!configs[id]) throw Error('Unknown serpent species ' + id);
    return { id, shiny, path: [], travel: 0 };
}
function pointOnTrail(trail, behind) {
    const path = trail.path;
    let i = path.length - 1;
    const target = trail.travel - behind;
    while (i > 1 && path[i - 1].s > target) i--;
    const a = path[i - 1],
        b = path[i];
    const f = Math.max(0, Math.min(1, (target - a.s) / (b.s - a.s)));
    return { x: mix(a.x, b.x, f), y: mix(a.y, b.y, f), angle: Math.atan2(b.y - a.y, b.x - a.x) };
}
function seed(trail, x, y, row) {
    trail.angle = groundHeading(row);
    trail.travel = 0;
    trail.lastX = x;
    trail.lastY = y;
    const dx = Math.cos(trail.angle),
        dy = Math.sin(trail.angle);
    for (let s = -90; s <= 0; s += 2) trail.path.push({ x: x + dx * s, y: y + dy * s, s });
}

// Integrate steering in short ground-space steps. A reversal makes a U-turn
// at the head, then each successive section takes the same bend.
function steer(trail, world, row, advance) {
    const x = world.x,
        y = world.y / depth;
    if (!trail.path.length) {
        seed(trail, x, y, row);
        return;
    }
    const dx = x - trail.lastX,
        dy = y - trail.lastY;
    const distance = Math.hypot(dx, dy);
    if (distance > 85) {
        trail.path.length = 0;
        seed(trail, x, y, row);
        return;
    }
    if (!distance || !advance) return;
    const steps = Math.ceil(distance / 1.2),
        step = distance / steps;
    const desired = groundHeading(row);
    for (let i = 1; i <= steps; i++) {
        const prev = trail.path.at(-1);
        const tx = trail.lastX + (dx * i) / steps,
            ty = trail.lastY + (dy * i) / steps;
        const ax = Math.cos(desired) + (tx - prev.x) / 10,
            ay = Math.sin(desired) + (ty - prev.y) / 10;
        const target = Math.atan2(ay, ax);
        let turn = Math.atan2(Math.sin(target - trail.angle), Math.cos(target - trail.angle));
        // Pick one consistent shoulder for an exact about-face.
        if (Math.abs(turn) > Math.PI - 0.02) turn = Math.PI;
        trail.angle += Math.max(-step / 6.5, Math.min(step / 6.5, turn));
        const catchUp = Math.max(
            0.85,
            Math.min(
                1.4,
                1 + ((tx - prev.x) * Math.cos(trail.angle) + (ty - prev.y) * Math.sin(trail.angle) - step) * 0.07,
            ),
        );
        const ds = step * catchUp;
        trail.travel += ds;
        trail.path.push({
            x: prev.x + Math.cos(trail.angle) * ds,
            y: prev.y + Math.sin(trail.angle) * ds,
            s: trail.travel,
        });
    }
    while (trail.path.length > 3 && trail.path[1].s < trail.travel - 85) trail.path.shift();
    trail.lastX = x;
    trail.lastY = y;
}
function station(id, behind, travel, base, angle) {
    const c = configs[id],
        u = behind / c.length,
        wave = (tau * (travel - behind)) / c.wavelength;
    const taper = Math.sin(Math.PI * u);
    const amp = c.amplitude * (0.16 + 0.78 * Math.sin(Math.PI * Math.min(1, u * 1.5)) + 0.37 * u);
    const lateral = amp * Math.sin(wave);
    const neckLift = c.lift * (1 - u) ** 7;
    let radius = c.radius * (0.82 + 0.3 * taper) * (1 - 0.89 * u ** 2.55);
    if (id === 23 && u > 0.84) {
        // A blunt, segmented yellow rattle stands proud of the narrow tail stalk.
        const t = (u - 0.84) / 0.16;
        radius = Math.max(radius, (2.55 - 0.98 * t) * (0.78 + 0.22 * Math.cos(t * Math.PI * 5.5)));
    }
    const hoodReach = id === 24 ? 8 * Math.max(0, Math.sin(angle)) * (1 - u) ** 2 : 0;
    return {
        x: base.x - Math.sin(angle) * lateral,
        y: (base.y + Math.cos(angle) * lateral) * depth - neckLift - radius * 0.69 + hoodReach,
        radius,
        u,
        angle,
    };
}
export function serpentIdleDuration(id) {
    return id === 23 ? 2100 : 2550;
}

function travelTongue(id, travel) {
    const phase = ((travel / configs[id].wavelength) % 1 + 1) % 1;
    return phase > 0.62 ? 3 + 5 * Math.sin((phase - 0.62) / 0.38 * Math.PI) : 0;
}

function movingPosture(id, travel) {
    return { lift: 0, swell: 0, look: 0, follow: 0, tongue: travelTongue(id, travel) };
}

// The idle does not advance the traveling wave. Breathing lifts the throat and
// gently widens the forebody while the lower body and rattle retain their track.
function restingPosture(id, phase) {
    const t = ((phase % 1) + 1) % 1;
    const inhale = 0.5 - 0.5 * Math.cos(tau * t);
    const flick = t > 0.58 && t < 0.80 ? Math.sin(Math.PI * (t - 0.58) / 0.22) : 0;
    return {
        lift: inhale * (id === 23 ? 1.75 : 2.25),
        swell: inhale * (id === 23 ? 0.40 : 0.55),
        look: 0.85 * Math.sin(tau * t),
        follow: 0,
        tongue: 7.8 * flick,
    };
}

function blendPosture(from, to, fraction) {
    if (fraction >= 1) return to;
    if (fraction <= 0) return from;
    const t = fraction * fraction * (3 - 2 * fraction);
    return {
        lift: mix(from.lift, to.lift, t),
        swell: mix(from.swell, to.swell, t),
        look: mix(from.look, to.look, t),
        follow: mix(from.follow, to.follow, t),
        tongue: mix(from.tongue, to.tongue, t),
    };
}

function drawPose(id, pose, posture, facing, width, height, shiny) {
    const pixels = new Uint32Array(width * height);
    const surface = new Float32Array(pixels.length);
    surface.fill(-Infinity);
    const c = configs[id];
    const { ink, body, rattle, faces } = shiny ? shinySkins[id] : normalSkin;
    for (let i = pose.length - 1; i > 0; i--) {
        const a = pose[i],
            b = pose[i - 1];
        const vx = b.x - a.x,
            vy = (b.y - a.y) / 0.9,
            len2 = vx * vx + vy * vy || 1;
        const extent = Math.ceil(Math.max(a.radius, b.radius)) + 1;
        const x0 = Math.max(1, Math.floor(Math.min(a.x, b.x)) - extent),
            x1 = Math.min(width - 2, Math.ceil(Math.max(a.x, b.x)) + extent);
        const y0 = Math.max(1, Math.floor(Math.min(a.y, b.y)) - extent),
            y1 = Math.min(height - 2, Math.ceil(Math.max(a.y, b.y)) + extent);
        for (let y = y0; y <= y1; y++)
            for (let x = x0; x <= x1; x++) {
                const t = clamp(((x + 0.5 - a.x) * vx + ((y + 0.5 - a.y) / 0.9) * vy) / len2, 0, 1);
                const r = mix(a.radius, b.radius, t),
                    nx = (x + 0.5 - mix(a.x, b.x, t)) / r,
                    ny = (y + 0.5 - mix(a.y, b.y, t)) / 0.9 / r;
                const nz2 = 1 - nx * nx - ny * ny;
                if (nz2 < 0) continue;
                const nz = Math.sqrt(nz2),
                    z = nz * r + 0.09 * mix(a.y, b.y, t);
                const p = y * width + x;
                if (z < surface[p]) continue;
                surface[p] = z;
                const light = -0.34 * nx - 0.61 * ny + 0.69 * nz;
                const u = mix(a.u, b.u, t);
                if (id === 23 && u > 0.85) {
                    const ridges = Math.cos(((u - 0.85) / 0.15) * Math.PI * 5.2);
                    pixels[p] = rattle[light < 0.0 || ridges < -0.65 ? 0 : light < 0.4 ? 1 : light < 0.82 ? 2 : 3];
                } else if (id === 23 && ny > 0.7 && u < 0.88) {
                    pixels[p] = rattle[nz < 0.28 ? 0 : 1];
                } else {
                    pixels[p] = body[light < -0.08 ? 0 : light < 0.28 ? 1 : light < 0.67 ? 2 : light < 0.98 ? 3 : 4];
                }
            }
    }
    // Outline the outside of the entire tube once; overlapping stations have no seams.
    for (let y = 1; y < height - 1; y++)
        for (let x = 1; x < width - 1; x++) {
            const p = y * width + x;
            if (
                surface[p] === -Infinity &&
                (surface[p - 1] > -Infinity ||
                    surface[p + 1] > -Infinity ||
                    surface[p - width] > -Infinity ||
                    surface[p + width] > -Infinity)
            )
                pixels[p] = ink;
        }
    const head = serpentHeads[id][facing],
        headPixels = faces?.[facing] ?? head.pixels,
        scale = c.headScale,
        front = pose[0];
    const x0 = Math.round(front.x - head.origin[0] * scale),
        y0 = Math.round(front.y - head.origin[1] * scale);
    // Both motion states use the same head, palette and tongue attachment.
    if (id === 23 && posture.tongue > 0 && ![3, 4, 5].includes(facing)) {
        const sx = x0 + head.snout[0] * scale,
            sy = y0 + head.snout[1] * scale;
        const dx = Math.sin((facing * Math.PI) / 4),
            dy = Math.cos((facing * Math.PI) / 4) * 0.72;
        const reach = posture.tongue;
        for (let j = 0; j < reach; j += 0.4) {
            const fork = j > reach - 2 && reach > 6 ? [1, -1] : [0];
            for (const side of fork) {
                const x = Math.round(sx + dx * j - dy * side),
                    y = Math.round(sy + dy * j + dx * side);
                if (x > 0 && x < width && y > 0 && y < height) pixels[y * width + x] = tongue;
            }
        }
    }
    for (let y = 0; y < Math.round(head.height * scale); y++)
        for (let x = 0; x < Math.round(head.width * scale); x++) {
            const color = headPixels[Math.floor(y / scale) * head.width + Math.floor(x / scale)];
            const px = x0 + x,
                py = y0 + y;
            if (color && px >= 0 && px < width && py >= 0 && py < height)
                pixels[py * width + px] = color === 0xff000000 ? ink : color;
        }
    if (posture.gape && ![3, 4, 5].includes(facing)) {
        // The lower jaw hinges below the visible snout, inside the hood outline
        // in the front view and out along the muzzle in the two side views.
        const sign = facing === 1 || facing === 2 ? 1 : -1;
        const x = Math.round(x0 + head.snout[0] * scale);
        const y = Math.round(y0 + head.snout[1] * scale);
        const put = (u, v, color) => {
            if (u >= 0 && v >= 0 && u < width && v < height) pixels[v * width + u] = color;
        };
        for (let i = 0; i < 7; i++) {
            const u = facing === 0 ? x - 3 + i : x - sign * (6 - i);
            const spread = facing === 0 ? Math.sin((i + .5) * Math.PI / 7) : (i + 1) / 7;
            const gap = Math.round(posture.gape * spread);
            for (let j = 1; j <= gap; j++) put(u, y + j, j === 1 ? ink : tongue);
            if (gap) put(u, y + gap + 1, body[1]);
            if (gap >= 2 && (i === 5 || i === 1)) put(u, y + 1, packed(255, 247, 218));
        }
    }
    return new Uint8ClampedArray(pixels.buffer);
}
const windup = [0, .22, .63, 1, .82, .2, 0, 0, 0, .13, .08, 0];
const strike = [0, 0, 0, 0, .08, .61, 1, .94, .66, .32, .1, 0];
const aiming = [0, .15, .38, .62, .84, 1, 1, .94, .73, .49, .24, 0];

function attackPose(id, pose, aim, frame) {
    const load = windup[frame], hit = strike[frame];
    const dx = Math.cos(aim), dy = Math.sin(aim);
    const head = { x: pose[0].x, y: pose[0].y };
    for (const p of pose) {
        const u = p.u, neck = (1 - u) ** 2;
        // The neck folds back and rises while the rest of the body braces.
        const brace = Math.sin(u * Math.PI * 2) * (1 - u) * load * 6;
        p.x += -dx * 8 * load * neck - dy * brace;
        p.y += (-dy * 8 * load * neck + dx * brace) * depth - load * neck * 6;
        if (id === 24) {
            const reach = 20 * hit * (1 - u) ** 1.65;
            p.x += dx * reach;
            p.y += dy * reach * depth - hit * neck * 2;
            continue;
        }
        // Wrap the front half in a rising loop. The back half feeds length
        // forward into the coil while retaining the bends of the traveled path.
        if (u < .72 && hit) {
            const t = u / .72, a = t * Math.PI * 2.5;
            const forward = -1 - 3 * t + 10 * Math.sin(a);
            const side = 13 * Math.cos(a);
            const weight = hit * (1 - Math.max(0, (t - .68) / .32) ** 2);
            p.x = mix(p.x, head.x + dx * forward - dy * side, weight);
            p.y = mix(p.y, head.y + (dy * forward + dx * side) * depth - (1 - t) * 9, weight);
        }
    }
}

function frameAt(id, travel, angle, at, width, height, origin, facing, posture = movingPosture(id, travel), attack, shiny) {
    const { length } = configs[id],
        pose = [];
    for (let i = 0; i <= 80; i++) {
        const s = (length * i) / 80,
            base = at(s);
        const u = s / length;
        const p = station(id, s, travel + posture.follow * u * u, base, base.angle);
        const neck = (1 - u) ** 4;
        p.x -= Math.sin(base.angle) * posture.look * neck;
        p.y += Math.cos(base.angle) * depth * posture.look * neck - posture.lift * neck;
        p.radius += posture.swell * Math.max(0, 1 - Math.abs(u - 0.2) / 0.3);
        p.x += origin.x;
        p.y += origin.y;
        pose.push(p);
    }
    let headFacing = facing ?? headRow(angle);
    if (attack) {
        // The moving head can still be negotiating a U-turn when the attack
        // starts. Turn through the intermediate drawings before making contact.
        const turn = (attack.row - headFacing + 12) % 8 - 4;
        const castHeading = headFacing + turn * aiming[attack.frame];
        const contact = { ...pose[0] };
        attackPose(id, pose, groundHeading(castHeading), attack.frame);
        headFacing = (Math.round(castHeading) + 8) % 8;
        if (id === 23) {
            const closing = strike[attack.frame];
            attack.anchor = ['x', 'y'].map(axis => Math.round(mix(
                pose[15][axis], (pose[0][axis] + pose[23][axis]) / 2, closing)));
        } else {
            // Leave the poison at the struck point as the head recoils. Derive
            // it even when playback skips over the contact frame.
            const released = attack.frame >= 7 && attack.frame <= 10;
            if (released) attackPose(id, [contact], groundHeading(attack.row), 6);
            const front = released ? contact : pose[0];
            const head = serpentHeads[id][released ? attack.row : headFacing], k = configs[id].headScale;
            attack.anchor = [
                Math.round(Math.round(front.x - head.origin[0] * k) + head.snout[0] * k),
                Math.round(Math.round(front.y - head.origin[1] * k) + head.snout[1] * k),
            ];
        }
    }
    if (attack) {
        const active = Math.max(windup[attack.frame], strike[attack.frame]);
        posture = { ...posture, tongue: posture.tongue * (1 - active),
            gape: id === 24 ? [0, 0, 1, 2, 3, 4, 2, 1, 0, 0, 0, 0][attack.frame] : 0 };
    }
    return drawPose(id, pose, posture, headFacing, width, height, shiny);
}
function bakeStraight(id, row, travel, atlas, shiny, posture, attack) {
    const angle = groundHeading(row);
    return frameAt(id, travel, angle,
        s => ({ x: -s * Math.cos(angle), y: -s * Math.sin(angle), angle }),
        atlas.frameWidth, atlas.frameHeight, atlas.origin, row, posture, attack, shiny);
}

export function bakeSerpentFrame(id, row, phase, atlas, shiny = false) {
    return bakeStraight(id, row, phase * configs[id].wavelength, atlas, shiny);
}

export function bakeSerpentIdleFrame(id, row, phase, atlas, shiny = false) {
    return bakeStraight(id, row, 0, atlas, shiny, restingPosture(id, phase));
}

export function bakeSerpentAttackFrame(id, row, frame, atlas, shiny = false) {
    const attack = { row, frame };
    const pixels = bakeStraight(id, row, 0, atlas, shiny, restingPosture(id, 0), attack);
    return { pixels, anchor: attack.anchor };
}

// Integrate a position change even if a game transitions to idle between draws.
export function advanceSerpentTrail(trail, world, row, advancePx) {
    if (trail.mode === 'idle' || trail.mode === 'attack') {
        trail.resumeFrom = trail.posture;
        trail.resumeAt = trail.travel;
    }
    steer(trail, world, row, advancePx);
    const target = movingPosture(trail.id, trail.travel);
    const fraction = trail.resumeFrom ? clamp((trail.travel - trail.resumeAt) / 7, 0, 1) : 1;
    trail.posture = fraction < 1 ? blendPosture(trail.resumeFrom, target, fraction) : target;
    if (fraction === 1) trail.resumeFrom = undefined;
    trail.mode = 'move';
}

function renderTrail(trail, world, attack) {
    const w = 180,
        h = 152,
        origin = { x: 90, y: 86 };
    if (!trail.canvas) {
        trail.canvas = document.createElement('canvas');
        trail.canvas.width = w;
        trail.canvas.height = h;
        trail.ctx = trail.canvas.getContext('2d');
    }
    const rgba = frameAt(
        trail.id,
        trail.travel,
        trail.angle,
        (s) => {
            const p = pointOnTrail(trail, s);
            return { x: p.x - world.x, y: p.y - world.y / depth, angle: p.angle };
        },
        w,
        h,
        origin,
        undefined,
        trail.posture,
        attack,
        trail.shiny,
    );
    trail.ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
    return { canvas: trail.canvas, origin, anchor: attack?.anchor };
}

export function renderSerpentAttack(trail, world, row, frame) {
    if (!trail.path.length) seed(trail, world.x, world.y / depth, row);
    trail.posture ??= restingPosture(trail.id, 0);
    trail.mode = 'attack';
    return renderTrail(trail, world, { row, frame });
}

function drawTrail(ctx, trail, world) {
    const { canvas, origin } = renderTrail(trail, world);
    ctx.drawImage(canvas, -origin.x, -origin.y);
}

// Reuse one trail when stopping and starting. The canvas transform locates the
// on-screen ground anchor; world always stays in native game coordinates.
export function drawSerpentTravel(ctx, trail, world, row, advancePx) {
    advanceSerpentTrail(trail, world, row, advancePx);
    drawTrail(ctx, trail, world);
}

export function drawIdleSerpent(ctx, trail, world, row, elapsedIdleMs) {
    if (!trail.path.length) seed(trail, world.x, world.y / depth, row);
    if (trail.mode !== 'idle') {
        trail.stopFrom = trail.mode === 'move' || trail.mode === 'attack' ? trail.posture : undefined;
        trail.mode = 'idle';
    }
    const elapsed = Math.max(0, elapsedIdleMs);
    const target = restingPosture(trail.id, elapsed / serpentIdleDuration(trail.id));
    if (trail.stopFrom) {
        // A last small ripple runs out along the tail after the head has stopped.
        // It fades without changing travel distance, so turning history survives.
        const t = elapsed / 170;
        target.follow = 2 * t * Math.exp(1 - t);
        trail.posture = blendPosture(trail.stopFrom, target, clamp(elapsed / 210, 0, 1));
    } else {
        trail.posture = target;
    }
    drawTrail(ctx, trail, world);
}
