import { signatureAttack } from './signature-attacks.mjs';

const degrees = Math.PI / 180;

const windup = [0, .17, .48, .86, 1, .44, 0, 0, 0, 0, 0, 0];
const release = [0, 0, 0, 0, .04, .59, 1, .66, .28, .05, 0, 0];
const airborne = [0, 0, .06, .28, .72, 1, .48, .06, 0, 0, 0, 0];
const follow = [0, 0, 0, 0, 0, .06, .31, .83, 1, .57, .17, 0];

// Each body offset lists x, y and rotation added at windup, impact and follow-through.
// The spine angles in the same order drive the upper body from the hips.
const bodyOffsets = {
    lunge: { windup: [1.7, 1.7, 3], release: [-3.6, .45, -5.5], follow: [-1.4, .85, 2.7], spine: [4, -7.8, 2.5], squash: .038 },
    strike: { windup: [2.3, 1.3, 4.5], release: [-3.5, .05, -7], follow: [1.4, .6, 3.7], spine: [6, -9.1, 2.3], squash: .014 },
    pounce: { windup: [1.25, 2.5, 5.3], release: [-3, -.65, -6.8], follow: [-.6, 1.45, 4], spine: [6, -8.5, 4.4], squash: .048 },
    burrow: { windup: [.3, .45, 0], release: [-.9, -.95, -1], follow: [.4, .3, 1], spine: [1.6, -4.3, 1.7], squash: .027 },
    slam: { windup: [1.25, -2.2, 3.5], release: [-2.4, 1.35, -7.2], follow: [.5, .45, 2.7], spine: [5, -8.2, 3.1], squash: -.018 },
    dive: { windup: [1.6, -2.1, 4.5], release: [-3.1, 1.4, -8.5], follow: [-.9, -.85, 4.1], spine: [4, -9.1, 4.7], squash: -.022 },
    coil: { windup: [1.5, 1.3, 5.2], release: [-3.1, -.8, -6.1], follow: [.25, .6, 2.4], spine: [7.2, -10, -2], squash: .017 },
    cast: { windup: [1.6, 1.45, 5.8], release: [-2.85, -.55, -4.4], follow: [1.8, .4, 3.1], spine: [6.7, -8.4, 3.5], squash: .012 },
};

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function attackBody(body, style, size, prepare, hit, trail, leap) {
    const profile = bodyOffsets[style];
    const [loadX, loadY, loadTurn] = profile.windup;
    const [hitX, hitY, hitTurn] = profile.release;
    const [trailX, trailY, trailTurn] = profile.follow;
    const [loadSpine, hitSpine, trailSpine] = profile.spine;
    return {
        ...body,
        x: body.x + size * (prepare * loadX + hit * hitX + trail * trailX),
        y: body.y + size * (prepare * loadY + hit * hitY + trail * trailY - (style === 'pounce' ? leap * 2.8 : 0)),
        angle: body.angle + prepare * loadTurn + hit * hitTurn + trail * trailTurn,
        spine: prepare * loadSpine + hit * hitSpine + trail * trailSpine,
        stretch: body.stretch + prepare * profile.squash - (style === 'slam' ? hit * .036 : 0),
    };
}

function poseWithTipOffset(joint, pose, turn, dx, dy, preserve) {
    const tipX = (pose.cos - 1) * joint.vx - pose.sin * joint.vy + pose.x;
    const tipY = pose.sin * joint.vx + (pose.cos - 1) * joint.vy + pose.y;
    const angle = Math.atan2(pose.sin, pose.cos) * preserve + turn * degrees;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
        cos, sin,
        x: dx + tipX * preserve - ((cos - 1) * joint.vx - sin * joint.vy),
        y: dy + tipY * preserve - (sin * joint.vx + (cos - 1) * joint.vy),
    };
}

