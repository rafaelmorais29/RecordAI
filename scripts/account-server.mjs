import { Buffer } from 'node:buffer';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createSocialRoutes, socialSchema } from './social-routes.mjs';

const hashPassword = promisify(scrypt);
const day = 86_400_000;
const sessionAge = 7 * day;
const cookieName = 'recordai_session';
const archiveLimit = 48 * 1024 * 1024;
const userArchiveQuota = 256 * 1024 * 1024;
const validId = /^[a-f0-9-]{36}$/;
const invalidLogin = 'E-mail ou senha incorretos.';
const tokenHash = token => createHash('sha256').update(token).digest('hex');
const emailOf = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const validPassword = password => typeof password === 'string' && password.length >= 10 && password.length <= 128;
const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function requireValue(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

async function readJson(request, limit = 32_768) {
  requireValue(request.headers['content-type']?.split(';')[0] === 'application/json', 415, 'Formato inválido.');
  requireValue(!(Number(request.headers['content-length']) > limit), 413, 'O arquivo excede o limite.');
  const chunks = [];
  let count = 0;
  for await (const chunk of request) {
    count += chunk.length;
    requireValue(count <= limit, 413, 'O arquivo excede o limite.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) || {}; }
  catch { throw new HttpError(400, 'O conteúdo da solicitação é inválido.'); }
}

function fromRequest(request) {
  const bearer = !request.headers.origin && request.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  const cookie = request.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(cookieName + '='));
  const token = bearer || cookie?.slice(cookieName.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? tokenHash(token) : null;
}

async function passwordDigest(password, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: (await hashPassword(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })).toString('hex') };
}

function publicProfile(value) {
  return { id: value.id, name: value.name, username: value.username };
}

export function createAccountServer({ filename = ':memory:', origins = [], secure = false, sendRecovery } = {}) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, salt TEXT NOT NULL, accepted_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery (
      hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS friendships (
      sender TEXT NOT NULL REFERENCES users(id), recipient TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK(status IN ('pending', 'accepted')), PRIMARY KEY(sender, recipient)
    );
    CREATE TABLE IF NOT EXISTS blocks (
      blocker TEXT NOT NULL REFERENCES users(id), blocked TEXT NOT NULL REFERENCES users(id), PRIMARY KEY(blocker, blocked)
    );
    CREATE TABLE IF NOT EXISTS circles (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS circle_members (
      circle_id TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id),
      PRIMARY KEY(circle_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, event_day TEXT NOT NULL,
      archive TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS participants (
      share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id),
      role TEXT NOT NULL CHECK(role IN ('reader','contributor')), PRIMARY KEY(share_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS contributions (
      id TEXT PRIMARY KEY, share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE, author TEXT NOT NULL REFERENCES users(id),
      body TEXT NOT NULL, archive TEXT, reply_to TEXT REFERENCES contributions(id) ON DELETE CASCADE, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS appreciations (
      share_id TEXT NOT NULL REFERENCES shares(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id),
      PRIMARY KEY(share_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY, recipient TEXT NOT NULL REFERENCES users(id), actor TEXT NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL CHECK(kind IN ('invite','shared','contribution')), share_id TEXT REFERENCES shares(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL, read_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS operation_receipts (
      user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, request_key TEXT NOT NULL, item_id TEXT NOT NULL,
      created_at INTEGER NOT NULL, PRIMARY KEY(user_id,kind,request_key)
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS shares_owner ON shares(owner);
    CREATE INDEX IF NOT EXISTS participant_user ON participants(user_id, share_id);
    CREATE INDEX IF NOT EXISTS contribution_share ON contributions(share_id, created_at);
    CREATE INDEX IF NOT EXISTS notification_recipient ON notifications(recipient, created_at);
  `);
  db.exec(socialSchema);

  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const list = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const attempts = new Map();
  let lastCleanup = 0;
  const dummySalt = randomBytes(16).toString('hex');

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = action(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }

  function rate(request, action, limit) {
    const now = Date.now();
    const key = `${action}:${request.socket.remoteAddress}`;
    if (now - lastCleanup >= 60_000) {
      for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      run('DELETE FROM sessions WHERE expires <= ?', now);
      run('DELETE FROM recovery WHERE expires <= ?', now);
      run('DELETE FROM operation_receipts WHERE created_at <= ?', now - day);
      run('DELETE FROM shares WHERE id IN (SELECT share_id FROM post_presentation WHERE expires_at <= ?)', now);
      lastCleanup = now;
    }
    const counter = attempts.get(key);
    if (!counter || counter.until <= now) { attempts.set(key, { count: 1, until: now + 60_000 }); return; }
    requireValue(counter.count < limit, 429, 'Muitas tentativas. Aguarde um minuto.');
    counter.count++;
  }

  function cookie(response, token, age) {
    response.setHeader('Set-Cookie', `${cookieName}=${token}; Max-Age=${age}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`);
  }

  function openSession(user, request, response) {
    const token = randomBytes(32).toString('hex');
    const expires = Date.now() + sessionAge;
    transaction(() => {
      const old = fromRequest(request);
      if (old) run('DELETE FROM sessions WHERE hash = ?', old);
      run('INSERT INTO sessions(hash, user_id, expires) VALUES (?, ?, ?)', tokenHash(token), user.id, expires);
    });
    if (request.headers.origin || request.headers['x-recordai-native'] !== '1') {
      cookie(response, token, sessionAge / 1000);
      return { user: publicProfile(user), expires };
    }
    return { user: publicProfile(user), expires, token };
  }

  function currentUser(request) {
    const hash = fromRequest(request);
    const user = hash && get('SELECT users.*, sessions.expires FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.hash = ? AND sessions.expires > ?', hash, Date.now());
    requireValue(user, 401, 'Entre novamente para continuar.');
    return user;
  }

  const blocked = (a, b) => get('SELECT 1 FROM blocks WHERE (blocker = ? AND blocked = ?) OR (blocker = ? AND blocked = ?)', a, b, b, a);
  const friendship = (a, b) => get('SELECT * FROM friendships WHERE (sender = ? AND recipient = ?) OR (sender = ? AND recipient = ?)', a, b, b, a);

  function shareAccess(id, user) {
    requireValue(validId.test(id), 404, 'Memória indisponível.');
    const item = get(`SELECT s.id, s.owner, s.title, s.event_day AS eventDay, s.created_at AS createdAt, pp.expires_at AS expiresAt, pp.album,
      CASE WHEN s.owner = ? THEN 'owner' ELSE p.role END AS role
      FROM shares s LEFT JOIN participants p ON p.share_id = s.id AND p.user_id = ? LEFT JOIN post_presentation pp ON pp.share_id=s.id
      WHERE s.id = ? AND (s.owner = ? OR p.user_id IS NOT NULL) AND (pp.expires_at IS NULL OR pp.expires_at > ?)`, user, user, id, user, Date.now());
    requireValue(item && (item.owner === user || !blocked(item.owner, user)), 404, 'Memória indisponível.');
    return item;
  }

  function participantIds(value, circleId, user) {
    const explicit = Array.isArray(value) ? value : [];
    requireValue(explicit.length <= 20 && explicit.every(id => typeof id === 'string' && validId.test(id) && id !== user), 400, 'Selecione participantes válidos.');
    const members = circleId
      ? list('SELECT user_id FROM circle_members JOIN circles ON circles.id = circle_id WHERE circles.id = ? AND circles.owner = ?', circleId, user).map(row => row.user_id)
      : [];
    if (circleId) requireValue(get('SELECT 1 FROM circles WHERE id = ? AND owner = ?', circleId, user), 404, 'Círculo indisponível.');
    const ids = [...new Set([...explicit, ...members])];
    requireValue(ids.length <= 20 && ids.every(id => !blocked(user, id) && friendship(user, id)?.status === 'accepted'), 400, 'Selecione até 20 amizades aceitas.');
    return ids;
  }

  function validArchive(value) {
    requireValue(value?.format === 'recordai-backup' && value.version === 1 && value.diary?.memories &&
      Object.keys(value.diary.memories).length === 1 && value.items && typeof value.items === 'object', 400, 'Selecione uma única memória válida.');
    const serialized = JSON.stringify(value);
    requireValue(Buffer.byteLength(serialized) <= archiveLimit, 413, 'A cópia da memória excede o limite.');
    return serialized;
  }

  function enforceQuota(user, incoming) {
    const current = get(`SELECT (SELECT COALESCE(sum(length(CAST(archive AS BLOB))), 0) FROM shares WHERE owner = ?)
      + (SELECT COALESCE(sum(length(CAST(archive AS BLOB))), 0) FROM contributions WHERE author = ?)
      + (SELECT COALESCE(sum(length(CAST(archive AS BLOB))), 0) FROM messages WHERE author = ?) AS bytes`, user, user, user).bytes;
    requireValue(current + Buffer.byteLength(incoming) <= userArchiveQuota, 413, 'O espaço de mídias compartilhadas desta conta está cheio.');
  }

  function notify(recipient, actor, kind, shareId = null) {
    if (recipient !== actor && !blocked(recipient, actor)) {
      run('INSERT INTO notifications VALUES (?, ?, ?, ?, ?, ?, NULL)', randomUUID(), recipient, actor, kind, shareId, Date.now());
    }
  }

  function history(shareId, actor, action) {
    run('INSERT INTO contribution_history VALUES (?,?,?,?,?)', randomUUID(), shareId, actor, action, Date.now());
  }

  function operation(user, kind, key) {
    if (key === undefined) return {};
    requireValue(typeof key === 'string' && /^[a-z0-9-]{8,75}$/.test(key), 400, 'Identificador de envio inválido.');
    const existing = get('SELECT item_id FROM operation_receipts WHERE user_id = ? AND kind = ? AND request_key = ?', user, kind, key);
    return { previous: existing?.item_id,
      record: id => run('INSERT INTO operation_receipts VALUES (?, ?, ?, ?, ?)', user, kind, key, id, Date.now()) };
  }

  const socialRoute = createSocialRoutes({ get, list, run, transaction, requireValue, readJson, shareAccess, participantIds,
    blocked, friendship, validArchive, enforceQuota, rate, operation, archiveLimit });

  async function route(request, response, pathname, search) {
    const method = request.method;
    if (method === 'GET' && pathname === '/health') return { ok: true };
    if (method === 'POST' && pathname === '/account/register') {
      rate(request, 'register', 8);
      const input = await readJson(request);
      const name = text(input.name, 90);
      const username = text(input.username, 26).toLowerCase();
      const email = emailOf(input.email);
      requireValue(name.length >= 3 && /^[a-z][a-z0-9_.]{2,23}$/.test(username) && validEmail(email) &&
        validPassword(input.password) && input.password === input.confirmation && input.accepted === true, 400,
      'Confira seu nome, usuário, e-mail, confirmação e aceite. A senha precisa de 10 caracteres.');
      requireValue(!get('SELECT 1 FROM users WHERE email = ? OR username = ?', email, username), 409, 'E-mail ou nome de usuário indisponível.');
      const { hash, salt } = await passwordDigest(input.password);
      const user = { id: randomUUID(), name, username };
      const created = run('INSERT OR IGNORE INTO users VALUES (?, ?, ?, ?, ?, ?, ?)', user.id, name, username, email, hash, salt, Date.now());
      requireValue(created.changes === 1, 409, 'E-mail ou nome de usuário indisponível.');
      return openSession(user, request, response);
    }
    if (method === 'POST' && pathname === '/account/login') {
      rate(request, 'login', 15);
      const input = await readJson(request);
      const email = emailOf(input.email);
      requireValue(validEmail(email) && validPassword(input.password), 401, invalidLogin);
      const user = get('SELECT * FROM users WHERE email = ?', email);
      const { hash } = await passwordDigest(input.password, user?.salt || dummySalt);
      requireValue(user && timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.password_hash, 'hex')), 401, invalidLogin);
      return openSession(user, request, response);
    }
    if (method === 'POST' && pathname === '/account/recovery') {
      requireValue(sendRecovery, 503, 'O envio de recuperação ainda precisa ser configurado.');
      rate(request, 'recovery', 5);
      const { email: value } = await readJson(request);
      const email = emailOf(value);
      requireValue(validEmail(email), 400, 'Informe um e-mail válido.');
      const user = get('SELECT id FROM users WHERE email = ?', email);
      if (user) {
        const token = randomBytes(24).toString('hex');
        transaction(() => {
          run('DELETE FROM recovery WHERE user_id = ?', user.id);
          run('INSERT INTO recovery VALUES (?, ?, ?)', tokenHash(token), user.id, Date.now() + 20 * 60_000);
        });
        await sendRecovery(email, token);
      }
      return { ok: true };
    }
    if (method === 'POST' && pathname === '/account/reset') {
      rate(request, 'reset', 8);
      const input = await readJson(request);
      requireValue(typeof input.code === 'string' && /^[a-f0-9]{48}$/.test(input.code) &&
        validPassword(input.password) && input.password === input.confirmation, 400, 'Confira o código e a confirmação da senha.');
      const digest = tokenHash(input.code);
      const active = get('SELECT user_id FROM recovery WHERE hash = ? AND expires > ?', digest, Date.now());
      requireValue(active, 400, 'Código inválido ou expirado.');
      const { hash, salt } = await passwordDigest(input.password);
      transaction(() => {
        const deleted = run('DELETE FROM recovery WHERE hash = ? AND expires > ?', digest, Date.now());
        requireValue(deleted.changes === 1, 400, 'Código inválido ou expirado.');
        run('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?', hash, salt, active.user_id);
        run('DELETE FROM sessions WHERE user_id = ?', active.user_id);
      });
      return { ok: true };
    }

    const user = currentUser(request);
    const expected = request.headers['x-recordai-account'];
    requireValue(!expected || expected === user.id, 401, 'A sessão desta aba foi alterada.');
    if (pathname.startsWith('/social/')) {
      const result = await socialRoute(request, pathname, search, user.id);
      requireValue(result, 404, 'Página indisponível.');
      return result;
    }
    if (method === 'GET' && pathname === '/account/session') return { user: publicProfile(user), expires: user.expires };
    if (method === 'POST' && pathname === '/account/logout') {
      run('DELETE FROM sessions WHERE hash = ?', fromRequest(request));
      cookie(response, '', 0);
      return { ok: true };
    }
    if (method === 'GET' && pathname === '/notifications') {
      const events = list(`SELECT n.id, n.kind, n.actor, n.share_id AS shareId, n.created_at AS createdAt, n.read_at AS readAt,
        u.name, s.title FROM notifications n JOIN users u ON u.id = n.actor LEFT JOIN shares s ON s.id = n.share_id
        WHERE n.recipient = ? ORDER BY n.created_at DESC LIMIT 60`, user.id).filter(event => {
        if (blocked(user.id, event.actor)) return false;
        if (!event.shareId) return true;
        try { shareAccess(event.shareId, user.id); return true; }
        catch (error) { if (error instanceof HttpError && error.status === 404) return false; throw error; }
      });
      return { events };
    }
    if (method === 'POST' && pathname === '/notifications/read') {
      run('UPDATE notifications SET read_at = ? WHERE recipient = ? AND read_at IS NULL', Date.now(), user.id);
      return { ok: true };
    }
    if (method === 'GET' && pathname === '/people') {
      const friends = list(`SELECT u.id, u.name, u.username, f.status, (f.sender = ?) AS outgoing
        FROM friendships f JOIN users u ON u.id = CASE WHEN f.sender = ? THEN f.recipient ELSE f.sender END
        WHERE f.sender = ? OR f.recipient = ? ORDER BY u.name`, user.id, user.id, user.id, user.id);
      const circles = list('SELECT id, name FROM circles WHERE owner = ? ORDER BY name', user.id)
        .map(circle => ({ ...circle, ids: list('SELECT user_id FROM circle_members WHERE circle_id = ?', circle.id).map(member => member.user_id) }));
      return { friends, circles };
    }
    if (method === 'POST' && pathname === '/people/find') {
      rate(request, 'find', 30);
      const { username } = await readJson(request);
      const match = get('SELECT id, name, username FROM users WHERE username = ? AND id <> ?', text(username, 24).replace(/^@/, '').toLowerCase(), user.id);
      return { user: match && !blocked(user.id, match.id) ? publicProfile(match) : null };
    }
    if (method === 'POST' && pathname === '/people/friend') {
      const { id, action } = await readJson(request);
      requireValue(typeof id === 'string' && validId.test(id) && id !== user.id && get('SELECT 1 FROM users WHERE id = ?', id), 404, 'Pessoa indisponível.');
      if (action === 'block') {
        transaction(() => {
          run('INSERT OR IGNORE INTO blocks VALUES (?, ?)', user.id, id);
          run('DELETE FROM friendships WHERE (sender = ? AND recipient = ?) OR (sender = ? AND recipient = ?)', user.id, id, id, user.id);
          run('DELETE FROM participants WHERE (user_id = ? AND share_id IN (SELECT id FROM shares WHERE owner = ?)) OR (user_id = ? AND share_id IN (SELECT id FROM shares WHERE owner = ?))', user.id, id, id, user.id);
          run('DELETE FROM circle_members WHERE (user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner = ?)) OR (user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner = ?))', user.id, id, id, user.id);
        });
      } else if (action === 'remove') {
        transaction(() => {
          run('DELETE FROM friendships WHERE (sender = ? AND recipient = ?) OR (sender = ? AND recipient = ?)', user.id, id, id, user.id);
          run('DELETE FROM circle_members WHERE (user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner = ?)) OR (user_id = ? AND circle_id IN (SELECT id FROM circles WHERE owner = ?))', user.id, id, id, user.id);
        });
      } else if (action === 'accept') {
        const updated = run("UPDATE friendships SET status = 'accepted' WHERE sender = ? AND recipient = ? AND status = 'pending'", id, user.id);
        requireValue(updated.changes === 1 && !blocked(user.id, id), 409, 'Solicitação indisponível.');
      } else if (action === 'invite') {
        rate(request, 'invite', 15);
        requireValue(!blocked(user.id, id) && !friendship(id, user.id), 409, 'Já existe uma solicitação ou a pessoa está indisponível.');
        transaction(() => {
          run("INSERT INTO friendships VALUES (?, ?, 'pending')", user.id, id);
          notify(id, user.id, 'invite');
        });
      } else throw new HttpError(400, 'Ação inválida.');
      return { ok: true };
    }
    if (method === 'POST' && pathname === '/people/circles') {
      const { name: value, ids } = await readJson(request);
      const name = text(value, 70);
      const members = participantIds(ids, null, user.id);
      requireValue(name && members.length, 400, 'Dê um nome ao círculo e selecione amigos.');
      const id = randomUUID();
      transaction(() => {
        run('INSERT INTO circles VALUES (?, ?, ?)', id, user.id, name);
        for (const member of members) run('INSERT INTO circle_members VALUES (?, ?)', id, member);
      });
      return { id };
    }
    if (method === 'GET' && pathname === '/shared') {
      const items = list(`SELECT s.id, s.owner, s.title, s.event_day AS eventDay, s.created_at AS createdAt,
        CASE WHEN s.owner = ? THEN 'owner' ELSE p.role END AS role FROM shares s
        LEFT JOIN participants p ON p.share_id = s.id AND p.user_id = ?
        LEFT JOIN post_presentation pp ON pp.share_id=s.id WHERE (s.owner = ? OR p.user_id IS NOT NULL) AND pp.expires_at IS NULL
        ORDER BY s.created_at DESC LIMIT 100`, user.id, user.id, user.id).filter(item => item.owner === user.id || !blocked(item.owner, user.id));
      return { items };
    }
    if (method === 'POST' && pathname === '/shared') {
      rate(request, 'shared', 8);
      const input = await readJson(request, archiveLimit + 64_000);
      const receipt = operation(user.id, 'share', input.requestKey);
      if (receipt.previous) return { id: receipt.previous };
      const archive = validArchive(input.archive);
      const memory = Object.values(input.archive.diary.memories)[0];
      const title = text(memory?.titulo, 140) || 'Memória compartilhada';
      const eventDay = text(memory?.date, 10);
      requireValue(/^\d{4}-\d{2}-\d{2}$/.test(eventDay) && memory?.deletada !== true, 400, 'A memória precisa de uma data e estar ativa.');
      const id = randomUUID();
      const role = input.role === 'reader' ? 'reader' : 'contributor';
      const hours = input.hours === undefined ? null : input.hours;
      requireValue(hours === null || [1, 12, 24, 48].includes(hours), 400, 'Escolha um prazo disponível para o momento.');
      const album = text(input.album, 80) || null;
      transaction(() => {
        const ids = participantIds(input.ids, input.circle, user.id);
        requireValue(ids.length, 400, 'Selecione quem pode acessar a memória.');
        enforceQuota(user.id, archive);
        run('INSERT INTO shares VALUES (?, ?, ?, ?, ?, ?)', id, user.id, title, eventDay, archive, Date.now());
        if (hours || album) run('INSERT INTO post_presentation VALUES (?,?,?)', id, hours ? Date.now() + hours * 3_600_000 : null, album);
        for (const participant of ids) {
          run('INSERT INTO participants VALUES (?, ?, ?)', id, participant, role);
          notify(participant, user.id, 'shared', id);
        }
        receipt.record?.(id);
      });
      return { id };
    }
    const [, shareId, resource, resourceId] = pathname.match(/^\/shared\/([a-f0-9-]+)(?:\/(archive|access|contributions|appreciation)(?:\/([a-f0-9-]+))?)?$/) || [];
    if (shareId) {
      if (method === 'DELETE' && resource === 'contributions' && resourceId) {
        transaction(() => {
          const archived = get('SELECT author,body FROM contributions WHERE id=? AND share_id=?', resourceId, shareId);
          requireValue(archived?.author === user.id, 403, 'Cada pessoa pode excluir apenas a própria contribuição.');
          if (archived.body === 'Contribuição removida.') return;
          run('UPDATE contributions SET body = ?, archive = NULL WHERE id = ?', 'Contribuição removida.', resourceId);
          history(shareId, user.id, 'removed');
        });
        return { ok: true };
      }
      const share = shareAccess(shareId, user.id);
      if (method === 'GET' && !resource) {
        const owner = publicProfile(get('SELECT id, name, username FROM users WHERE id = ?', share.owner));
        const people = list('SELECT u.id, u.name, u.username, p.role FROM participants p JOIN users u ON u.id = p.user_id WHERE p.share_id = ? ORDER BY u.name', share.id);
        const notes = list(`SELECT c.id, c.author, c.body, c.reply_to AS replyTo, c.created_at AS createdAt, c.archive IS NOT NULL AS attachment, u.name
          FROM contributions c JOIN users u ON u.id = c.author WHERE c.share_id = ? ORDER BY c.created_at ASC LIMIT 100`, share.id)
          .filter(note => note.author === user.id || !blocked(user.id, note.author));
        const appreciated = !!get('SELECT 1 FROM appreciations WHERE share_id = ? AND user_id = ?', share.id, user.id);
        const changes = list(`SELECT h.id,h.actor,h.kind,h.created_at AS createdAt,u.name FROM contribution_history h
          JOIN users u ON u.id=h.actor WHERE h.share_id=? ORDER BY h.created_at DESC LIMIT 40`, share.id)
          .filter(event => event.actor === user.id || !blocked(user.id, event.actor));
        return { ...share, creator: owner, people: people.filter(person => person.id === user.id || !blocked(user.id, person.id)), notes, appreciated, history: changes };
      }
      if (method === 'GET' && resource === 'archive') {
        const archive = resourceId
          ? get('SELECT archive, author FROM contributions WHERE id = ? AND share_id = ?', resourceId, share.id)
          : get('SELECT archive, owner AS author FROM shares WHERE id = ?', share.id);
        requireValue(archive?.archive && !blocked(user.id, archive.author), 404, 'Arquivo indisponível.');
        return { archive: JSON.parse(archive.archive) };
      }
      if (method === 'POST' && resource === 'access') {
        requireValue(share.role === 'owner', 403, 'Somente quem criou a memória pode mudar o acesso.');
        const input = await readJson(request);
        transaction(() => {
          const ids = participantIds(input.ids, input.circle, user.id);
          const previous = new Set(list('SELECT user_id FROM participants WHERE share_id = ?', share.id).map(row => row.user_id));
          run('DELETE FROM participants WHERE share_id = ?', share.id);
          const role = input.role === 'reader' ? 'reader' : 'contributor';
          for (const id of ids) {
            run('INSERT INTO participants VALUES (?, ?, ?)', share.id, id, role);
            if (!previous.has(id)) notify(id, user.id, 'shared', share.id);
          }
          history(share.id, user.id, 'access');
        });
        return { ok: true };
      }
      if (method === 'POST' && resource === 'appreciation') {
        const { active } = await readJson(request);
        requireValue(typeof active === 'boolean', 400, 'Reação inválida.');
        shareAccess(share.id, user.id);
        if (active) run('INSERT OR IGNORE INTO appreciations VALUES (?, ?)', share.id, user.id);
        else run('DELETE FROM appreciations WHERE share_id = ? AND user_id = ?', share.id, user.id);
        return { ok: true };
      }
      if (method === 'POST' && resource === 'contributions' && resourceId) {
        const input = await readJson(request);
        const body = text(input.body, 4000);
        requireValue(body, 400, 'Escreva o comentário.');
        shareAccess(share.id, user.id);
        transaction(() => {
          const changed = run("UPDATE contributions SET body = ? WHERE id = ? AND share_id = ? AND author = ? AND body <> 'Contribuição removida.'",
            body, resourceId, share.id, user.id);
          requireValue(changed.changes === 1, 403, 'Cada pessoa pode editar apenas a própria contribuição.');
          history(share.id, user.id, 'edited');
        });
        return { ok: true };
      }
      if (method === 'POST' && resource === 'contributions' && !resourceId) {
        requireValue(share.role !== 'reader', 403, 'Você tem acesso somente para leitura.');
        rate(request, 'contributions', 20);
        const input = await readJson(request, archiveLimit + 64_000);
        const receipt = operation(user.id, `contribution:${share.id}`, input.requestKey);
        if (receipt.previous) return { id: receipt.previous };
        const body = text(input.body, 4000);
        const archive = input.archive ? validArchive(input.archive) : null;
        const reply = input.replyTo || null;
        const id = randomUUID();
        transaction(() => {
          requireValue(shareAccess(share.id, user.id).role !== 'reader', 403, 'Você tem acesso somente para leitura.');
          requireValue(body || archive, 400, 'Escreva um relato ou anexe uma memória.');
          const parent = reply && get('SELECT author FROM contributions WHERE share_id = ? AND id = ?', share.id, reply);
          requireValue(!reply || (parent && !blocked(user.id, parent.author)), 404, 'Comentário indisponível.');
          if (archive) enforceQuota(user.id, archive);
          run('INSERT INTO contributions VALUES (?, ?, ?, ?, ?, ?, ?)', id, share.id, user.id, body, archive, reply, Date.now());
          history(share.id, user.id, 'added');
          notify(share.owner, user.id, 'contribution', share.id);
          for (const participant of list('SELECT user_id FROM participants WHERE share_id = ?', share.id)) {
            notify(participant.user_id, user.id, 'contribution', share.id);
          }
          receipt.record?.(id);
        });
        return { id };
      }
      if (method === 'DELETE' && !resource) {
        requireValue(share.role === 'owner', 403, 'Somente quem criou a memória pode encerrar o compartilhamento.');
        requireValue(!get('SELECT 1 FROM contributions WHERE share_id = ? AND author <> ? AND archive IS NOT NULL', share.id, user.id), 409,
          'Esta memória contém arquivos de participantes. Revogue o acesso para encerrar o compartilhamento.');
        run('DELETE FROM shares WHERE id = ?', share.id);
        return { ok: true };
      }
    }
    throw new HttpError(404, 'Página indisponível.');
  }

  const server = createServer({ requestTimeout: 60_000, headersTimeout: 12_000 }, async (request, response) => {
    const origin = request.headers.origin;
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Vary', 'Origin');
    let status = 200;
    let result;
    try {
      requireValue(!origin || origins.includes(origin), 403, 'Origem sem acesso.');
      if (origin) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Access-Control-Allow-Credentials', 'true');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-RecordAI-Account');
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      }
      if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
      const url = new URL(request.url, 'http://localhost');
      result = await route(request, response, url.pathname, url.searchParams);
    } catch (error) {
      status = error instanceof HttpError ? error.status : 500;
      result = { error: status === 500 ? 'O serviço não conseguiu concluir a solicitação.' : error.message };
    }
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(result));
  });
  const expiration = setInterval(() => {
    run('DELETE FROM shares WHERE id IN (SELECT share_id FROM post_presentation WHERE expires_at <= ?)', Date.now());
  }, 60_000);
  expiration.unref();
  server.on('close', () => { clearInterval(expiration); db.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const recoveryFrom = process.env.RECORDAI_RECOVERY_FROM;
  const recoveryKey = process.env.RESEND_API_KEY;
  const sendRecovery = recoveryFrom && recoveryKey ? async (to, token) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${recoveryKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: recoveryFrom, to: [to], subject: 'Recuperação da conta RecordAI',
        text: `Use este código no RecordAI em até 20 minutos:\n\n${token}\n\nSe você não solicitou a recuperação, ignore esta mensagem.` }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new HttpError(503, 'O envio de recuperação falhou. Tente mais tarde.');
  } : undefined;
  const server = createAccountServer({
    filename: resolve(process.env.RECORDAI_ACCOUNT_DB || '.recordai/accounts.sqlite'),
    origins: (process.env.RECORDAI_ACCOUNT_ORIGINS || 'http://localhost:8081,http://127.0.0.1:8081').split(',').map(item => item.trim()).filter(Boolean),
    secure: process.env.RECORDAI_ACCOUNT_SECURE === '1', sendRecovery,
  });
  const port = Number(process.env.RECORDAI_ACCOUNT_PORT || '8788');
  server.listen(port, '127.0.0.1', () => process.stdout.write(`Contas RecordAI em 127.0.0.1:${port}\n`));
}
