const walkingStyles = {
    biped: { durationMs: 900, stance: .67, lift: .15, travel: .65, load: .5, spine: 3 },
    quadruped: { durationMs: 870, stance: .71, lift: .14, travel: .66, load: .37, spine: 2.65 },
    heavy: { durationMs: 1160, stance: .74, lift: .105, travel: .53, load: .44, spine: 1.7 },
    crawler: { durationMs: 970, stance: .73, lift: .1, travel: .53, load: .29, spine: 1.5 },
};

const radians = Math.PI / 180;
const clamp = (value, lower, upper) => Math.max(lower, Math.min(upper, value));
const cycle = (phase) => phase - Math.floor(phase);

function footPhase(phase, gait, stride, lift) {
    if (phase <= gait.stance) {
        const progress = phase / gait.stance;
        return {
            x: (progress - .5) * stride,
            y: 0,
            contact: Math.sin(Math.PI * progress),
            flex: 1.8 * Math.sin(Math.PI * 2 * progress),
        };
    }

    const swing = (phase - gait.stance) / (1 - gait.stance);
    const smooth = swing * swing * (3 - 2 * swing);
    const release = swing * (1 - swing) * (1 - 2 * swing);
    const x = (.5 - smooth) * stride + release * (1 - gait.stance) * stride / gait.stance;
    return {
        x,
        y: -lift * Math.sin(Math.PI * swing) ** 2,
        contact: 0,
        flex: -2.4 * Math.sin(Math.PI * 2 * swing),
    };
}

function footOffsets(footCount, id) {
    if (id === 98 || id === 99) return [0, .5, .25, .75];
    if (footCount === 4) return [.25, .75, 0, .5];
    if (footCount === 3) return [.25, .75, .5];
    return [0, .5];
}

function bindingAt(mesh, x, y) {
    for (let i = 0; i < mesh.triangles.length; i += 3) {
        const indices = mesh.triangles.slice(i, i + 3);
        const [a, b, c] = indices.map(index => mesh.points[index]);
        const dx = x - a.x;
        const dy = y - a.y;
        const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        const u = (dx * (c.y - a.y) - dy * (c.x - a.x)) / area;
        const v = ((b.x - a.x) * dy - (b.y - a.y) * dx) / area;
        if (u >= -1e-8 && v >= -1e-8 && u + v <= 1 + 1e-8) return { indices, u, v };
    }
    throw new Error('Walking foot is outside the sprite mesh');
}

function sampleToe(binding, vertices) {
    const { indices, u, v } = binding;
    const [a, b, c] = indices.map(index => vertices[index]);
    return {
        x: a.x + (b.x - a.x) * u + (c.x - a.x) * v,
        y: a.y + (b.y - a.y) * u + (c.y - a.y) * v,
    };
}

function poseFromTip(joint, dx, dy, angle) {
    const sin = Math.sin(angle * radians);
    const cos = Math.cos(angle * radians);
    return {
        x: dx - (cos - 1) * joint.vx + sin * joint.vy,
        y: dy - sin * joint.vx - (cos - 1) * joint.vy,
        cos,
        sin,
    };
}

function legPose(joint, foot, bounds, body) {
    const groundX = Math.round((bounds.left + bounds.right) / 2);
    const hipY = bounds.bottom - bounds.height * (body.pivot ?? .32);
    const localX = joint.rootX + joint.vx - groundX;
    const localY = joint.rootY + joint.vy - hipY;
    const targetX = localX + foot.x - body.x;
    const targetY = localY + foot.y - body.y;
    const sin = Math.sin(body.angle * radians);
    const cos = Math.cos(body.angle * radians);
    const x = (cos * targetX + sin * targetY) / (1 + .64 * body.stretch) - localX;
    const y = (cos * targetY - sin * targetX) / (1 - .78 * body.stretch) - localY;
    return poseFromTip(joint, x, y, foot.flex);
}

function armPose(joint, foot, stride, load) {
    const phase = foot.x / stride;
    const x = -phase * clamp(joint.length * .23, 1.4, 5.2);
    const y = -Math.abs(phase) * load * 2;
    const angle = phase * Math.sign(joint.vy || 1) * 13;
    return poseFromTip(joint, x, y, angle);
}

function relaxedPose(pose, strength) {
    const angle = Math.atan2(pose.sin, pose.cos) * strength;
    return { x: pose.x * strength, y: pose.y * strength, cos: Math.cos(angle), sin: Math.sin(angle) };
}