// The second motion between contact and recovery distinguishes a jab, a held beam,
// a downstroke and a combination even though their gameplay cue falls on frame six.
const quickHit = [0,0,0,0,0,.28,1,.24,0,0,0,0];
const sustained = [0,0,0,0,0,.34,1,.96,.73,.32,.07,0];
const sweep = [0,0,0,0,.07,.58,1,.91,.48,.16,.03,0];
const beats = [0,0,.11,.60,.17,.25,1,.24,.68,.18,0,0];
const secondaryBeats = [0,0,0,.12,.54,.20,.32,.94,.11,.15,0,0];

const quickActions = new Set(['bite','thrust','rush','punch','kick','rake','chop','pinch','toss']);
const sustainedActions = new Set(['focus','cannon','jet','breath','wingcast','storm','haze','sing','guard','morph']);

function actionAccent(action, frame) {
    if (action === 'flurry' || action === 'volley') return beats[frame];
    if (quickActions.has(action)) return quickHit[frame];
    if (sustainedActions.has(action)) return sustained[frame];
    return sweep[frame];
}

// Movements of the centre of mass in pixels, followed by torso pitch and spine bend.
// Spread-wing casts climb before firing; jets recoil against the feet; an uppercut
// rises through the hips while a claw strike carries the shoulder down past contact.
const bodyBeats = {
    lash: [[1,1,3],[-2,0,-3],[0,-1,3]],
    fan: [[0,1,-4],[-1,-2,5],[1,0,-3]],
    focus: [[0,-2,-1],[0,-2,3],[0,1,0]],
    breath: [[2,1,2],[-2,-1,-2],[2,1,3]],
    bite: [[1,2,3],[-4,-1,-4],[-1,1,2]],
    jet: [[1,1,2],[2,-1,4],[1,1,1]],
    cannon: [[-1,2,-3],[5,-1,6],[3,1,3]],
    guard: [[0,2,0],[0,-1,0],[0,1,0]],
    thrust: [[2,2,-3],[-3,0,-4],[-1,1,2]],
    flurry: [[1,1,2],[-2,-1,-4],[2,0,2]],
    flap: [[0,-2,3],[-2,-3,-3],[1,2,2]],
    swoop: [[1,-2,4],[-4,3,-5],[-2,-2,5]],
    rush: [[2,1,3],[-4,0,-3],[-2,1,1]],
    bind: [[2,1,4],[-3,-1,-6],[-1,1,4]],
    discharge: [[1,2,-3],[-1,-3,3],[2,1,-2]],
    rake: [[2,-1,4],[-2,2,-6],[-1,0,-3]],
    kick: [[2,2,4],[-1,-2,5],[1,0,-2]],
    drop: [[1,-2,4],[-2,2,-4],[0,2,1]],
    conduct: [[0,0,-3],[-1,-1,2],[0,0,-2]],
    sing: [[0,1,-4],[0,-2,4],[0,1,-4]],
    emerge: [[0,2,0],[-1,-2,-3],[0,1,2]],
    toss: [[2,0,5],[-1,-2,-6],[1,1,3]],
    chop: [[1,-1,5],[-2,2,-8],[0,0,-2]],
    punch: [[2,2,4],[-3,-2,-5],[1,1,2]],
    volley: [[0,1,3],[-1,-1,-3],[1,-1,2]],
    hoof: [[2,-2,4],[-2,2,-5],[1,0,2]],
    pinch: [[1,0,4],[-2,0,-4],[2,-1,3]],
    hammer: [[2,-2,5],[-2,2,-6],[1,0,1]],
    haze: [[1,1,3],[-1,-2,-4],[1,0,3]],
    flop: [[2,1,10],[-2,-4,-17],[1,0,14]],
    morph: [[0,2,0],[-2,-2,-4],[2,0,3]],
    wingcast: [[1,-2,4],[-1,-3,-2],[1,0,3]],
    storm: [[0,-3,4],[-2,-1,-6],[0,-2,4]],
};

