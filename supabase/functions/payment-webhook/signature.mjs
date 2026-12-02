// HMAC-SHA256 verification for a provider webhook, kept separate from the
// handler so it can be tested without Deno or a network.
//
// The header is accepted as hex, or as `sha256=<hex>`, which is what most
// providers send. The comparison is constant-time over the raw bytes.

const encoder = new TextEncoder();

function toHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function parseSignatureHeader(header) {
    if (typeof header !== 'string') return null;
    const value = header.trim().toLowerCase().replace(/^sha256=/, '');
    return /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export async function signBody(secret, body) {
    const key = await globalThis.crypto.subtle.importKey(
        'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const signature = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(body));
    return toHex(new Uint8Array(signature));
}

function timingSafeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

export async function verifySignature(secret, body, header) {
    if (!secret || typeof body !== 'string') return false;
    const provided = parseSignatureHeader(header);
    if (!provided) return false;
    const expected = await signBody(secret, body);
    return timingSafeEqual(expected, provided);
}