function measureGroundContact(frames, toes, feet) {
    const stepsByFoot = feet.map(() => []);
    for (const [frameIndex, frame] of frames.entries()) {
        const nextIndex = (frameIndex + 1) % frames.length;
        for (const [footIndex, state] of frame.feet.entries()) {
            const next = frames[nextIndex].feet[footIndex];
            if (state.contact <= .08 || next.contact <= .08) continue;
            const delta = toes[nextIndex][footIndex].x - toes[frameIndex][footIndex].x;
            stepsByFoot[footIndex].push(delta);
        }

        let weights = 0;
        let heightError = 0;
        for (const [footIndex, state] of frame.feet.entries()) {
            weights += state.contact;
            heightError += (toes[frameIndex][footIndex].y - feet[footIndex].restY) * state.contact;
        }
        if (weights > 0) frame.body.y -= heightError / weights;
    }

    const stanceDistances = stepsByFoot.flat();
    const total = stanceDistances.reduce((sum, value) => sum + value, 0);
    const stepDistance = total / Math.max(1, stanceDistances.length);
    const footDistances = stepsByFoot.map(steps => steps.reduce((sum, value) => sum + value, 0) / Math.max(1, steps.length));
    const drift = Math.max(...stepsByFoot.map((steps, index) => Math.abs((footDistances[index] - stepDistance) * steps.length)));
    return { travel: stepDistance * frames.length, stepDistance, footDistances, drift };
}

export function makeWalkingFrames({
    id, moveStyle, joints, mesh, bounds, baseHeight, frames, deform, moveStrengths, initialStrengths, pixels,
}) {
    const style = id === 20 ? 'biped' : [68, 112].includes(id) ? 'heavy' : moveStyle;
    const profile = walkingStyles[style];
    if (!profile) return null;

    const footHeight = style === 'crawler' ? .70 : .76;
    const legs = joints.filter(joint =>
        joint.part === 'leg' && joint.vy > 0 && joint.rootY + joint.vy >= bounds.top + footHeight * bounds.height);
    if (legs.length < (id === 106 ? 1 : 2)) return null;

    const length = legs.reduce((total, joint) => total + joint.length, 0) / legs.length;
    const offsets = footOffsets(legs.length, id);
    const heavyShuffle = id === 143;
    const oneFoot = legs.length === 1;
    const gait = oneFoot || heavyShuffle
        ? { ...profile, stance: oneFoot ? .83 : .78, durationMs: oneFoot ? 875 : 1280 }
        : profile;
    const stride = clamp(length * gait.travel + 1.8, 4.8, 15) * (heavyShuffle ? .6 : oneFoot ? .8 : 1);
    const lift = clamp(length * gait.lift, .9, 2.75) * (heavyShuffle ? .65 : 1);
    const neutral = { x: 0, y: 0, angle: 0, stretch: 0 };
    const rest = deform(mesh, joints.map(() => ({ x: 0, y: 0, cos: 1, sin: 0 })), bounds, neutral, baseHeight);
    const feet = legs.map((joint, index) => {
        const binding = bindingAt(mesh, joint.rootX + joint.vx, joint.rootY + joint.vy);
        return { binding, restY: sampleToe(binding, rest).y, offset: offsets[index] };
    });

    function solveWalkingFrames(strideFactors) {
        const walkingFrames = frames.map((frame, frameIndex) => {
            const phase = frameIndex / frames.length;
            const transfer = Math.sin(2 * Math.PI * phase);
            const loading = (1 - Math.cos(4 * Math.PI * phase)) / 2;
            const body = {
                x: transfer * .34,
                y: loading * gait.load,
                angle: transfer * (heavyShuffle ? .33 : .6),
                spine: -transfer * (heavyShuffle ? 1 : gait.spine),
                stretch: 0,
            };
            const footStates = feet.map((foot, index) =>
                footPhase(cycle(phase - foot.offset), gait, stride * strideFactors[index], lift));
            const poses = joints.map((joint, index) => {
                const leg = legs.indexOf(joint);
                if (leg !== -1) return legPose(joint, footStates[leg], bounds, body);
                if (joint.part === 'arm' && legs.length === 2 && style !== 'crawler') {
                    return armPose(joint, footStates[joint.index % 2], stride, gait.load);
                }
                return relaxedPose(frame.poses[index], joint.part === 'leg' ? .26 : .57);
            });
            return { body, poses, feet: footStates };
        });

        const strengths = moveStrengths(mesh, pixels, bounds, walkingFrames, baseHeight, initialStrengths.slice());
        const toes = walkingFrames.map(({ body, poses }) => {
            const vertices = deform(mesh, poses, bounds, body, baseHeight, strengths);
            return feet.map(foot => sampleToe(foot.binding, vertices));
        });
        const contact = measureGroundContact(walkingFrames, toes, feet);
        return { walkingFrames, strengths, contact };
    }

    let solved = solveWalkingFrames(feet.map(() => 1));
    const first = solved.contact;
    // Match asymmetric feet after the silhouette limits have shortened their strokes.
    if (feet.length > 1 && first.stepDistance > 0 && first.drift > 1) {
        for (const gain of [.6, 1]) {
            const factors = first.footDistances.map(distance => {
                const ratio = first.stepDistance / Math.max(.35 * first.stepDistance, distance);
                return clamp(1 + gain * (ratio - 1), .65, 1.32);
            });
            const candidate = solveWalkingFrames(factors);
            if (candidate.contact.travel >= first.travel * .82 && candidate.contact.drift + .05 < solved.contact.drift) {
                solved = candidate;
            }
        }
    }
    const { walkingFrames, strengths, contact: { travel } } = solved;
    return {
        frames: walkingFrames,
        strengths,
        durationMs: gait.durationMs,
        distancePx: Math.round(clamp(travel, .75, 30) * 100) / 100,
    };
}
