import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import multer from 'multer';
import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { BASE_UPLOAD_DIR } from '../../utils/upload.js';
import { MemoReadError } from './reads.service.js';

export const fileLimit = 10 * 1024 * 1024;
export const maxFiles = 5;
export const totalLimit = 25 * 1024 * 1024;
const privateRoot = path.resolve(BASE_UPLOAD_DIR, '../memo-media');
const keyPattern = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-[a-f0-9]{64}$/;
const legacyName = /^\d{10,16}-\d{1,10}\.[a-z0-9]{1,8}$/i;
const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const cleanName = (value: string) => path.basename(value.replaceAll('\\', '/'))
  .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
const fileName = (value: string) => [...cleanName(value)].slice(0, 120).join('') || 'document';
const inline = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'audio/wav', 'audio/ogg',
  'audio/mpeg', 'audio/mp4', 'video/mp4', 'video/webm']);
const uploads = new Set([...inline, 'application/pdf', 'text/plain']);
const scans = new Map<string, number>();
const parseUpload = multer({ storage: multer.memoryStorage(), limits: {
  files: maxFiles, fileSize: fileLimit, fields: 1, parts: maxFiles + 2, fieldSize: 16_384,
} }).array('files', maxFiles);

export async function parseMemoUpload(req: Request, res: Response) {
  if (Number(req.header('content-length')) > totalLimit + 1024 * 1024)
    throw new MemoReadError(413, 'memo_media_too_large');
  await new Promise<void>((resolve, reject) => parseUpload(req, res, (error?: unknown) => {
    if (error) reject(new MemoReadError(error instanceof multer.MulterError ? 413 : 400, 'memo_media_upload_invalid'));
    else resolve();
  }));
  try {
    if (typeof req.body?.command !== 'string') throw new Error();
    return { body: JSON.parse(req.body.command) as unknown, files: req.files as Express.Multer.File[] };
  } catch { throw new MemoReadError(400, 'memo_command_invalid'); }
}

function detect(file: Buffer, name: string): string | undefined {
  const hex = file.subarray(0, 8).toString('hex');
  const tag = file.subarray(0, 12).toString('ascii');
  if (hex === '89504e470d0a1a0a') return 'image/png';
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(tag)) return 'image/gif';
  if (/^RIFF....WEBP/.test(tag)) return 'image/webp';
  if (/^RIFF....WAVE/.test(tag)) return 'audio/wav';
  if (/^OggS/.test(tag)) return 'audio/ogg';
  if (/^ID3/.test(tag) || (file[0] === 255 && (file[1] & 224) === 224 && /\.mp3$/i.test(name))) return 'audio/mpeg';
  if (tag.slice(4, 8) === 'ftyp' && /\.(mp4|m4a)$/i.test(name))
    return /\.m4a$/i.test(name) ? 'audio/mp4' : 'video/mp4';
  if (hex.startsWith('1a45dfa3') && file.subarray(0, 128).includes('webm')) return 'video/webm';
  if (/^%PDF-\d/.test(tag)) return 'application/pdf';
  if (/\.txt$/i.test(name) && !file.includes(0)) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(file); return 'text/plain'; } catch { /* binary */ }
  }
  return undefined;
}

type Stored = { type: 'attachment'; content: { key: string; name: string; mime: string } } |
  { type: 'link'; content: string };
export interface MemoAttachment {
  id: string; name: string; mime: string; key: string; legacy: boolean; stored: Stored;
}

