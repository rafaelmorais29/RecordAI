import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { decodeDiary, emptyDiary, expireMemories, mediaReferences, type Diary } from './diary';
import { hydrateMedia, pruneMedia } from './media';

let queue: Promise<unknown> = Promise.resolve();

export const diaryKey = (account: string) => `@recordai/diary-v3/${account}`;

function serialize<T>(account: string, operation: () => Promise<T>) {
  const run = () => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.locks) {
      return navigator.locks.request(diaryKey(account), operation) as Promise<T>;
    }
    return operation();
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

async function read(account: string) {
  const existing = await AsyncStorage.getItem(diaryKey(account));
  return existing ? decodeDiary(JSON.parse(existing)) : emptyDiary;
}

async function clean(diary: Diary, account: string) {
  try {
    if (Platform.OS !== 'web' || (typeof navigator !== 'undefined' && navigator.locks)) {
      await pruneMedia(mediaReferences(diary), account);
    }
    return null;
  } catch {
    return 'A limpeza dos arquivos pendentes falhou. O RecordAI tentará novamente ao abrir.';
  }
}

export async function updateDiary(account: string, change: (diary: Diary) => Diary | Promise<Diary> = diary => diary) {
  return serialize(account, async () => {
    const diary = await read(account);
    let committed = diary;
    try {
      const current = expireMemories(await change(expireMemories(diary)));
      if (current !== diary) await AsyncStorage.setItem(diaryKey(account), JSON.stringify(current));
      committed = current;
    } catch (error) {
      await clean(committed, account);
      throw error;
    }
    const warning = await clean(committed, account);
    try {
      await hydrateMedia(mediaReferences(committed));
    } catch {
      return { diary: committed, warning: 'Algumas mídias não puderam ser carregadas. Os dados do diário foram preservados.' };
    }
    return { diary: committed, warning };
  });
}

export function withDiary<T>(account: string, operation: (diary: Diary) => Promise<T>) {
  return serialize(account, async () => operation(expireMemories(await read(account))));
}