function signatureBody(body, { action, move }, size, prepare, beat, trail, frame) {
    const axis = (index) => {
        const [load, impact, followThrough] = bodyBeats[action];
        return load[index] * prepare + impact[index] * beat + followThrough[index] * trail;
    };
    const held = ['guard','focus','sing','morph','conduct','haze','cannon'].includes(action);
    const pitch = axis(2);
    const travel = held ? .5 : 1;
    const result = {...body, x: body.x * travel + axis(0) * size, y: body.y * travel + axis(1) * size,
        angle: body.angle * travel + pitch * .66, spine: body.spine * travel + pitch * .55};
    if (action === 'flop' || action === 'bind' || action === 'morph') {
        result.wave = {axis: action === 'bind' ? 'vertical' : 'horizontal', phase: frame * .8,
            amplitude: size * (prepare + beat + trail) * (action === 'morph' ? 2.5 : 1.7)};
    }
    if (action === 'sing') {
        // Inhale, raise the chest on the note, then let the breath out.
        result.stretch += .065 * prepare - .06 * beat + .025 * trail;
    }
    if (action === 'morph' || action === 'guard') {
        result.stretch += (move === 'harden' ? .032 : .10) * (prepare - beat + trail * .55);
    }
    if (action === 'flop') result.pivot = .5;
    return result;
}

// End-effector targets [turn°, horizontal px, vertical px] relative to the relaxed
// pose, scaled by the length of the drawn limb before the two-bone IK solve.
const gestures = {
    slash: [[-18,3,-6],[28,-9,4],[16,-4,6]],
    chop: [[-22,2,-8],[30,-7,6],[13,-3,6]],
    uppercut: [[-13,3,4],[25,-10,-6],[8,-2,-4]],
    throw: [[-25,4,-7],[24,-8,-4],[16,-3,4]],
    clasp: [[-18,4,-3],[22,-6,2],[4,-2,0]],
    open: [[-13,2,3],[12,-4,-5],[4,-2,-3]],
    pull: [[-8,3,1],[6,3,-4],[-5,1,2]],
    swat: [[-19,3,2],[21,-8,-3],[12,-4,2]],
    shake: [[-12,1,3],[15,-2,-4],[-9,1,2]],
    shield: [[-10,1,3],[12,-3,-2],[5,-1,-1]],
    lift: [[-19,2,-7],[23,-4,5],[7,-1,3]],
};

function gesturePose(joint, pose, name, energy, side, size, mix = .25) {
    const [load, impact, followThrough] = gestures[name];
    const value = (i) => load[i] * energy.prepare + impact[i] * energy.beat + followThrough[i] * energy.trail;
    return poseWithTipOffset(joint, pose, value(0) * side, value(1) * size, value(2) * size, mix);
}

const handGestures = {
    chop: 'chop', rake: 'slash', punch: 'uppercut', toss: 'throw', hammer: 'lift',
    pinch: 'clasp', conduct: 'open', focus: 'open', sing: 'open', guard: 'shield',
    cannon: 'pull', breath: 'pull', jet: 'pull', discharge: 'shake', haze: 'open',
    flurry: 'swat', wingcast: 'pull', storm: 'pull', drop: 'lift',
};