export function memoAttachments(message: unknown, subdomain: string): MemoAttachment[] {
  if (!message || typeof message !== 'object') return [];
  const entry = message as { type?: string; content?: unknown };
  if (entry.type === 'attachment' && entry.content && typeof entry.content === 'object') {
    const { key, name, mime } = entry.content as Record<string, unknown>;
    if (typeof key !== 'string' || !keyPattern.test(key) || typeof name !== 'string' ||
        typeof mime !== 'string' || !uploads.has(mime)) return [];
    const stored = { type: 'attachment' as const, content: { key, name: fileName(name), mime } };
    return [{ id: digest(JSON.stringify(stored)), key, name: stored.content.name, mime, legacy: false, stored }];
  }
  if (entry.type !== 'link') return [];
  const urls = Array.isArray(entry.content) ? entry.content : [entry.content];
  return urls.flatMap(value => {
    if (typeof value !== 'string' || value.length > 2048 ||
        !(value.startsWith('/upload/f/') || /^https?:\/\//i.test(value))) return [];
    try {
      const url = new URL(value, `https://${subdomain}`);
      if (url.hostname !== subdomain || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return [];
      const key = /^\/upload\/f\/([^/]+)$/.exec(url.pathname)?.[1];
      if (!key || !legacyName.test(key)) return [];
      const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
        webp: 'image/webp', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg',
        mp4: 'video/mp4', m4a: 'audio/mp4', webm: 'video/webm' } as Record<string, string>)[key.split('.').pop()!.toLowerCase()] ??
        'application/octet-stream';
      return [{ id: digest('legacy:' + key), key, name: key, mime, legacy: true, stored: { type: 'link' as const, content: value } }];
    } catch { return []; }
  });
}

export function prepareMemoFiles(commandId: string, files: Express.Multer.File[]) {
  if (files.length > maxFiles || files.reduce((sum, file) => sum + file.size, 0) > totalLimit)
    throw new MemoReadError(413, 'memo_media_too_large');
  return files.map(file => {
    let originalName = file.originalname;
    if (/^[\u0000-\u00ff]+$/.test(originalName)) {
      try {
        originalName = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(originalName, 'latin1'));
      } catch { /* Preserve names supplied in Latin-1. */ }
    }
    const name = fileName(originalName);
    const mime = file.size && file.size <= fileLimit ? detect(file.buffer, name) : undefined;
    if (!mime) throw new MemoReadError(415, 'memo_media_type_invalid');
    const key = commandId + '-' + digest(file.buffer);
    return { buffer: file.buffer, entry: { type: 'attachment' as const, content: { key, name, mime } } };
  });
}

async function directory(tenant: string, legacy: boolean, create = false): Promise<string> {
  if (!/^[1-9][0-9]{0,29}$/.test(tenant)) throw new MemoReadError(404, 'memo_media_not_found');
  const base = legacy ? BASE_UPLOAD_DIR : privateRoot;
  const dir = path.join(base, tenant);
  if (create) await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  // Accept a symlink at the deployment root, but never a symlink replacing a tenant directory.
  if (await fs.realpath(dir) !== path.join(await fs.realpath(path.dirname(base)), path.basename(base), tenant))
    throw new MemoReadError(404, 'memo_media_not_found');
  return dir;
}

export async function storeMemoFiles(tenant: string, files: ReturnType<typeof prepareMemoFiles>) {
  if (!files.length) return;
  const dir = await directory(tenant, false, true);
  for (const { buffer, entry } of files) {
    const temp = path.join(dir, '.tmp-' + randomUUID());
    const target = path.join(dir, entry.content.key);
    try {
      const handle = await fs.open(temp, 'wx', 0o600);
      try { await handle.writeFile(buffer); await handle.sync(); } finally { await handle.close(); }
      await fs.rename(temp, target);
    } finally { await fs.rm(temp, { force: true }); }
  }
}

export async function collectMemoOrphans(tenant: string, db: Sequelize, tx: Transaction) {
  if ((scans.get(tenant) ?? 0) > Date.now() - 3600_000) return;
  scans.set(tenant, Date.now());
  const dir = await directory(tenant, false);
  let checked = 0;
  for await (const file of await fs.opendir(dir)) {
    const command = keyPattern.exec(file.name)?.[1];
    if (!file.isFile() || (!command && !/^\.tmp-[0-9a-f-]{36}$/.test(file.name))) continue;
    const target = path.join(dir, file.name);
    if ((await fs.stat(target)).mtimeMs > Date.now() - 86400_000) continue;
    if (command) {
      const [lock] = await db.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_xact_lock(hashtextextended($command::text,0)) AS locked',
        { bind: { command }, type: QueryTypes.SELECT, transaction: tx },
      );
      if (!lock.locked) continue;
      const [state] = await db.query<{ committed: boolean }>(
        `SELECT EXISTS (SELECT FROM public.tk_memo_commands WHERE command_id=$command::uuid
            AND payload->'attachments' @> jsonb_build_array(jsonb_build_object('content',
              jsonb_build_object('key',$key::text)))) AS committed`,
        { bind: { command, key: file.name }, type: QueryTypes.SELECT, transaction: tx },
      );
      if (state.committed) continue;
    }
    await fs.rm(target, { force: true });
    if (++checked >= 100) break;
  }
}

export async function openMemoFile(tenant: string, attachment: MemoAttachment) {
  try {
    const file = await fs.open(path.join(await directory(tenant, attachment.legacy), attachment.key),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > (attachment.legacy ? 50 * 1024 * 1024 : fileLimit))
        throw new Error('invalid_file');
      const header = Buffer.alloc(Math.min(stat.size, 512));
      await file.read(header, 0, header.length, 0);
      const mime = detect(header, attachment.name);
      return { size: stat.size, mime: mime && inline.has(mime) ? mime : 'application/octet-stream',
        stream: file.createReadStream({ start: 0 }) };
    } catch (error) { await file.close(); throw error; }
  } catch { throw new MemoReadError(404, 'memo_media_not_found'); }
}
