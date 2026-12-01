// Distance per complete gait cycle in pixels of the registered directional source.
// In these four-pose walks, the planted sole moves backwards between opposing
// contact poses over half a cycle. The stride is twice that sole displacement.
// Use the mean of the front and rear contacts when both pairs can be measured.
export const nativeFootfallDistance = {
    2: 8.5, 3: 10, 4: 10, 5: 11, 7: 5, 9: 12,
    25: 9, 30: 7, 31: 11, 34: 8, 38: 10.5,
    44: 12, 45: 8, 53: 12.5, 54: 7, 58: 9, 59: 10.5,
    62: 13, 67: 15, 68: 17, 77: 10, 78: 12,
    83: 12, 84: 19, 85: 17, 96: 10, 97: 11,
    105: 12, 106: 11, 107: 13, 111: 9.5, 112: 16, 113: 14,
    126: 15, 127: 8, 135: 13, 143: 10,
};
