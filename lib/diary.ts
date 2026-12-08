export type Attachment = {
  uri: string;
  type: 'image' | 'video' | 'audio' | 'document';
  name?: string;
  mimeType?: string;
};

export type Memory = {
  date: string;
  time: string;
  titulo: string;
  descricao: string;
  localizacao: string;
  pessoas: string[];
  etiquetas: string[];
  categoria: string;
  humor: string;
  arquivos: Attachment[];
  favorito: boolean;
  deletada: boolean;
  deletedAt?: number;
};

export type Memories = Record<string, Memory>;
export type Album = { id: string; title: string; memoryIds: string[] };
export type PersonProfile = {
  id: string;
  name: string;
  notes: string;
  accountId?: string;
  consentAt?: number;
  photos: Attachment[];
};
export type Diary = {
  memories: Memories;
  albums: Album[];
  people: PersonProfile[];
  profile: { nome: string; bio: string; foto: string | null };
  theme: { primary: string; dark: boolean | null };
};

export const DAY_MS = 86_400_000;
export const RETENTION_MS = 30 * DAY_MS;
export const MAX_ATTACHMENTS = 20;
export const BACKUP_LIMIT = 48 * 1024 * 1024;
export const MEDIA_PREFIX = 'recordai-media:';

export const emptyDiary: Diary = {
  memories: {},
  albums: [],
  people: [],
  profile: { nome: 'Usuário', bio: '', foto: null },
  theme: { primary: '#AD3125', dark: null },
};