function signatureLimb(joint, pose, attack) {
    const { action, id, frame, prepare, beat, trail } = attack;
    const {part, index, side} = joint;
    const size = clamp(joint.length / 15, .47, 1.35);
    const energy = {prepare, beat, trail};
    if (part === 'arm' || part === 'prop') {
        if (id === 97 && part === 'prop') {
            // The pendulum is suspended from the far hand. Swing it at the wrist.
            const swing = Math.sin(frame * Math.PI / 3) * (prepare + beat + trail * .45);
            return poseWithTipOffset(joint, pose, 18 * swing, size * 3.4 * swing, -size * Math.abs(swing), .1);
        }
        if (id === 54) {
            // Psyduck grips its temples as psychic pressure builds.
            return poseWithTipOffset(joint, pose, -side * (10 * prepare - 7 * beat),
                -side * size * (3 * prepare - 1.5 * beat), -size * (3.5 * prepare + beat), .15);
        }
        const gesture = handGestures[action];
        if (!gesture) return;
        // A crab's giant right claw hammers while the little left keeps its balance.
        const leading = id === 99 ? index === 1 : index % 2 === 0 || part === 'prop';
        if (action === 'flurry') {
            energy.beat = leading ? beat : secondaryBeats[frame];
            if (id === 68 && index > 1) energy.beat = leading ? secondaryBeats[frame] : beat;
        } else if (!leading && ['chop','rake','punch','toss','hammer'].includes(action)) {
            if (action !== 'chop' || ![57,67,123].includes(id)) {
                return gesturePose(joint, pose, 'pull', energy, -side, size * .7);
            }
        }
        if (action === 'pinch' || action === 'focus' || action === 'sing' || action === 'conduct') {
            // Opposing hands separate to gather, then come together at the release.
            const open = action !== 'pinch';
            const dx = side * (open ? 1 : -1) * (3 * beat - 2 * prepare);
            const posed = gesturePose(joint, pose, gesture, energy, -side, size);
            posed.x += dx * size;
            return posed;
        }
        return gesturePose(joint, pose, gesture, energy, -side, size);
    }
    if (part === 'leg') {
        if ((action === 'kick' || action === 'hoof') && index === 0 && id !== 106) {
            return poseWithTipOffset(joint, pose, 19 * prepare - 25 * beat,
                size * (2 * prepare - 7 * beat), -size * (5.5 * prepare + (action === 'kick' ? 4 : -1) * beat), .27);
        }
        if (action === 'rake' && id === 53 && index === 0) {
            return gesturePose(joint, pose, 'slash', energy, 1, size * .85);
        }
        return;
    }
    if (part === 'wing' && ['wingcast','storm','flap','fan'].includes(action)) {
        // The broad upstroke lifts the body first. Feather tips sweep down and in
        // to sustain the blast, while an electrical storm holds both wings spread.
        const held = action === 'storm';
        const lift = held ? prepare * 6 + beat * 4 : prepare * 6.5 - beat * 8;
        const reach = held ? beat * 4 - prepare * 2 : prepare * 2.4 - beat * 4.3;
        return poseWithTipOffset(joint, pose, side * (held ? -15 * prepare - 16 * beat : -19 * prepare + 26 * beat),
            size * side * (reach + trail), -size * (lift + 2 * trail), .25);
    }
    if ((part === 'tendril' || part === 'neck') && ['lash','bite','bind','flurry','volley','jet','breath'].includes(action)) {
        const extend = action === 'lash' || action === 'bind';
        const pulse = action === 'volley' || action === 'flurry' ? (index % 2 ? secondaryBeats[frame] : beat) : beat;
        return poseWithTipOffset(joint, pose, 10 * prepare - (extend ? 24 : 15) * pulse + 11 * trail,
            size * (3.5 * prepare - (extend ? 9 : 5) * pulse + 2 * trail),
            size * (1.5 * prepare - 4 * pulse + 2.6 * trail), .25);
    }
    if (part === 'tail' && ['discharge','flop','morph','bind','rush','wingcast','fan'].includes(action)) {
        const raised = action === 'discharge' || action === 'flop';
        const lag = follow[Math.max(0, frame - (index % 2))];
        return poseWithTipOffset(joint, pose, (-15 * prepare + (raised ? -16 : 11) * beat + 23 * lag) * side,
            size * side * (3 * prepare - 2.5 * beat + 2 * lag), size * (1.5 * prepare - (raised ? 6 : 3.5) * beat + 3.2 * lag), .24);
    }
    if (part === 'frill' || part === 'crest' || part === 'ear' || part === 'antenna') {
        if (id === 26 && part === 'ear') {
            return poseWithTipOffset(joint, pose, -side * 3 * beat, side * beat, -size * beat, .07);
        }
        const opening = ['fan','haze','discharge','storm','wingcast','volley','guard','pinch','focus'].includes(action);
        if (!opening) return;
        // Leaves, flower petals, fins and electrical spines open around their own base.
        const pulse = action === 'volley' && index % 2 ? secondaryBeats[frame] : beat;
        const direction = action === 'pinch' ? -side : side;
        return poseWithTipOffset(joint, pose, direction * (-9 * prepare + 14 * pulse - 7 * trail),
            size * direction * (-1.8 * prepare + 3.5 * pulse - 1.2 * trail), size * (1.4 * prepare - 3 * pulse + trail), .28);
    }
}

