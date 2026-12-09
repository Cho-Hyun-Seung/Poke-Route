import { crc32, deflateSync } from 'node:zlib';

function pngChunk(type, data) {
    const chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length);
    chunk.write(type, 4, 4, 'ascii');
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return chunk;
}

export function encodeSheet(pixels, width, height) {
    const colors = new Map();
    const palette = [];
    const indexes = Buffer.alloc(pixels.length / 4);
    for (let i = 0; i < indexes.length; i++) {
        const rgba = pixels.readUInt32LE(i * 4);
        if (!colors.has(rgba)) {
            colors.set(rgba, palette.length);
            palette.push(rgba);
        }
        indexes[i] = colors.get(rgba);
    }

    const indexed = palette.length <= 256;
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = indexed ? 3 : 6;
    const chunks = [pngChunk('IHDR', header)];

    if (indexed) {
        const rgb = Buffer.alloc(palette.length * 3);
        const alpha = Buffer.alloc(palette.length);
        for (const [index, rgba] of palette.entries()) {
            rgb[index * 3] = rgba & 255;
            rgb[index * 3 + 1] = rgba >>> 8 & 255;
            rgb[index * 3 + 2] = rgba >>> 16 & 255;
            alpha[index] = rgba >>> 24;
        }
        chunks.push(pngChunk('PLTE', rgb), pngChunk('tRNS', alpha));
    }

    const source = indexed ? indexes : pixels;
    const rowBytes = width * (indexed ? 1 : 4);
    const lines = Buffer.alloc((rowBytes + 1) * height);
    for (let y = 0; y < height; y++) {
        source.copy(lines, y * (rowBytes + 1) + 1, y * rowBytes, (y + 1) * rowBytes);
    }
    chunks.push(pngChunk('IDAT', deflateSync(lines, { level: 9 })), pngChunk('IEND', Buffer.alloc(0)));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
}
