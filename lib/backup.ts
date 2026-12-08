import {
  BACKUP_LIMIT, decodeDiary, mediaReferences, mapMedia, newId, recordObject,
  type Album, type Attachment, type Diary,
} from './diary';

const BACKUP_FORMAT = 'recordai-backup';
const validMime = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i;
const checksumTable = Array.from({ length: 256 }, (_, index) => {
  let entry = index;
  for (let bit = 0; bit < 8; bit += 1) entry = entry & 1 ? (entry >>> 1) ^ 0xedb88320 : entry >>> 1;
  return entry;
});

function checksum(base64: string) {
  let state = -1;
  for (let index = 0; index < base64.length; index += 1) {
    state = (state >>> 8) ^ checksumTable[(state ^ base64.charCodeAt(index)) & 0xff];
  }
  return ((state ^ -1) >>> 0).toString(16).padStart(8, '0');
}

export function attachmentMime(file?: Attachment) {
  if (file?.mimeType && validMime.test(file.mimeType)) return file.mimeType.toLowerCase();
  return file ? {
    image: 'image/jpeg', video: 'video/mp4', audio: 'audio/mp4', document: 'application/octet-stream',
  }[file.type] : 'application/octet-stream';
}

export async function encodeBackup(diary: Diary, read: (uri: string, limit: number) => Promise<string>) {
  const items: Record<string, { mime: string; data: string; checksum: string }> = {};
  const refs = new Map<string, string>();
  let remaining = BACKUP_LIMIT;
  const portableDiary = await mapMedia(diary, async (uri, attachment) => {
    const existing = refs.get(uri);
    if (existing) return existing;
    const id = `asset-${refs.size + 1}`;
    let data: string;
    try {
      data = await read(uri, Math.floor(remaining * 0.75));
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Falha ao ler o arquivo.';
      throw new Error(attachment?.name ? `${attachment.name} — ${reason}` : reason);
    }
    remaining -= data.length;
    if (remaining <= 0) throw new Error('O backup excede o limite de 48 MiB.');
    refs.set(uri, id);
    items[id] = { mime: attachmentMime(attachment), data, checksum: checksum(data) };
    return id;
  });
  const contents = JSON.stringify({ format: BACKUP_FORMAT, version: 1, diary: portableDiary, items });
  if (contents.length > BACKUP_LIMIT) throw new Error('O backup excede o limite de 48 MiB.');
  return contents;
}

export async function decodeBackup(contents: string, write: (uri: string, attachment?: Attachment) => Promise<string>) {
  if (contents.length > BACKUP_LIMIT) throw new Error('O backup excede o limite de 48 MiB.');
  const raw = recordObject(JSON.parse(contents));
  const assets = recordObject(raw?.items);
  if (raw?.format !== BACKUP_FORMAT || raw.version !== 1 || !assets) {
    throw new Error('Selecione um arquivo de backup RecordAI compatível.');
  }
  const diary = decodeDiary(raw.diary, Date.now(), true);
  for (const key of mediaReferences(diary)) {
    const item = recordObject(assets[key]);
    if (!/^asset-\d+$/.test(key) || typeof item?.mime !== 'string' || !validMime.test(item.mime) ||
      typeof item.data !== 'string' || item.data.length < 4 || item.data.length % 4 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(item.data)) {
      throw new Error('O backup contém um anexo ausente ou inválido.');
    }
    if (item.checksum !== undefined && item.checksum !== checksum(item.data)) {
      throw new Error('O backup contém um anexo corrompido.');
    }
  }
  const restored = new Map<string, string>();
  return mapMedia(diary, async (uri, attachment) => {
    const existing = restored.get(uri);
    if (existing) return existing;
    const item = assets[uri] as { mime: string; data: string };
    const result = await write(`data:${item.mime};base64,${item.data}`, attachment);
    restored.set(uri, result);
    return result;
  });
}

export function mergeBackup(current: Diary, imported: Diary): Diary {
  const empty = !Object.keys(current.memories).length && !current.albums.length && !current.people.length &&
    current.profile.nome === 'Usuário' && !current.profile.bio && !current.profile.foto;
  const memories = { ...current.memories };
  const ids = new Map<string, string>();
  for (const [id, memory] of Object.entries(imported.memories)) {
    let target = id;
    while (Object.hasOwn(memories, target)) target = newId();
    ids.set(id, target);
    memories[target] = memory;
  }
  const usedAlbums = new Set(current.albums.map(album => album.id));
  const albums: Album[] = [...current.albums];
  for (const album of imported.albums) {
    let id = album.id;
    while (usedAlbums.has(id)) id = newId();
    usedAlbums.add(id);
    albums.push({ ...album, id, memoryIds: album.memoryIds.flatMap(key => ids.get(key) ?? []) });
  }
  const people = [...current.people];
  const personIds = new Set(people.map(person => person.id));
  for (const person of imported.people) {
    let id = person.id;
    while (personIds.has(id)) id = newId();
    personIds.add(id);
    people.push({ ...person, id });
  }
  return { ...(empty ? imported : current), memories, albums, people };
}
