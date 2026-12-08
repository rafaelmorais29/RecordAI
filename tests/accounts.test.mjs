import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';

import { createAccountServer } from '../scripts/account-server.mjs';

const origin = 'http://localhost:8081';
const password = 'senha-exclusiva-do-teste';

async function service(t, settings = {}) {
  const server = createAccountServer({ origins: [origin], ...settings });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return async (path, { method = 'GET', body, cookie, expected, requestOrigin = origin } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: {
        Origin: requestOrigin,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(expected ? { 'X-RecordAI-Account': expected } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, header: response.headers.get('set-cookie'), body: await response.json() };
  };
}

async function register(call, username) {
  const user = await call('/account/register', { method: 'POST', body: {
    name: `Pessoa ${username}`, username, email: `${username}@example.test`, password, confirmation: password, accepted: true,
  } });
  assert.equal(user.status, 200, JSON.stringify(user.body));
  assert.match(user.header, /HttpOnly; SameSite=Strict/);
  assert.ok(!Object.hasOwn(user.body, 'token'));
  return { ...user.body.user, cookie: user.header.split(';')[0] };
}

test('cadastro real, isolamento da sessão e recuperação invalidam credenciais antigas', async t => {
  let recovery;
  const call = await service(t, { sendRecovery: async (email, token) => { recovery = { email, token }; } });
  assert.equal((await call('/account/session')).status, 401);
  assert.equal((await call('/people', { requestOrigin: 'https://elsewhere.example' })).status, 403);
  const user = await register(call, 'primeira');
  assert.equal((await call('/account/session', { cookie: user.cookie })).body.user.id, user.id);
  assert.equal((await call('/account/session', { cookie: user.cookie, expected: 'conta-incorreta' })).status, 401);
  assert.equal((await call('/account/register', { method: 'POST', body: {
    name: 'Outro nome', username: 'primeira', email: 'outra@example.test', password, confirmation: password, accepted: true,
  } })).status, 409);
  assert.equal((await call('/account/login', { method: 'POST', body: { email: 'primeira@example.test', password: 'senha-incorreta-de-teste' } })).status, 401);
  assert.equal((await call('/account/recovery', { method: 'POST', body: { email: 'primeira@example.test' } })).status, 200);
  assert.ok(recovery?.token);
  assert.equal(recovery.email, 'primeira@example.test');
  const fresh = 'senha-nova-exclusiva-do-teste';
  const reset = { method: 'POST', body: { password: fresh, confirmation: fresh, code: recovery.token } };
  assert.equal((await call('/account/reset', reset)).status, 200);
  assert.equal((await call('/account/reset', reset)).status, 400);
  assert.equal((await call('/account/session', { cookie: user.cookie })).status, 401);
  const logged = await call('/account/login', { method: 'POST', body: { email: recovery.email, password: fresh } });
  assert.equal(logged.status, 200);
  const cookie = logged.header.split(';')[0];
  assert.equal((await call('/account/logout', { method: 'POST', cookie })).status, 200);
  assert.equal((await call('/account/session', { cookie })).status, 401);
});

test('memórias conjuntas e mídias obedecem a autorização, papéis e revogação', async t => {
  const call = await service(t);
  const owner = await register(call, 'criador');
  const friend = await register(call, 'convidada');
  const other = await register(call, 'terceira');
  const get = (actor, path) => call(path, { cookie: actor.cookie });
  const post = (actor, path, body) => call(path, { method: 'POST', cookie: actor.cookie, body });
  const remove = (actor, path) => call(path, { method: 'DELETE', cookie: actor.cookie });
  const archive = { format: 'recordai-backup', version: 1, diary: { memories: {
    example: { date: '2024-07-10', titulo: 'Encontro de teste', descricao: 'Registro isolado para testar a API' },
  } }, items: {} };

  const contact = await post(owner, '/people/find', { username: '@convidada' });
  assert.equal(contact.body.user.id, friend.id);
  assert.ok(!Object.hasOwn(contact.body.user, 'email'));
  assert.equal((await post(other, '/shared', { ids: [owner.id], archive })).status, 400);
  assert.equal((await post(owner, '/people/friend', { id: friend.id, action: 'invite' })).status, 200);
  assert.equal((await get(friend, '/notifications')).body.events[0].kind, 'invite');
  assert.equal((await post(friend, '/people/friend', { id: owner.id, action: 'accept' })).status, 200);
  const circle = await post(owner, '/people/circles', { name: 'Meu círculo de teste', ids: [friend.id] });
  assert.equal(circle.status, 200);
  const draft = { circle: circle.body.id, role: 'reader', archive, requestKey: 'primeiro-envio' };
  const shared = await post(owner, '/shared', draft);
  assert.equal(shared.status, 200, JSON.stringify(shared.body));
  assert.equal((await post(owner, '/shared', draft)).body.id, shared.body.id);
  const path = `/shared/${shared.body.id}`;

  assert.equal((await call(path + '/archive')).status, 401);
  assert.equal((await get(other, path + '/archive')).status, 404);
  assert.equal((await get(friend, path)).body.role, 'reader');
  assert.equal((await get(friend, path + '/archive')).body.archive.diary.memories.example.titulo, 'Encontro de teste');
  assert.equal((await post(friend, path + '/contributions', { body: 'Resposta de teste' })).status, 403);
  assert.equal((await post(friend, path + '/access', { ids: [] })).status, 403);
  assert.equal((await post(friend, path + '/appreciation', { active: true })).status, 200);
  assert.equal((await get(friend, path)).body.appreciated, true);
  assert.equal((await post(owner, path + '/access', { ids: [friend.id], role: 'contributor' })).status, 200);
  const note = await post(friend, path + '/contributions', { body: 'Minha contribuição', archive, requestKey: 'anexo-do-teste' });
  assert.equal(note.status, 200);
  const notePath = path + '/contributions/' + note.body.id;
  assert.equal((await post(owner, notePath, { body: 'Não autorizado' })).status, 403);
  assert.equal((await remove(owner, notePath)).status, 403);
  assert.equal((await remove(owner, path)).status, 409);
  assert.equal((await post(friend, notePath, { body: 'Meu texto atualizado' })).status, 200);
  assert.equal((await get(owner, path)).body.notes[0].body, 'Meu texto atualizado');
  assert.deepEqual(new Set((await get(owner, path)).body.history.map(change => change.kind)), new Set(['access', 'added', 'edited']));
  assert.equal((await get(owner, '/notifications')).body.events[0].kind, 'contribution');
  assert.equal((await post(owner, path + '/access', { ids: [] })).status, 200);
  assert.equal((await get(friend, path + '/archive')).status, 404);
  assert.equal((await get(friend, path + '/archive/' + note.body.id)).status, 404);
  assert.ok(!(await get(friend, '/notifications')).body.events.some(item => item.shareId === shared.body.id));
  assert.equal((await remove(friend, notePath)).status, 200);
  assert.equal((await get(owner, path + '/archive/' + note.body.id)).status, 404);
});

test('feed, momentos, perfis e conversas preservam o público da memória', async t => {
  const call = await service(t);
  const author = await register(call, 'autora');
  const friend = await register(call, 'amiga');
  const other = await register(call, 'vizinha');
  const get = (actor, path) => call(path, { cookie: actor.cookie });
  const post = (actor, path, body) => call(path, { method: 'POST', cookie: actor.cookie, body });
  const archive = {
    format: 'recordai-backup', version: 1,
    diary: { memories: { lunch: { date: '2024-07-10', titulo: 'Almoço de domingo', descricao: 'Na varanda',
      pessoas: ['Ana'], localizacao: 'Porto', arquivos: [{ type: 'image', uri: 'asset-0' }] } } },
    items: { 'asset-0': { mime: 'image/png', data: 'YXRlc3Rl' } },
  };
  for (const person of [friend, other]) {
    assert.equal((await post(author, '/people/friend', { id: person.id, action: 'invite' })).status, 200);
    assert.equal((await post(person, '/people/friend', { id: author.id, action: 'accept' })).status, 200);
  }
  const edit = await post(author, '/social/profile', { name: 'Ana Ventura', bio: 'Retratos da varanda', avatar: null });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.deepEqual((await get(friend, '/social/people?q=Ventura')).body.people.map(person => person.id), [author.id]);
  assert.equal((await get(other, `/social/profile/${friend.id}`)).status, 404);
  const memory = await post(author, '/shared', { ids: [friend.id], archive, album: 'Em casa' });
  assert.equal(memory.status, 200, JSON.stringify(memory.body));
  const memoryId = memory.body.id;
  const feed = await get(friend, '/social/feed?q=varanda');
  assert.equal(feed.status, 200, JSON.stringify(feed.body));
  assert.equal(feed.body.items[0].album, 'Em casa');
  assert.deepEqual(feed.body.items[0].tags, ['Ana']);
  assert.deepEqual((await get(other, '/social/feed')).body.items, []);
  const preview = `/social/post/${memoryId}/previews?poster=1`;
  assert.equal((await get(friend, preview)).body.previews[0].uri, 'data:image/png;base64,YXRlc3Rl');
  assert.equal((await get(other, preview)).status, 404);
  assert.equal((await post(friend, `/social/post/${memoryId}/saved`, { active: true })).status, 200);
  assert.deepEqual((await get(friend, '/social/feed?mode=saved')).body.items.map(item => item.id), [memoryId]);
  assert.deepEqual((await get(other, `/social/profile/${author.id}`)).body.posts, []);
  const moment = await post(author, '/shared', { ids: [friend.id], archive, hours: 1 });
  assert.equal(moment.status, 200, JSON.stringify(moment.body));
  const momentId = moment.body.id;
  assert.deepEqual((await get(friend, '/social/feed?mode=moments')).body.items.map(item => item.id), [momentId]);
  assert.deepEqual((await get(friend, '/social/feed')).body.items.map(item => item.id), [memoryId]);
  const promote = `/social/post/${momentId}/promote`;
  assert.equal((await post(friend, promote)).status, 403);
  assert.equal((await post(author, promote)).status, 200);
  assert.deepEqual((await get(friend, '/social/feed?mode=moments')).body.items, []);
  const direct = await post(author, '/social/conversations', { ids: [friend.id] });
  assert.equal(direct.status, 200, JSON.stringify(direct.body));
  assert.equal((await post(friend, '/social/conversations', { ids: [author.id] })).body.id, direct.body.id);
  const group = await post(author, '/social/conversations', { ids: [friend.id, other.id], name: 'A mesa' });
  assert.equal(group.status, 200, JSON.stringify(group.body));
  const path = `/social/conversations/${direct.body.id}`;
  assert.equal((await get(other, path)).status, 404);
  assert.equal((await post(author, `/social/conversations/${group.body.id}`, { shareId: memoryId })).status, 403);
  const sent = await post(author, path, { shareId: memoryId, body: 'Lembra desse dia?', archive, requestKey: 'mensagem-privada' });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.equal((await get(friend, '/social/conversations')).body.threads.find(item => item.id === direct.body.id).unread, 1);
  assert.equal((await get(friend, '/social/status')).body.unread, true);
  assert.equal((await get(friend, path)).body.messages[0].shareId, memoryId);
  assert.equal((await get(friend, '/social/conversations')).body.threads.find(item => item.id === direct.body.id).unread, 0);
  assert.equal((await get(friend, '/social/status')).body.unread, false);
  assert.equal((await get(other, path + '/archive/' + sent.body.id)).status, 404);
  assert.equal((await get(friend, path + '/archive/' + sent.body.id)).status, 200);
  assert.equal((await post(author, `/shared/${memoryId}/access`, { ids: [] })).status, 200);
  assert.equal((await get(friend, path)).body.messages[0].shareId, null);
  assert.deepEqual((await get(friend, '/social/feed?mode=saved')).body.items, []);

  const expiring = await post(author, '/shared', { ids: [friend.id], archive, hours: 1 });
  assert.equal(expiring.status, 200, JSON.stringify(expiring.body));
  const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
  const clock = t.mock.method(Date, 'now', () => tomorrow);
  try {
    assert.deepEqual((await get(friend, '/social/feed?mode=moments')).body.items, []);
    assert.equal((await get(friend, `/shared/${expiring.body.id}/archive`)).status, 404);
    assert.equal((await get(friend, `/social/post/${expiring.body.id}/previews`)).status, 404);
    assert.equal((await post(author, `/social/post/${expiring.body.id}/promote`)).status, 404);
  } finally { clock.mock.restore(); }
});
