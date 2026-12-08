import { Directory, File as LocalFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { BACKUP_LIMIT, MEDIA_PREFIX, newId, type Attachment } from './diary';

const directory = () => new Directory(Paths.document, 'recordai-media');
const validName = (name: string) => /^[a-z0-9-]+\.[a-z0-9]{1,12}$/.test(name);

export function mediaUri(uri: string) {
  if (!uri.startsWith(MEDIA_PREFIX)) return uri;
  const name = uri.slice(MEDIA_PREFIX.length);
  return validName(name) ? new LocalFile(directory(), name).uri : '';
}

function extension(file: Attachment) {
  const suffix = (file.name ?? file.uri).split(/[?#]/)[0].match(/\.([a-zA-Z0-9]{1,12})$/)?.[1];
  return (suffix || { image: 'jpg', video: 'mp4', audio: 'm4a', document: 'bin' }[file.type]).toLowerCase();
}

export function stagePlayback(file: Attachment) {
  const inline = /^data:(audio|video)\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(file.uri);
  if (!inline) throw new Error('O formato desta mídia não pôde ser reproduzido.');
  const mimeExtension = { quicktime: 'mov', 'x-m4a': 'm4a', ogg: 'ogg', webm: 'webm', mp4: 'mp4', mpeg: 'mp3' }[inline[2]];
  const local = new LocalFile(Paths.cache, `recordai-preview-${newId()}.${mimeExtension || extension(file)}`);
  const dispose = () => { if (local.exists) local.delete(); };
  try {
    local.create();
    local.write(inline[3], { encoding: 'base64' });
    return { uri: local.uri, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export async function keepMedia(uri: string, attachment?: Attachment, account: string = 'legacy') {
  if (uri.startsWith(`${MEDIA_PREFIX}${account}--`)) return uri;
  if (uri.startsWith(MEDIA_PREFIX)) throw new Error('Este arquivo pertence a outro espaço.');
  const file = attachment ?? { uri, type: 'document' };
  const folder = directory();
  folder.create({ idempotent: true, intermediates: true });
  const name = `${account}--${newId()}.${extension(file)}`;
  const destination = new LocalFile(folder, name);
  const inline = uri.match(/^data:[a-zA-Z0-9.+/-]+;base64,([A-Za-z0-9+/=]+)$/);
  if (inline) {
    destination.create();
    destination.write(inline[1], { encoding: 'base64' });
  } else {
    if (!/^(file|content):\/\//.test(uri)) throw new Error('Este arquivo local não está disponível.');
    await new LocalFile(uri).copy(destination);
  }
  return MEDIA_PREFIX + name;
}

export async function hydrateMedia(_refs: Set<string>) {
  // O caminho é resolvido a partir do diretório atual do aplicativo.
}

export async function pruneMedia(refs: Set<string>, account: string) {
  const folder = directory();
  if (!folder.exists) return;
  for (const file of folder.list()) {
    if (file instanceof LocalFile && file.name.startsWith(`${account}--`) && validName(file.name) && !refs.has(MEDIA_PREFIX + file.name)) file.delete();
  }
}

export async function readBase64(uri: string, maxBytes = BACKUP_LIMIT) {
  const path = mediaUri(uri);
  if (!/^(file|content):\/\//.test(path)) throw new Error('Este arquivo local não está disponível.');
  const file = new LocalFile(path);
  if (!file.exists || !file.size) throw new Error('Um arquivo não está mais disponível neste dispositivo.');
  if (file.size > maxBytes) throw new Error('O arquivo excede o limite deste recurso.');
  return file.base64();
}

export async function readBackupFile(uri: string, _file?: unknown) {
  const file = new LocalFile(uri);
  const pickerDirectory = new Directory(Paths.cache, 'DocumentPicker').uri.replace(/\/$/, '') + '/';
  try {
    if (!file.exists || !file.size || file.size > BACKUP_LIMIT) throw new Error('Selecione um backup de até 48 MiB.');
    return await file.text();
  } finally {
    if (file.uri.startsWith(pickerDirectory) && file.exists) file.delete();
  }
}

export async function saveBackupFile(contents: string, filename: string) {
  if (!await Sharing.isAvailableAsync()) throw new Error('O compartilhamento de arquivos não está disponível.');
  const file = new LocalFile(Paths.cache, filename);
  file.create({ overwrite: true });
  try {
    file.write(contents);
    await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Salvar backup RecordAI' });
  } finally {
    file.delete();
  }
}

export async function openAttachment(file: Attachment) {
  if (!await Sharing.isAvailableAsync()) throw new Error('O compartilhamento de arquivos não está disponível.');
  await Sharing.shareAsync(mediaUri(file.uri), { mimeType: file.mimeType, dialogTitle: file.name || 'Abrir anexo' });
}
