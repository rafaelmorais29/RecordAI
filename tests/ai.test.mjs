import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

import { makeAiServer } from '../scripts/ai-server.mjs';

test('a ponte de IA exige autenticação, limita solicitações e devolve apenas referências fornecidas', async t => {
  const token = 'random-token-used-only-by-the-test';
  let upstreamCalls = 0;
  const server = makeAiServer({
    key: 'server-only-key',
    model: 'fake-gemini-test-model',
    token,
    dailyLimit: 1,
    fetchImpl: async (url, options) => {
      upstreamCalls += 1;
      assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com');
      assert.equal(options.headers['x-goog-api-key'], 'server-only-key');
      assert.match(options.body, /meu diário/);
      const text = JSON.stringify({ citations: [
        { id: 'known', excerpt: 'Memória de teste' },
        { id: 'absent', excerpt: 'Memória de teste' },
        { id: 'known', excerpt: 'Nome inventado' },
        { id: 'known', excerpt: 'Memória de teste' },
      ] });
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const send = (body, auth = token, extra = {}) => fetch(`http://127.0.0.1:${server.address().port}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}`, ...extra },
    body: JSON.stringify(body),
  });
  const sample = { prompt: 'O que há no meu diário?', memories: [{ id: 'known', titulo: 'Memória de teste' }] };
  assert.equal((await send(sample, 'bad-token')).status, 401);
  assert.equal((await send(sample, token, { Origin: 'https://unauthorized.example' })).status, 403);
  assert.equal((await send({ prompt: '', memories: [] })).status, 400);
  assert.equal(upstreamCalls, 0);
  const response = await send(sample);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { citations: [{ id: 'known', excerpt: 'Memória de teste' }] });
  assert.equal((await send(sample)).status, 429);
  assert.equal(upstreamCalls, 1);
});

test('a análise envia mídia suportada e devolve campos editáveis no formato esperado', async t => {
  const token = 'temporary-key-for-provider-contract-test';
  let calls = 0;
  const server = makeAiServer({
    key: 'test-only', token, model: 'test-model',
    fetchImpl: async (_url, options) => {
      calls++;
      const request = JSON.parse(options.body);
      assert.deepEqual(request.contents[0].parts[0], { inlineData: { mimeType: 'image/jpeg', data: 'YWJjZA==' } });
      assert.ok(request.generationConfig.responseSchema.required.includes('category'));
      const text = JSON.stringify({ title: 'Foto de teste', description: 'Uma mesa visível.', tags: ['mesa'], category: 'Cotidiano' });
      return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const send = mimeType => fetch(`http://127.0.0.1:${server.address().port}/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ mimeType, data: 'YWJjZA==' }),
  });
  assert.equal((await send('application/pdf')).status, 400);
  assert.equal(calls, 0);
  const response = await send('image/jpeg');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { title: 'Foto de teste', description: 'Uma mesa visível.', tags: ['mesa'], category: 'Cotidiano' });
});