export function localDay(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function monthLabel(date: Date) {
  const label = date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toLocaleUpperCase('pt-BR') + label.slice(1);
}

export function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function blankMemory(date: string): Memory {
  return {
    date, time: '', titulo: '', descricao: '', localizacao: '', pessoas: [],
    etiquetas: [], categoria: '', humor: '', arquivos: [], favorito: false, deletada: false,
  };
}

export const richText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
export const splitLabels = (value: string) => [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
export const recordObject = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const string = (value: unknown) => typeof value === 'string' ? value : '';
const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const safeId = (id: string) => /^[a-zA-Z0-9-]{1,80}$/.test(id) && !Object.hasOwn(Object.prototype, id);

function decodeAttachment(value: unknown) {
  const media = recordObject(value);
  const uri = string(media?.uri);
  const type = media?.type;
  if (!media || !uri || (type !== 'video' && type !== 'image' && type !== 'audio' && type !== 'document')) return;
  const file: Attachment = {
    uri, type, name: string(media.name) || string(media.fileName) || undefined, mimeType: string(media.mimeType) || undefined,
  };
  return file;
}

export function decodeMemories(value: unknown, now = Date.now(), strict = false): Memories {
  const entries = recordObject(value);
  if (!entries) throw new Error('O índice de memórias é inválido.');

  const result: Memories = {};
  for (const [id, item] of Object.entries(entries)) {
    const raw = recordObject(item);
    const date = string(raw?.date) || id;
    if (!safeId(id) || !raw || !validDay(date)) throw new Error('Há uma memória com identificação ou data inválida.');
    const arquivos: Attachment[] = [];
    const source = raw.arquivos ?? [];
    if (!Array.isArray(source)) throw new Error('A lista de anexos é inválida.');
    for (const asset of source) {
      const file = decodeAttachment(asset);
      if (!file) {
        if (strict) throw new Error('O backup contém um anexo inválido.');
        continue;
      }
      arquivos.push(file);
    }
    const deletada = raw.deletada === true;
    const deletedAt = typeof raw.deletedAt === 'number' && Number.isFinite(raw.deletedAt) && raw.deletedAt > 0
      ? Math.min(raw.deletedAt, now) : now;
    result[id] = {
      date, time: string(raw.time), titulo: string(raw.titulo), descricao: string(raw.descricao),
      localizacao: string(raw.localizacao), pessoas: strings(raw.pessoas), etiquetas: strings(raw.etiquetas),
      categoria: string(raw.categoria), humor: string(raw.humor), arquivos,
      favorito: raw.favorito === true, deletada, deletedAt: deletada ? deletedAt : undefined,
    };
  }
  return result;
}

export function decodeDiary(value: unknown, now = Date.now(), strict = false): Diary {
  const raw = recordObject(value);
  if (!raw) throw new Error('O diário é inválido.');
  const memories = decodeMemories(raw.memories, now, strict);
  const profile = recordObject(raw.profile);
  const theme = recordObject(raw.theme);
  const albumIds = new Set<string>();
  const albums: Album[] = [];
  const people: PersonProfile[] = [];
  if (Array.isArray(raw.albums)) {
    for (const item of raw.albums) {
      const album = recordObject(item);
      const id = string(album?.id);
      const title = string(album?.title).trim();
      if (!safeId(id) || !title || albumIds.has(id)) continue;
      albumIds.add(id);
      albums.push({ id, title, memoryIds: [...new Set(strings(album?.memoryIds))].filter(key => Object.hasOwn(memories, key)) });
    }
  }
  if (Array.isArray(raw.people)) {
    const ids = new Set<string>();
    for (const entry of raw.people) {
      const item = recordObject(entry);
      const id = string(item?.id);
      const name = string(item?.name).trim();
      if (!item || !safeId(id) || !name || ids.has(id)) continue;
      ids.add(id);
      const accountId = string(item.accountId) || undefined;
      const consentAt = typeof item.consentAt === 'number' && Number.isFinite(item.consentAt) && item.consentAt > 0 ? Math.min(item.consentAt, now) : undefined;
      const photos: Attachment[] = [];
      if (consentAt && Array.isArray(item.photos)) {
        for (const value of item.photos.slice(0, 8)) {
          const photo = decodeAttachment(value);
          if (photo?.type === 'image') photos.push(photo);
          else if (strict) throw new Error('O backup contém um retrato inválido.');
        }
      }
      people.push({ id, name, notes: string(item.notes), accountId, consentAt, photos });
    }
  }
  return {
    memories, albums, people,
    profile: { nome: string(profile?.nome) || emptyDiary.profile.nome, bio: string(profile?.bio), foto: string(profile?.foto) || null },
    theme: {
      primary: /^#[\da-f]{6}$/i.test(string(theme?.primary)) ? string(theme?.primary) : emptyDiary.theme.primary,
      dark: typeof theme?.dark === 'boolean' ? theme.dark : null,
    },
  };
}

export function visibleIds(memories: Memories) {
  return Object.keys(memories)
    .filter(id => !memories[id].deletada)
    .sort((a, b) => memories[b].date.localeCompare(memories[a].date) || memories[b].time.localeCompare(memories[a].time) || b.localeCompare(a));
}

export function removeMemories(diary: Diary, ids: string[]): Diary {
  const removed = new Set(ids);
  const memories = Object.fromEntries(Object.entries(diary.memories).filter(([id]) => !removed.has(id)));
  return { ...diary, memories, albums: diary.albums.map(album => ({ ...album, memoryIds: album.memoryIds.filter(id => !removed.has(id)) })) };
}

export function expireMemories(diary: Diary, now = Date.now()) {
  const expired = Object.keys(diary.memories).filter(id => {
    const memory = diary.memories[id];
    return memory.deletada && memory.deletedAt !== undefined && now - memory.deletedAt >= RETENTION_MS;
  });
  return expired.length ? removeMemories(diary, expired) : diary;
}

export type Filters = { query: string; from: string; to: string; type: Attachment['type'] | ''; favorite?: boolean };

export function matches(memory: Memory, filters: Filters) {
  if (memory.deletada || (filters.from && memory.date < filters.from) || (filters.to && memory.date > filters.to)) return false;
  if (filters.favorite && !memory.favorito) return false;
  if (filters.type && !memory.arquivos.some(file => file.type === filters.type)) return false;
  const fields = richText([
    memory.date, memory.time, memory.titulo, memory.descricao, memory.localizacao, memory.humor,
    memory.categoria, ...memory.pessoas, ...memory.etiquetas,
  ].join(' '));
  return richText(filters.query).trim().split(/\s+/).every(word => fields.includes(word));
}

export function relatedIds(memories: Memories, memory: Memory, currentId: string) {
  const values = (item: Memory) => new Set([item.localizacao, item.categoria, ...item.pessoas, ...item.etiquetas].filter(Boolean).map(richText));
  const references = values(memory);
  return visibleIds(memories).flatMap(id => {
    if (id === currentId) return [];
    const candidate = memories[id];
    const score = [...values(candidate)].filter(value => references.has(value)).length * 2 + Number(candidate.date === memory.date);
    return score > 0 ? [{ id, score }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 4).map(item => item.id);
}

export function mediaReferences(diary: Diary) {
  const uris = new Set(Object.values(diary.memories).flatMap(memory => memory.arquivos.map(file => file.uri)));
  for (const person of diary.people) for (const photo of person.photos) uris.add(photo.uri);
  if (diary.profile.foto) uris.add(diary.profile.foto);
  return uris;
}

export async function mapMedia(diary: Diary, mapper: (uri: string, attachment?: Attachment) => Promise<string>): Promise<Diary> {
  const memories: Memories = {};
  for (const [id, memory] of Object.entries(diary.memories)) {
    const arquivos: Attachment[] = [];
    for (const file of memory.arquivos) arquivos.push({ ...file, uri: await mapper(file.uri, file) });
    memories[id] = { ...memory, arquivos };
  }
  const people: PersonProfile[] = [];
  for (const person of diary.people) {
    const photos: Attachment[] = [];
    for (const photo of person.photos) photos.push({ ...photo, uri: await mapper(photo.uri, photo) });
    people.push({ ...person, photos });
  }
  const foto = diary.profile.foto ? await mapper(diary.profile.foto, { uri: diary.profile.foto, type: 'image' }) : null;
  return { ...diary, memories, people, profile: { ...diary.profile, foto } };
}
