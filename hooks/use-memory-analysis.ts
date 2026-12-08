import { useEffect, useRef, useState } from 'react';

import type { Suggestion } from '../lib/diary-ai';
import type { Attachment } from '../lib/diary';
import { errorText } from './use-diary';

export type Analysis = { status: 'waiting' | 'running' } | { status: 'failed'; message: string } | { status: 'ready'; value: Suggestion };

export function useMemoryAnalysis() {
  const [jobs, setJobs] = useState<Record<string, Record<string, Analysis>>>({});
  const aliases = useRef(new Map<string, Map<string, string>>());
  const active = useRef(new Map<string, object>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(false);

  useEffect(() => {
    const handles = active.current;
    mounted.current = true;
    return () => { mounted.current = false; handles.clear(); };
  }, []);

  function resolve(id: string, uri: string) {
    return aliases.current.get(id)?.get(uri) || uri;
  }

  function enqueue(id: string, file: Attachment, analyze: (file: Attachment) => Promise<Suggestion>) {
    const key = JSON.stringify([id, file.uri]);
    if (active.current.has(key)) return;
    const handle = {};
    active.current.set(key, handle);
    const valid = () => mounted.current && active.current.get(key) === handle;
    const update = (value: Analysis) => setJobs(current => ({
      ...current, [id]: { ...current[id], [resolve(id, file.uri)]: value },
    }));
    update({ status: 'waiting' });
    queue.current = queue.current.then(async () => {
      if (!valid()) return;
      update({ status: 'running' });
      try {
        const value = await analyze(file);
        if (valid()) update({ status: 'ready', value });
      } catch (error) {
        if (valid()) update({ status: 'failed', message: errorText(error) });
      } finally {
        if (valid()) active.current.delete(key);
      }
    });
  }

  function remap(id: string, original: Attachment[], saved: Attachment[]) {
    const pairs = new Map(original.map((file, index) => [file.uri, saved[index].uri]));
    const previous = aliases.current.get(id) || new Map<string, string>();
    for (const [raw, staged] of previous) if (pairs.has(staged)) previous.set(raw, pairs.get(staged)!);
    aliases.current.set(id, new Map([...previous, ...pairs]));
    setJobs(current => ({ ...current, [id]: Object.fromEntries(Object.entries(current[id] || {}).flatMap(([uri, value]) =>
      pairs.has(uri) ? [[pairs.get(uri)!, value]] : [])) }));
  }

  function forget(id: string, file?: string) {
    for (const key of active.current.keys()) {
      const [memoryId, uri] = JSON.parse(key) as [string, string];
      if (memoryId === id && (!file || resolve(id, uri) === file)) active.current.delete(key);
    }
    if (!file) aliases.current.delete(id);
    setJobs(current => ({
      ...current, [id]: file ? Object.fromEntries(Object.entries(current[id] || {}).filter(([uri]) => uri !== file)) : {},
    }));
  }

  function clear() {
    active.current.clear();
    aliases.current.clear();
    setJobs({});
  }

  return { jobs, enqueue, remap, forget, clear };
}
