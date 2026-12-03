// Minimal browser ZIP reader. Supports STORED (0) and DEFLATE (8) entries.
// Used for BYO database import on web/PWA (no fflate bundling needed).
export async function unzipEntries(buffer, onEntry) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Find End of Central Directory record (scan backwards, max 64k comment).
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Invalid ZIP: EOCD not found");
    const total = view.getUint16(eocd + 10, true);
    let offset = view.getUint32(eocd + 16, true);
    // ZIP64 locator/record if needed
    if (offset === 0xFFFFFFFF || total === 0xFFFF) {
        for (let i = eocd - 20; i >= Math.max(0, eocd - 100); i--) {
            if (view.getUint32(i, true) === 0x07064b50) {
                const z64 = Number(view.getBigUint64(i + 8, true));
                if (view.getUint32(z64, true) === 0x06064b50) {
                    offset = Number(view.getBigUint64(z64 + 48, true));
                }
                break;
            }
        }
    }
    const entries = [];
    for (let i = 0; i < total; i++) {
        if (view.getUint32(offset, true) !== 0x02014b50) break;
        const method = view.getUint16(offset + 10, true);
        const c32 = view.getUint32(offset + 20, true);
        const u32 = view.getUint32(offset + 24, true);
        const nameLen = view.getUint16(offset + 28, true);
        const extraLen = view.getUint16(offset + 30, true);
        const commentLen = view.getUint16(offset + 32, true);
        const l32 = view.getUint32(offset + 42, true);
        const name = decodeName(bytes.subarray(offset + 46, offset + 46 + nameLen));
        const extra = bytes.subarray(offset + 46 + nameLen, offset + 46 + nameLen + extraLen);
        const z64 = readZip64(extra, c32, u32, l32);
        offset += 46 + nameLen + extraLen + commentLen;
        entries.push({ name, method, compressedSize: z64.c, uncompressedSize: z64.u, localOffset: z64.l });
    }
    const out = [];
    for (const entry of entries) {
        if (entry.name.endsWith("/")) continue; // directory
        if (/__MACOSX\//.test(entry.name) || /(^|\/)\.[^/]/.test(entry.name.split("/").pop())) continue;
        const data = await extractEntry(bytes, view, entry);
        const rec = { name: entry.name, data, size: data.length };
        out.push(rec);
        if (onEntry) await onEntry(rec, out.length, entries.filter(e => !e.name.endsWith("/")).length);
    }
    return out;
}

function readZip64(extra, compressed32, uncompressed32, local32) {
    let c = compressed32, u = uncompressed32, l = local32;
    if (compressed32 !== 0xFFFFFFFF && uncompressed32 !== 0xFFFFFFFF && local32 !== 0xFFFFFFFF) return { c, u, l };
    const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);
    let off = 0;
    while (off + 4 <= extra.length) {
        const id = view.getUint16(off, true);
        const sz = view.getUint16(off + 2, true);
        if (id === 0x0001) {
            let p = off + 4;
            if (uncompressed32 === 0xFFFFFFFF) { u = Number(view.getBigUint64(p, true)); p += 8; }
            if (compressed32 === 0xFFFFFFFF) { c = Number(view.getBigUint64(p, true)); p += 8; }
            if (local32 === 0xFFFFFFFF) { l = Number(view.getBigUint64(p, true)); p += 8; }
            break;
        }
        off += 4 + sz;
    }
    return { c, u, l };
}

function decodeName(bytes) {
    try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
    catch { return new TextDecoder("latin1").decode(bytes); }
}

async function extractEntry(bytes, view, entry) {
    const loc = entry.localOffset;
    if (view.getUint32(loc, true) !== 0x04034b50) throw new Error(`Invalid ZIP local header: ${entry.name}`);
    const nameLen = view.getUint16(loc + 26, true);
    const extraLen = view.getUint16(loc + 28, true);
    const dataStart = loc + 30 + nameLen + extraLen;
    const compressed = bytes.subarray(dataStart, dataStart + entry.compressedSize);
    if (entry.method === 0) return new Uint8Array(compressed);
    if (entry.method === 8) {
        const DS = globalThis.DecompressionStream;
        if (typeof DS === "undefined") throw new Error("Deflate decompression not supported in this browser");
        const ds = new DS("deflate-raw");
        const writer = ds.writable.getWriter();
        writer.write(compressed);
        writer.close();
        const reader = ds.readable.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            total += value.length;
        }
        const out = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { out.set(c, off); off += c.length; }
        return out;
    }
    throw new Error(`Unsupported ZIP compression method ${entry.method} for ${entry.name}`);
}
