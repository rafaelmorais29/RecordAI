import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { emptyDiary, type Diary } from '../lib/diary';
import { diaryKey, updateDiary } from '../lib/diary-store';

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Tente novamente.';
}

export function useDiary(account: string) {
  const [diary, setDiary] = useState(emptyDiary);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef(false);

  const run = useCallback(async (work: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice('');
    try {
      await work();
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);

  const commit = useCallback(async (change?: (diary: Diary) => Diary | Promise<Diary>) => {
    const result = await updateDiary(account, change);
    setDiary(result.diary);
    setReady(true);
    if (result.warning) setNotice(result.warning);
  }, [account]);

  const reload = useCallback(() => { void run(() => commit()); }, [run, commit]);

  useEffect(() => {
    reload();
    const interval = setInterval(reload, 60 * 60 * 1000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') reload(); });
    const sync = (event: StorageEvent) => { if (event.key === diaryKey(account)) reload(); };
    if (Platform.OS === 'web') window.addEventListener('storage', sync);
    return () => {
      clearInterval(interval);
      listener.remove();
      if (Platform.OS === 'web') window.removeEventListener('storage', sync);
    };
  }, [account, reload]);

  return { diary, ready, busy, notice, setNotice, commit, run, reload };
}
