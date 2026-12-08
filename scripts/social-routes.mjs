import { randomUUID } from 'node:crypto';

export const socialSchema = `
  CREATE TABLE IF NOT EXISTS social_profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, bio TEXT NOT NULL, avatar TEXT
  );
  CREATE TABLE IF NOT EXISTS post_presentation (
    share_id TEXT PRIMARY KEY REFERENCES shares(id) ON DELETE CASCADE, expires_at INTEGER, album TEXT
  );
  CREATE TABLE IF NOT EXISTS social_bookmarks (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
    PRIMARY KEY(user_id, share_id)
  );
  CREATE TABLE IF NOT EXISTS contribution_history (
    id TEXT PRIMARY KEY, share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
    actor TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, direct_key TEXT UNIQUE, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conversation_members (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id),
    PRIMARY KEY(conversation_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    author TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL, share_id TEXT REFERENCES shares(id) ON DELETE SET NULL,
    archive TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conversation_reads (
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, last_message INTEGER NOT NULL,
    PRIMARY KEY(conversation_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS share_feed ON shares(created_at DESC, id DESC);
  CREATE INDEX IF NOT EXISTS moment_expiry ON post_presentation(expires_at);
  CREATE INDEX IF NOT EXISTS conversation_member ON conversation_members(user_id, conversation_id);
  CREATE INDEX IF NOT EXISTS message_timeline ON messages(conversation_id, created_at DESC, id DESC);
`;

const idPattern = /^[a-f0-9-]{36}$/;
const imageMime = /^(image\/(jpeg|png|webp|gif|avif))$/;
const avatarPattern = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const trimming = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