function legMotion(joint, pose, attack) {
    const { body, style, moveStyle, id, prepare, hit, trail, leap } = attack;
    const stride = clamp(joint.length / 12, .45, 1.25);
    const front = moveStyle === 'quadruped' || id === 3 ? joint.index < 2 : joint.index === 0;
    if (id === 106 && joint.index === 0) {
        return poseWithTipOffset(joint, pose, prepare * 13 - hit * 24,
            3 * prepare - 10 * hit, 2 * prepare - 7 * hit + 2 * trail, .51);
    }

    const isLeaping = style === 'pounce' || style === 'dive';
    const drivesBody = front && (style === 'strike' || style === 'lunge' || isLeaping);
    const brace = front ? .3 : .41;
    const grounded = moveStyle !== 'flyer' && moveStyle !== 'hover' && moveStyle !== 'swimmer';
    const support = grounded ? clamp(1 - leap * (isLeaping ? .95 : .25), 0, 1) : 0;
    const dx = -clamp(body.x * brace, -4, 4) * support + stride * (drivesBody ? -5.7 * hit + 1.4 * prepare : 1.65 * hit);
    const dy = -clamp(body.y * .75, -4, 4) * support
        - stride * (isLeaping ? leap * 3.6 : drivesBody ? .85 * prepare + 1.25 * hit : 0);
    const turn = (front ? hit * 11 - prepare * 7 : prepare * 7 - hit * 8) * (isLeaping ? 1.2 : 1);
    return poseWithTipOffset(joint, pose, turn, dx, dy + trail * .15, .22);
}

function armMotion(joint, pose, attack) {
    const { style, id, frame, prepare, hit, trail, leap } = attack;
    const leading = joint.index % 2 === 0 || joint.part === 'prop';
    const armScale = clamp(joint.length / 15, .47, 1.25);
    const side = joint.side < 0 ? 1 : -1;
    const delayedHit = release[Math.max(0, frame - 1)];

    if (style === 'slam') {
        return poseWithTipOffset(joint, pose, side * (prepare * -25 + (leading ? hit : delayedHit) * 18),
            armScale * (2.7 * prepare - 5.1 * hit), -armScale * (prepare * 8.8 + leap * 2.1 - hit * 5.9), .25);
    }
    if (style === 'cast') {
        const energy = leading ? hit : .72 * delayedHit;
        return poseWithTipOffset(joint, pose, side * (energy * 16 - prepare * 9 + trail * 6),
            armScale * (prepare * 1.9 - energy * 6.8 + trail * 1.75),
            -armScale * (prepare * 1.8 + energy * 3.3 - trail * 2), .3);
    }

    if (style === 'strike' && id !== 106) {
        const energy = leading ? hit : .45 * delayedHit;
        return poseWithTipOffset(joint, pose, side * (energy * 28 - prepare * 20),
            armScale * (prepare * (leading ? 4.4 : -1.1) - energy * 11.5),
            armScale * (prepare * 2.25 - energy * 4.45 + trail * 2.1), .33);
    }

    const reach = leading ? hit : .62 * delayedHit;
    return poseWithTipOffset(joint, pose, side * (reach * 16 - prepare * 11),
        armScale * (prepare * 2.35 - reach * 7.3), -armScale * (leap * 2.3 + reach * 2.5 - trail * .75), .34);
}

