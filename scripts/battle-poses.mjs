// These alternate source poses are stored as 96 × 96 PNGs in assets/pokemon/battle-poses.
// Joint and hinge positions are measured on a 0–10 grid over each pose's opaque bounds.
const spriteSource = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';
const heartgold = spriteSource + 'versions/generation-iv/heartgold-soulsilver/';
const platinum = spriteSource + 'versions/generation-iv/platinum/';
const showdown = spriteSource + 'other/showdown/';

export const battlePoses = {
    18: {
        source: heartgold + '18.png',
        rig: {
            wing: [[2.3, 4.8, .15, .22], [4.2, 5.5, 9.6, .5]],
            leg: [[3.3, 7.6, 1.1, 7.8], [4.4, 7.8, 3.8, 9.7]],
            tail: [[5.5, 7.7, 8.6, 8.0]],
            crest: [[1.6, 3.5, 5.15, 3.3]],
        },
        hinges: { wing: [[1.1, 3.3], [6.55, 2.5]] },
        adjustment: { strengths: { crest: .45 } },
    },
    38: {
        // Mirror the Platinum sprite so the face and the two lead paws point downrange.
        source: platinum + '38.png',
        rig: {
            leg: [[2.35, 6.9, 1.6, 9.78], [3.05, 6.9, 2.85, 9.3],
                  [4.6, 6.25, 4.6, 8.88], [5.35, 6.12, 6.5, 7.9]],
            ear: [[2.0, 3.8, 1.94, 1.8], [2.91, 3.6, 2.65, 2.36]],
            tail: [[5.05, 5.45, 5.9, .45], [5.34, 5.4, 9.45, 2.6], [5.65, 5.55, 8.1, 7.7]],
        },
        hinges: { leg: [[2.35, 8.3], [3.05, 8.3], [5.35, 7.2], [6.18, 6.9]] },
        adjustment: { strengths: { tail: .55 } },
    },
    79: {
        // The Showdown standing pose exposes its three weight-bearing paws.
        source: showdown + '79.gif',
        rig: {
            leg: [[1.08, 8.5, 1.05, 9.79], [6.9, 8.15, 6.75, 9.72], [9.0, 7.96, 9.29, 9.46]],
            ear: [[1.25, 6.35, .6, 5.45], [5.65, 6.15, 5.45, 5.35]],
            tail: [[7.84, 4.55, 4.85, 2.0]],
        },
        adjustment: { strengths: { ear: .65, tail: .75 } },
    },
    143: {
        source: showdown + '143.gif',
        rig: {
            arm: [[2.56, 3.58, .3, 6.0], [7.16, 3.6, 9.78, 5.9]],
            leg: [[2.83, 8.18, 2.36, 9.64], [7.13, 8.18, 7.54, 9.72]],
            ear: [[3.55, 1.03, 3.5, .2], [6.37, 1.07, 6.8, .18]],
        },
        hinges: { arm: [[1.22, 4.78], [8.58, 4.68]], leg: [[2.48, 8.86], [7.48, 8.89]] },
        adjustment: {},
    },
    146: {
        source: heartgold + '146.png',
        rig: {
            wing: [[3.95, 4.65, .15, 1.08], [5.05, 4.92, 9.83, 1.17]],
            leg: [[4.3, 7.23, 2.63, 9.46], [5.87, 7.2, 7.26, 9.66]],
            neck: [[4.25, 5.34, 2.48, 5.46]],
            crest: [[2.66, 4.75, 3.52, 1.12]],
            tail: [[5.62, 6.8, 6.94, 5.95]],
        },
        hinges: { wing: [[2.1, 3.6], [7.48, 3.08]] },
        adjustment: { strengths: { crest: .61 } },
    },
};
