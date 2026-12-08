import { attachmentMime } from './backup';
import { recordObject, richText, visibleIds, type Attachment, type Memories } from './diary';
import { readBase64 } from './media';

export const aiEndpoint = process.env.EXPO_PUBLIC_RECORDAI_AI_URL?.trim().replace(/\/$/, '');
export type Suggestion = { title: string; description: string; tags: string[]; category: string };
export type AiAnswer = { citations: { id: string; excerpt: string }[] };

async function request(path: string, token: string, body: unknown) {
  if (!aiEndpoint || !token.trim()) throw new Error('Configure o acesso ao servidor de IA nos ajustes.');
  const url = new URL(aiEndpoint);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Use um endereço HTTPS para enviar suas memórias.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 48_000);
  try {
    const response = await fetch(`${aiEndpoint}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.trim()}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const message = response.status === 401 ? 'O código de acesso à IA foi recusado.'
        : response.status === 429 ? 'O limite de uso da IA foi atingido. Tente mais tarde.'
        : 'O servidor de IA não conseguiu concluir a solicitação.';
      throw new Error(message);
    }
    const result = recordObject(await response.json());
    if (!result) throw new Error('O servidor de IA retornou um formato inválido.');
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeAttachment(file: Attachment, token: string): Promise<Suggestion> {
  const mimeType = attachmentMime(file);
  const data = await readBase64(file.uri, 10 * 1024 * 1024);
  const result = await request('analyze', token, { mimeType, data });
  if (typeof result.description !== 'string' || !result.description.trim()) throw new Error('Nenhuma descrição foi gerada.');
  return {
    title: typeof result.title === 'string' ? result.title.slice(0, 140) : '',
    description: result.description.slice(0, 12000),
    tags: Array.isArray(result.tags) ? result.tags.filter((item): item is string => typeof item === 'string').slice(0, 8) : [],
    category: typeof result.category === 'string' ? result.category.slice(0, 80) : '',
  };
}

export function candidatesFor(memories: Memories, prompt: string) {
  const terms = richText(prompt).match(/[a-z0-9]{4,}/g) || [];
  return visibleIds(memories).map(id => {
    const memory = memories[id];
    const searchable = richText([
      memory.date, memory.titulo, memory.localizacao, memory.descricao, ...memory.pessoas, ...memory.etiquetas,
      memory.categoria, memory.humor,
    ].join(' '));
    return { id, score: terms.filter(term => searchable.includes(term)).length };
  }).sort((a, b) => b.score - a.score).slice(0, 20).map(({ id }) => {
    const { date, time, titulo, descricao, localizacao, pessoas, etiquetas, categoria, humor, arquivos } = memories[id];
    return {
      id, date, time, titulo, descricao: descricao.slice(0, 1600), localizacao, pessoas, etiquetas,
      categoria, humor, midias: arquivos.map(file => file.type),
    };
  });
}

export async function askDiary(prompt: string, candidates: ReturnType<typeof candidatesFor>, token: string): Promise<AiAnswer> {
  if (!candidates.length) return { citations: [] };
  const result = await request('ask', token, { prompt, memories: candidates });
  const known = new Map(candidates.map(item => [item.id, item]));
  const citations = Array.isArray(result.citations) ? result.citations.slice(0, 6).flatMap(value => {
    const citation = recordObject(value);
    if (typeof citation?.id !== 'string' || typeof citation.excerpt !== 'string' || !citation.excerpt || citation.excerpt.length > 500) return [];
    const candidate = known.get(citation.id);
    if (!candidate) return [];
    const fields = [
      candidate.date, candidate.time, candidate.titulo, candidate.descricao, candidate.localizacao, candidate.categoria,
      candidate.humor, ...candidate.pessoas, ...candidate.etiquetas,
    ];
    const { id, excerpt } = citation;
    return fields.some(field => field.includes(excerpt)) ? [{ id, excerpt }] : [];
  }) : [];
  return { citations };
}
