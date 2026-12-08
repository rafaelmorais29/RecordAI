import { BACKUP_LIMIT, MEDIA_PREFIX, newId, type Attachment } from './diary';

const urls = new Map<string, string>();
let database: Promise<IDBDatabase> | undefined;

function db() {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('recordai', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('media');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => { database = undefined; throw error; });
  }
  return database;
}

async function storage<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await db();
  return new Promise<T>((resolve, reject) => {
    const tx = database.transaction('media', mode);
    const request = run(tx.objectStore('media'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || new Error('O navegador interrompeu a gravação.'));
  });
}

export function stagePlayback(file: Attachment) {
  return { uri: mediaUri(file.uri), dispose: () => {} };
}

export function mediaUri(uri: string) {
  return uri.startsWith(MEDIA_PREFIX) ? urls.get(uri) || '' : uri;
}

async function localBlob(uri: string) {
  if (uri.startsWith(MEDIA_PREFIX)) {
    const blob: Blob | undefined = await storage('readonly', store => store.get(uri));
    if (blob) return blob;
  } else if (/^(blob:|data:)/.test(uri)) {
    const response = await fetch(uri);
    if (response.ok) return response.blob();
  }
  throw new Error('Um arquivo não está mais disponível neste navegador.');
}

export async function keepMedia(uri: string, attachment?: Attachment, account: string = 'legacy') {
  if (uri.startsWith(`${MEDIA_PREFIX}${account}--`)) return uri;
  if (uri.startsWith(MEDIA_PREFIX)) throw new Error('Este arquivo pertence a outro espaço.');
  const blob = await localBlob(uri);
  const mimeType = attachment?.mimeType;
  const stored = !blob.type && mimeType ? blob.slice(0, blob.size, mimeType) : blob;
  const key = `${MEDIA_PREFIX}${account}--${newId()}`;
  await storage('readwrite', store => store.add(stored, key));
  urls.set(key, URL.createObjectURL(stored));
  return key;
}

export async function hydrateMedia(refs: Set<string>) {
  await Promise.all([...refs].filter(key => key.startsWith(MEDIA_PREFIX) && !urls.has(key)).map(async key => {
    const blob: Blob | undefined = await storage('readonly', store => store.get(key));
    if (blob) urls.set(key, URL.createObjectURL(blob));
  }));
}

export async function pruneMedia(refs: Set<string>, account: string) {
  for (const key of await storage('readonly', store => store.getAllKeys())) {
    if (typeof key !== 'string' || !key.startsWith(`${MEDIA_PREFIX}${account}--`) || refs.has(key)) continue;
    await storage('readwrite', store => store.delete(key));
    const url = urls.get(key);
    if (url) URL.revokeObjectURL(url);
    urls.delete(key);
  }
}

export async function readBase64(uri: string, maxBytes = BACKUP_LIMIT) {
  const blob = await localBlob(uri);
  if (!blob.size || blob.size > maxBytes) throw new Error('O arquivo está vazio ou excede o limite deste recurso.');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(blob);
  });
}

export async function readBackupFile(uri: string, file?: File) {
  const blob = file || await localBlob(uri);
  if (!blob.size || blob.size > BACKUP_LIMIT) throw new Error('Selecione um backup de até 48 MiB.');
  return blob.text();
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function saveBackupFile(contents: string, filename: string) {
  download(new Blob([contents], { type: 'application/json' }), filename);
}

export async function openAttachment(file: Attachment) {
  download(await localBlob(file.uri), file.name || 'Anexo-RecordAI');
}
