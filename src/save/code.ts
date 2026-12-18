// Backup codes (same scheme as Cursed Maze, own prefix): the whole save slot as a short text code
// that can be copied to another phone. TLW1.<base64url(deflate(json))>.<checksum>, or TLWJ1.<base64url(json)>.<checksum>
// when the browser lacks CompressionStream.
import { migrate, type SaveFile } from './format';

const b64url = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (str: string) => {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};
export const checksum = (str: string) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36).slice(0, 5).toUpperCase();
};
const pipe = async (bytes: Uint8Array, stream: TransformStream<Uint8Array, Uint8Array>) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());

export async function encodeSave(file: SaveFile): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(file));
  if (typeof CompressionStream !== 'undefined') {
    const body = b64url(await pipe(json, new CompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>));
    return `TLW1.${body}.${checksum(body)}`;
  }
  const body = b64url(json);
  return `TLWJ1.${body}.${checksum(body)}`;
}

/** Returns a migrated save, or throws an Error with a short player-facing message. */
export async function decodeSave(code: string): Promise<SaveFile> {
  const parts = String(code || '').replace(/\s+/g, '').split('.');
  if (parts.length !== 3 || !/^TLWJ?1$/.test(parts[0])) throw new Error('That is not a Last Witness save code.');
  const [prefix, body, sum] = parts;
  if (checksum(body) !== sum.toUpperCase()) throw new Error('The code is incomplete or mistyped.');
  let bytes: Uint8Array;
  try {
    bytes = unb64url(body);
    if (prefix === 'TLW1') {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read that code.');
      bytes = await pipe(bytes, new DecompressionStream('deflate-raw') as unknown as TransformStream<Uint8Array, Uint8Array>);
    }
  } catch (e) {
    throw new Error((e as Error).message?.startsWith('This') ? (e as Error).message : 'The code is damaged.');
  }
  let data: unknown;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error('The code is damaged.'); }
  try { return migrate(data); } catch (e) { throw new Error((e as Error).message || 'The code has no save in it.'); }
}
