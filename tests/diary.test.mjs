import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';

import { decodeBackup, encodeBackup, mergeBackup } from '../.expo/recordai-tests/backup.js';
import {
  DAY_MS, RETENTION_MS, blankMemory, decodeDiary, emptyDiary, expireMemories, localDay, matches, relatedIds,
  validDay, visibleIds,
} from '../.expo/recordai-tests/diary.js';

const fresh = (date, fields) => ({ ...blankMemory(date), ...fields });

test('migra registros por data e mantém foto, mídia e prazo do acervo antigo', () => {
  const now = Date.parse('2026-09-01T12:00:00Z');
  const decoded = decodeDiary({
    memories: {
      '2020-02-29': { titulo: 'Belo Horizonte', descricao: 'Dia chuvoso', favorito: true, arquivos: [{ type: 'image', uri: 'file:///original.jpg', fileName: 'original.jpg' }] },
      '2021-09-01': { titulo: 'Passeio', deletada: true },
    },
    profile: { nome: 'Fernanda', foto: 'file:///avatar.jpg' },
    theme: { primary: '#575fcf' },
  }, now);
  assert.equal(decoded.memories['2020-02-29'].date, '2020-02-29');
  assert.equal(decoded.memories['2020-02-29'].arquivos[0].name, 'original.jpg');
  assert.equal(decoded.memories['2021-09-01'].deletedAt, now);
  assert.equal(decoded.profile.foto, 'file:///avatar.jpg');
  assert.equal(decoded.theme.primary, '#575fcf');
  assert.throws(() => decodeDiary({ memories: JSON.parse('{"__proto__":{"date":"2020-01-01"}}') }));
});

test('ordena duas memórias do mesmo dia e busca todos os metadados com ou sem acentos', () => {
  const memories = {
    first: fresh('2019-03-11', { time: '09:00', titulo: 'Manhã', descricao: 'Descemos a serra', pessoas: ['João'], humor: 'Alívio', categoria: 'Viagem', etiquetas: ['família'], arquivos: [{ uri: 'recordai-media:audio', type: 'audio' }] }),
    second: fresh('2019-03-11', { time: '11:00', titulo: 'Almoço', pessoas: ['João'], favorito: true }),
    third: fresh('2019-03-12', { deletada: true, pessoas: ['João'] }),
  };
  assert.deepEqual(visibleIds(memories), ['second', 'first']);
  assert.deepEqual(relatedIds(memories, memories.first, 'first'), ['second']);
  assert.equal(matches(memories.first, { query: 'serra joao alivio viagem familia', from: '2019-03-01', to: '2019-03-31', type: 'audio' }), true);
  assert.equal(matches(memories.first, { query: 'serra', from: '2019-03-12', to: '', type: '' }), false);
  assert.equal(matches(memories.first, { query: '', from: '', to: '', type: 'video' }), false);
  assert.equal(validDay('2023-02-29'), false);
  assert.equal(validDay('2024-02-29'), true);
  assert.equal(localDay(new Date(2019, 2, 11, 23, 55)), '2019-03-11');
});

test('a Amnésia exclui apenas itens vencidos e remove as referências dos álbuns', () => {
  const now = 100 * DAY_MS;
  const diary = { ...emptyDiary, memories: {
    old: fresh('2019-01-01', { deletada: true, deletedAt: now - RETENTION_MS }),
    recent: fresh('2019-01-02', { deletada: true, deletedAt: now - RETENTION_MS + 1 }),
    restored: fresh('2019-01-03', { deletedAt: now - RETENTION_MS }),
  }, albums: [{ id: 'family', title: 'Família', memoryIds: ['old', 'recent', 'restored'] }] };
  const current = expireMemories(diary, now);
  assert.deepEqual(Object.keys(current.memories), ['recent', 'restored']);
  assert.deepEqual(current.albums[0].memoryIds, ['recent', 'restored']);
  assert.ok(diary.memories.old);
});

test('exporta bytes, restaura vínculos e não sobrescreve IDs em uma importação', async () => {
  const file = { uri: 'recordai-media:original', type: 'audio', mimeType: 'audio/mp4', name: 'Relato.m4a' };
  const source = { ...emptyDiary, memories: {
    id1: fresh('2021-08-10', { descricao: 'Relato original', arquivos: [file] }),
    id2: fresh('2021-08-10', { titulo: 'Outro relato', arquivos: [file] }),
  }, albums: [{ id: 'trip', title: 'Viagem', memoryIds: ['id2'] }] };
  const base64 = Buffer.from('bytes originais').toString('base64');
  let reads = 0;
  const backup = await encodeBackup(source, async uri => {
    assert.equal(uri, file.uri);
    reads += 1;
    return base64;
  });
  assert.equal(reads, 1);
  assert.ok(!backup.includes(file.uri));
  let copies = 0;
  const restored = await decodeBackup(backup, async (uri, attachment) => {
    assert.equal(uri, `data:audio/mp4;base64,${base64}`);
    assert.equal(attachment.name, file.name);
    copies += 1;
    return 'recordai-media:restored';
  });
  assert.equal(copies, 1);
  assert.equal(restored.memories.id1.arquivos[0].uri, 'recordai-media:restored');
  assert.equal(restored.memories.id2.titulo, 'Outro relato');
  const merged = mergeBackup(source, restored);
  assert.equal(merged.memories.id1.descricao, 'Relato original');
  assert.equal(Object.keys(merged.memories).length, 4);
  assert.equal(merged.memories[merged.albums[1].memoryIds[0]].arquivos[0].uri, 'recordai-media:restored');

  const invalid = JSON.parse(backup);
  invalid.items = {};
  await assert.rejects(() => decodeBackup(JSON.stringify(invalid), async () => { assert.fail('Gravou um backup inválido'); }), /anexo/);
  const damaged = JSON.parse(backup);
  damaged.items['asset-1'].data = 'A' + base64.slice(1);
  await assert.rejects(() => decodeBackup(JSON.stringify(damaged), async () => { assert.fail('Gravou um backup corrompido'); }), /corrompido/);
  await assert.rejects(() => encodeBackup(source, async () => { throw new Error('arquivo ausente'); }), /arquivo ausente/);
});

test('preserva retratos autorizados no backup e descarta referências sem consentimento', async () => {
  const photo = { uri: 'recordai-media:retrato', type: 'image', mimeType: 'image/png', name: 'retrato.png' };
  const diary = decodeDiary({
    ...emptyDiary,
    people: [
      { id: 'autorizada', name: 'Pessoa autorizada', notes: '', consentAt: Date.now(), photos: [photo] },
      { id: 'sem-consentimento', name: 'Pessoa sem consentimento', photos: [photo] },
    ],
  });
  assert.equal(diary.people[1].photos.length, 0);
  const bytes = Buffer.from('imagem-de-teste').toString('base64');
  const backup = await encodeBackup(diary, async path => {
    assert.equal(path, photo.uri);
    return bytes;
  });
  const restored = await decodeBackup(backup, async uri => {
    assert.equal(uri, `data:image/png;base64,${bytes}`);
    return 'recordai-media:restore';
  });
  assert.equal(restored.people[0].photos[0].uri, 'recordai-media:restore');
  assert.equal(restored.people[1].photos.length, 0);
});