function appendageMotion(joint, pose, attack) {
    const { style, frame, prepare, hit, trail, leap } = attack;
    const size = clamp(joint.length / 18, .48, 1.3);
    const later = follow[Math.max(0, frame - (joint.index % 2))];
    if (joint.part === 'wing') {
        const folding = style === 'dive';
        return poseWithTipOffset(joint, pose,
            joint.side * ((folding ? 28 : 16) * hit - 18 * prepare - 5 * later),
            -joint.side * size * (folding ? 5.5 : 1.4) * hit,
            -size * (prepare * 5.7 - hit * (folding ? 6.9 : 3) + later * 2.4), .26);
    }
    if (joint.part === 'neck' || joint.part === 'tendril') {
        if (style === 'burrow') {
            const individualHit = release[Math.max(0, frame - joint.index % 2)];
            return poseWithTipOffset(joint, pose, 7 * individualHit - 4 * prepare,
                -size * 1.75 * individualHit, size * (4 * prepare - 8.2 * individualHit), .28);
        }
        return poseWithTipOffset(joint, pose, (style === 'coil' ? -20 : -11) * hit + 8 * prepare + 9 * later,
            size * (prepare * 3.2 - hit * (style === 'coil' ? 9.6 : 5.7)),
            -size * (hit * 4.15 + leap * 1.35 - prepare * 1.45), .29);
    }
    if (joint.part === 'tail') {
        return poseWithTipOffset(joint, pose, -prepare * 11 - hit * 7 + later * (style === 'coil' ? 26 : 19),
            size * (2.3 * prepare + hit * 3.3 - 3.4 * later), size * (hit * 2.4 - later * 4.3), .27);
    }
    if (joint.part === 'cannon') {
        return poseWithTipOffset(joint, pose, -trail * 5, 5.7 * hit + 3.2 * trail, -1.5 * hit, .38);
    }
    return poseWithTipOffset(joint, pose, prepare * -4.3 - hit * 3.2 + later * 13,
        size * (hit * .95 - later * .65), size * (hit * .75 - later * 1.9), .39);
}

export function articulateAttack({ id, style, moveStyle, body, poses, joints, bounds, frame }) {
    if (frame === 0 || frame === release.length - 1) return { body, poses };
    const prepare = windup[frame];
    const hit = release[frame];
    const trail = follow[frame];
    const leap = airborne[frame];
    const size = clamp(bounds.height / 48, .62, 1.21);
    const technique = signatureAttack(id);
    const beat = actionAccent(technique.action, frame);
    const base = attackBody(body, style, size, prepare, hit, trail, leap);
    const shifted = signatureBody(base, technique, size, prepare, beat, trail, frame);
    if (id === 26) {
        // The gold ear curls are linked by a single pixel in the source.
        shifted.spine *= .48;
        shifted.angle *= .68;
    }
    if (id === 74) {
        // The shoulder span takes up most of Geodude's silhouette. Pivot the throw
        // about its centre and leave the overhead travel to the throwing arm.
        shifted.pivot = .5;
        shifted.spine *= .43;
    }
    if (id === 12) {
        // Keep one-pixel antenna outlines connected while the wings scatter powder.
        shifted.x = Math.round(shifted.x);
        shifted.y = Math.round(shifted.y);
        shifted.angle = 0;
        shifted.spine = 0;
        shifted.stretch = 0;
    }
    const attack = { id, action: technique.action, style, moveStyle, body: shifted, frame, prepare, hit, beat, trail, leap };
    const articulated = joints.map((joint, index) => {
        const pose = poses[index];
        const signature = signatureLimb(joint, pose, attack);
        if (signature) return signature;
        if (joint.part === 'leg') return legMotion(joint, pose, attack);
        if (joint.part === 'arm' || joint.part === 'prop') return armMotion(joint, pose, attack);
        return appendageMotion(joint, pose, attack);
    });
    return { body: shifted, poses: articulated };
}

// A second texture for the five frames in which Marowak's club is in flight.
// Coordinates follow the silhouette up to the knuckles in the 96 × 96 source.
// Preserve the dark wrist edge underneath the shaft and the adjacent skull horn.
export function withoutMarowakClub(pixels) {
    const emptyHand = Buffer.from(pixels);
    for (let row = 22; row <= 33; row++) {
        const lastBonePixel = row <= 29 ? 30 : row === 30 ? 31 : 32;
        const start = (row * 96 + 14) * 4;
        const end = (row * 96 + lastBonePixel + 1) * 4;
        emptyHand.fill(0, start, end);
    }
    return emptyHand;
}