export function createSocialRoutes({ get, list, run, transaction, requireValue, readJson, shareAccess, participantIds, blocked,
  friendship, validArchive, enforceQuota, rate, operation, archiveLimit }) {
  function profile(id) {
    return get(`SELECT u.id,u.name,u.username,u.accepted_at AS joinedAt, COALESCE(p.bio,'') AS bio, p.avatar
      FROM users u LEFT JOIN social_profiles p ON p.user_id=u.id WHERE u.id=?`, id);
  }

  function visibleShares(user, { mode = 'feed', author = '', after = '', query = '', limit = 12 } = {}) {
    const cursor = /^(\d{1,15})_([a-f0-9-]{36})$/.exec(after);
    const time = cursor ? Number(cursor[1]) : Number.MAX_SAFE_INTEGER;
    const id = cursor?.[2] || '';
    return list(`SELECT s.id,s.owner,s.title,s.event_day AS eventDay,s.created_at AS createdAt,
      pp.album,pp.expires_at AS expiresAt,u.name,u.username,p.avatar,
      CASE WHEN s.owner = $viewer THEN 'owner' ELSE member.role END AS role,
      EXISTS(SELECT 1 FROM social_bookmarks WHERE user_id=$viewer AND share_id=s.id) AS saved,
      EXISTS(SELECT 1 FROM appreciations WHERE user_id=$viewer AND share_id=s.id) AS appreciated,
      (SELECT count(*) FROM contributions c WHERE c.share_id=s.id AND NOT EXISTS (
        SELECT 1 FROM blocks b WHERE (b.blocker=$viewer AND b.blocked=c.author) OR (b.blocker=c.author AND b.blocked=$viewer)
      )) AS replies,
      json_extract(m.value,'$.descricao') AS story,json_extract(m.value,'$.localizacao') AS location,
      CASE WHEN json_type(m.value,'$.pessoas')='array' THEN json_extract(m.value,'$.pessoas') END AS tags,
      CASE WHEN json_type(m.value,'$.arquivos')='array' THEN json_extract(m.value,'$.arquivos') END AS files,
      (SELECT max(c.created_at) FROM contributions c WHERE c.share_id=s.id AND NOT EXISTS (
        SELECT 1 FROM blocks b WHERE (b.blocker=$viewer AND b.blocked=c.author) OR (b.blocker=c.author AND b.blocked=$viewer)
      )) AS updatedAt
      FROM shares s JOIN users u ON u.id=s.owner
      LEFT JOIN social_profiles p ON p.user_id=u.id
      LEFT JOIN post_presentation pp ON pp.share_id=s.id
      LEFT JOIN participants member ON member.share_id=s.id AND member.user_id=$viewer
      JOIN json_each(s.archive, '$.diary.memories') m ON m.type='object'
      WHERE (s.owner=$viewer OR member.user_id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker=$viewer AND b.blocked=s.owner) OR (b.blocker=s.owner AND b.blocked=$viewer))
        AND (($mode='moments' AND pp.expires_at > $now) OR ($mode<>'moments' AND pp.expires_at IS NULL))
        AND ($mode<>'saved' OR EXISTS(SELECT 1 FROM social_bookmarks WHERE user_id=$viewer AND share_id=s.id))
        AND ($author='' OR s.owner=$author)
        AND (s.created_at < $time OR (s.created_at = $time AND s.id < $afterId))
        AND ($query='' OR instr(lower(s.title || ' ' || u.name || ' ' || u.username || ' ' || coalesce(pp.album,'') || ' ' ||
          coalesce(json_extract(m.value,'$.descricao'),'') || ' ' || coalesce(json_extract(m.value,'$.localizacao'),'') || ' ' ||
          coalesce(json_extract(m.value,'$.pessoas'),'')), lower($query)) > 0)
      ORDER BY s.created_at DESC,s.id DESC LIMIT $limit`, { $viewer: user, $mode: mode, $now: Date.now(),
      $author: author, $time: time, $afterId: id, $query: query, $limit: limit });
  }

  function serializePost(row) {
    const tags = JSON.parse(row.tags || '[]');
    const files = JSON.parse(row.files || '[]');
    return {
      id: row.id, owner: row.owner, title: row.title, eventDay: row.eventDay, createdAt: row.createdAt,
      album: row.album, expiresAt: row.expiresAt, role: row.role, saved: !!row.saved, appreciated: !!row.appreciated,
      replies: row.replies, updatedAt: row.updatedAt, story: trimming(row.story, 1600), location: trimming(row.location, 160),
      tags: Array.isArray(tags) ? tags.filter(tag => typeof tag === 'string').slice(0, 12) : [],
      files: Array.isArray(files) ? files.slice(0, 40).flatMap(file =>
        /^asset-\d+$/.test(file?.uri) && ['image','video','audio','document'].includes(file.type)
          ? [{ id: file.uri, type: file.type, name: trimming(file.name, 120) || undefined }] : []) : [],
      author: { id: row.owner, name: row.name, username: row.username, avatar: row.avatar },
    };
  }

  function accessThread(id, viewer) {
    const item = idPattern.test(id) && get(`SELECT c.* FROM conversations c JOIN conversation_members m
      ON m.conversation_id=c.id WHERE c.id=? AND m.user_id=?`, id, viewer);
    requireValue(item, 404, 'Conversa indisponível.');
    const people = list(`SELECT u.id,u.name,u.username,p.avatar FROM conversation_members m JOIN users u ON u.id=m.user_id
      LEFT JOIN social_profiles p ON p.user_id=u.id WHERE m.conversation_id=? ORDER BY u.name`, id);
    requireValue(!people.some(person => blocked(viewer, person.id)), 404, 'Conversa indisponível.');
    return { id: item.id, name: item.name || people.find(person => person.id !== viewer)?.name || 'Conversa', people };
  }

  function mayReadShare(id, user) {
    if (!id) return false;
    try { return !!shareAccess(id, user); }
    catch (error) { if (error.status !== 404) throw error; return false; }
  }

  return async function socialRoute(request, path, query, actor) {
    const method = request.method;
    if (method === 'GET' && path === '/social/status') {
      const unread = get(`SELECT EXISTS(
        SELECT 1 FROM conversation_members mine JOIN messages msg ON msg.conversation_id=mine.conversation_id
        WHERE mine.user_id=? AND msg.author<>mine.user_id AND msg.rowid>COALESCE(
          (SELECT last_message FROM conversation_reads WHERE user_id=mine.user_id AND conversation_id=mine.conversation_id),0)
        AND NOT EXISTS (
          SELECT 1 FROM conversation_members peer JOIN blocks b
          ON (b.blocker=mine.user_id AND b.blocked=peer.user_id) OR (b.blocked=mine.user_id AND b.blocker=peer.user_id)
          WHERE peer.conversation_id=mine.conversation_id
        )) AS unread`, actor);
      return { unread: !!unread.unread, user: profile(actor) };
    }
    if (method === 'GET' && path === '/social/feed') {
      const mode = ['feed','saved','moments'].includes(query.get('mode')) ? query.get('mode') : 'feed';
      const rows = visibleShares(actor, { mode, query: trimming(query.get('q'), 100), after: query.get('after') || '', limit: 13 });
      const items = rows.slice(0, 12).map(serializePost);
      const last = items.at(-1);
      return { items, next: rows.length > 12 ? `${last.createdAt}_${last.id}` : null };
    }
    if (method === 'GET' && path === '/social/people') {
      const term = trimming(query.get('q'), 100).toLocaleLowerCase('pt-BR').replace(/^@/, '');
      const people = term ? list(`SELECT u.id,u.name,u.username,p.avatar FROM friendships f
        JOIN users u ON u.id=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
        LEFT JOIN social_profiles p ON p.user_id=u.id
        WHERE f.status='accepted' AND (f.sender=? OR f.recipient=?) ORDER BY u.name`, actor, actor, actor)
        .filter(person => !blocked(actor, person.id) && `${person.name} ${person.username}`.toLocaleLowerCase('pt-BR').includes(term))
        .slice(0, 12) : [];
      return { people };
    }
    if (method === 'POST' && path === '/social/profile') {
      const input = await readJson(request, 290_000);
      const name = trimming(input.name, 90);
      const bio = trimming(input.bio, 500);
      const avatar = input.avatar;
      requireValue(name.length >= 3 && (avatar === null || (typeof avatar === 'string' && avatar.length < 270_000 && avatarPattern.test(avatar))), 400,
        'Informe um nome e uma foto JPEG, PNG ou WebP de até 195 KiB.');
      transaction(() => {
        run('UPDATE users SET name=? WHERE id=?', name, actor);
        run('INSERT INTO social_profiles VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET bio=excluded.bio, avatar=excluded.avatar', actor, bio, avatar);
      });
      return { profile: profile(actor) };
    }
    const [, profileId] = path.match(/^\/social\/profile\/([a-f0-9-]+)$/) || [];
    if (method === 'GET' && profileId) {
      const record = idPattern.test(profileId) && profile(profileId);
      const posts = record && visibleShares(actor, { author: profileId, limit: 24 });
      requireValue(record && !blocked(actor, profileId) && (actor === profileId || friendship(actor, profileId)?.status === 'accepted' || posts.length > 0),
        404, 'Perfil indisponível.');
      const friends = actor === profileId ? list(`SELECT u.id,u.name,u.username FROM friendships f JOIN users u
        ON u.id=CASE WHEN f.sender=? THEN f.recipient ELSE f.sender END
        WHERE f.status='accepted' AND (f.sender=? OR f.recipient=?) ORDER BY u.name`, actor, actor, actor) : [];
      return { profile: record, posts: posts.map(serializePost), friends };
    }
    const [, postId, resource] = path.match(/^\/social\/post\/([a-f0-9-]+)\/(previews|saved|promote)$/) || [];
    if (postId) {
      const post = shareAccess(postId, actor);
      if (method === 'GET' && resource === 'previews') {
        const row = get('SELECT archive FROM shares WHERE id=?', post.id);
        const archive = JSON.parse(row.archive);
        const record = Object.values(archive.diary.memories)[0];
        let room = 12 * 1024 * 1024;
        const photos = (Array.isArray(record?.arquivos) ? record.arquivos : []).filter(file => file?.type === 'image').slice(0, query.get('poster') === '1' ? 1 : 4);
        const previews = photos.flatMap(photo => {
          const item = /^asset-\d+$/.test(photo.uri) && archive.items[photo.uri];
          if (!item || !imageMime.test(item.mime) || typeof item.data !== 'string' || item.data.length > room ||
              !/^[A-Za-z0-9+/]+={0,2}$/.test(item.data)) return [];
          room -= item.data.length;
          return [{ id: photo.uri, uri: `data:${item.mime};base64,${item.data}` }];
        });
        return { previews };
      }
      if (method === 'POST' && resource === 'saved') {
        const { active } = await readJson(request);
        requireValue(typeof active === 'boolean', 400, 'Escolha se deseja guardar a memória.');
        shareAccess(postId, actor);
        if (active) run('INSERT OR IGNORE INTO social_bookmarks VALUES (?,?)', actor, post.id);
        else run('DELETE FROM social_bookmarks WHERE user_id=? AND share_id=?', actor, post.id);
        return { ok: true };
      }
      if (method === 'POST' && resource === 'promote') {
        requireValue(post.role === 'owner' && post.expiresAt, 403, 'Somente o autor pode tornar um momento permanente.');
        run('UPDATE post_presentation SET expires_at=NULL WHERE share_id=?', post.id);
        return { ok: true };
      }
    }
    if (method === 'GET' && path === '/social/conversations') {
      const rows = list(`SELECT c.id,(SELECT body FROM messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) AS last,
        COALESCE((SELECT MAX(created_at) FROM messages WHERE conversation_id=c.id),c.created_at) AS updated,
        (SELECT count(*) FROM messages msg WHERE msg.conversation_id=c.id AND msg.author<>m.user_id AND msg.rowid > COALESCE(
          (SELECT last_message FROM conversation_reads WHERE conversation_id=c.id AND user_id=m.user_id),0)) AS unread
        FROM conversations c JOIN conversation_members m ON m.conversation_id=c.id WHERE m.user_id=? ORDER BY updated DESC LIMIT 60`, actor);
      return { threads: rows.flatMap(row => {
        try { return [{ ...accessThread(row.id, actor), last: trimming(row.last, 140), updated: row.updated, unread: row.unread }]; }
        catch (error) { if (error.status !== 404) throw error; return []; }
      }) };
    }
    if (method === 'POST' && path === '/social/conversations') {
      const input = await readJson(request);
      const ids = participantIds(input.ids, null, actor);
      requireValue(ids.length >= 1, 400, 'Selecione quem deve participar.');
      const name = ids.length > 1 ? trimming(input.name, 70) : '';
      requireValue(ids.length === 1 || name, 400, 'Dê um nome ao grupo.');
      const pair = ids.length === 1 ? [actor, ids[0]].sort().join(':') : null;
      const existing = pair && get('SELECT id FROM conversations WHERE direct_key=?', pair);
      if (existing) return accessThread(existing.id, actor);
      const id = randomUUID();
      transaction(() => {
        run('INSERT INTO conversations VALUES (?,?,?,?,?)', id, actor, name, pair, Date.now());
        for (const member of [actor, ...ids]) run('INSERT INTO conversation_members VALUES (?,?)', id, member);
      });
      return accessThread(id, actor);
    }
    const [, threadId, messageId] = path.match(/^\/social\/conversations\/([a-f0-9-]+)(?:\/archive\/([a-f0-9-]+))?$/) || [];
    if (!threadId) return undefined;
    const thread = accessThread(threadId, actor);
    if (method === 'GET' && messageId) {
      const result = get('SELECT archive FROM messages WHERE id=? AND conversation_id=?', messageId, thread.id);
      requireValue(result?.archive, 404, 'Anexo indisponível.');
      return { archive: JSON.parse(result.archive) };
    }
    if (method === 'GET') {
      const cursor = /^(\d{1,15})_([a-f0-9-]{36})$/.exec(query.get('before') || '');
      if (!cursor) run(`INSERT INTO conversation_reads SELECT ?,?,COALESCE(MAX(rowid),0) FROM messages WHERE conversation_id=?
        ON CONFLICT(conversation_id,user_id) DO UPDATE SET last_message=excluded.last_message`, thread.id, actor, thread.id);
      const rows = list(`SELECT m.id,m.author,m.body,m.share_id AS shareId, m.created_at AS createdAt,
        m.archive IS NOT NULL AS attachment,u.name FROM messages m JOIN users u ON u.id=m.author
        WHERE m.conversation_id=? AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?))
        ORDER BY m.created_at DESC,m.id DESC LIMIT 41`, thread.id, Number(cursor?.[1] || Number.MAX_SAFE_INTEGER),
        Number(cursor?.[1] || Number.MAX_SAFE_INTEGER), cursor?.[2] || '');
      const newest = rows.slice(0, 40).map(row => ({ ...row, shareId: mayReadShare(row.shareId, actor) ? row.shareId : null }));
      const oldest = newest.at(-1);
      return { ...thread, messages: newest.reverse(), before: rows.length > 40 ? `${oldest.createdAt}_${oldest.id}` : null };
    }
    if (method === 'POST' && !messageId) {
      rate(request, 'messages', 40);
      const input = await readJson(request, archiveLimit + 32_000);
      const receipt = operation(actor, `message:${thread.id}`, input.requestKey);
      if (receipt.previous) return { id: receipt.previous };
      const body = trimming(input.body, 4000);
      const archive = input.archive ? validArchive(input.archive) : null;
      const shareId = input.shareId || null;
      requireValue(body || archive || shareId, 400, 'Escreva uma mensagem ou adicione um anexo.');
      accessThread(thread.id, actor);
      if (shareId) {
        const post = shareAccess(shareId, actor);
        requireValue(thread.people.every(person => mayReadShare(post.id, person.id)), 403, 'Dê acesso à memória aos participantes antes de enviá-la.');
      }
      const id = randomUUID();
      transaction(() => {
        if (archive) enforceQuota(actor, archive);
        run('INSERT INTO messages VALUES (?,?,?,?,?,?,?)', id, thread.id, actor, body, shareId, archive, Date.now());
        receipt.record?.(id);
      });
      return { id };
    }
    return undefined;
  };
}
