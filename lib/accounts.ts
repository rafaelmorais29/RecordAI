import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export type Account = { id: string; name: string; username: string; avatar?: string | null };
export type Session = { user: Account; expires: number };
type IssuedSession = Session & { token?: string };
export type Friend = Account & { status: 'pending' | 'accepted'; outgoing: 0 | 1 };
export type Circle = { id: string; name: string; ids: string[] };
export type ShareRole = 'owner' | 'reader' | 'contributor';
export type SharedItem = { id: string; owner: string; title: string; eventDay: string; createdAt: number; role: ShareRole; expiresAt?: number | null; album?: string | null };
export type Contribution = { id: string; author: string; name: string; body: string; replyTo?: string; attachment: number; createdAt: number };
export type SharedDetail = SharedItem & {
  creator: Account; people: (Account & { role: 'reader' | 'contributor' })[]; notes: Contribution[]; appreciated: boolean;
  history?: { id: string; actor: string; kind: 'added' | 'removed' | 'edited' | 'access'; createdAt: number; name: string }[];
};
export type AccountNotice = { id: string; kind: 'invite' | 'shared' | 'contribution'; shareId?: string; createdAt: number; readAt?: number; name: string; title?: string };

const secureKey = 'recordai.account.session';
const desktop = Platform.OS === 'web';
let nativeToken: string | null | undefined;
let activeAccount: string | undefined;
let onRevoked: (() => void) | undefined;

export class AccountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function watchRevoked(callback?: () => void) {
  onRevoked = callback;
}

function endpoint() {
  const configured = process.env.EXPO_PUBLIC_RECORDAI_ACCOUNT_URL?.trim();
  const localWeb = desktop && typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const sameOrigin = configured === '/api' && desktop && typeof window !== 'undefined';
  const address = sameOrigin ? new URL(configured, window.location.origin).href
    : configured || (localWeb ? `http://${window.location.hostname}:8788` : '');
  if (!address) throw new AccountError(503, 'O endereço do serviço de contas ainda precisa ser configurado.');
  const url = new URL(address);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new AccountError(503, 'Use HTTPS para conectar ao serviço de contas.');
  }
  return url.toString().replace(/\/$/, '');
}

async function requestHeaders(hasBody: boolean, publicRequest: boolean, sessionCheck: boolean) {
  const headers: Record<string, string> = {};
  if (hasBody) headers['Content-Type'] = 'application/json';
  if (!desktop) {
    headers['X-RecordAI-Native'] = '1';
    if (!publicRequest) {
      if (nativeToken === undefined) nativeToken = await SecureStore.getItemAsync(secureKey);
      if (nativeToken) headers.Authorization = `Bearer ${nativeToken}`;
    }
  }
  if (activeAccount && !publicRequest && !sessionCheck) headers['X-RecordAI-Account'] = activeAccount;
  return headers;
}

async function unpack<T>(status: number, value: string, publicRequest = false, sessionCheck = false): Promise<T> {
  let result: { error?: string };
  try { result = JSON.parse(value); }
  catch { throw new AccountError(status || 503, 'O serviço de contas devolveu uma resposta inválida.'); }
  if (status < 200 || status >= 300) {
    if (status === 401 && !publicRequest) {
      await clearLocalSession();
      if (!sessionCheck) onRevoked?.();
    }
    throw new AccountError(status, result.error || 'A solicitação não foi concluída.');
  }
  return result as T;
}

async function fetchApi<T>(path: string, { method = 'GET', body, publicRequest = false, sessionCheck = false }: {
  method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; publicRequest?: boolean; sessionCheck?: boolean;
} = {}): Promise<T> {
  const base = endpoint();
  const headers = await requestHeaders(body !== undefined, publicRequest, sessionCheck);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(base + path, {
      method, headers, credentials: desktop ? 'include' : 'omit', signal: controller.signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return await unpack<T>(response.status, await response.text(), publicRequest, sessionCheck);
  } catch (error) {
    if (error instanceof AccountError) throw error;
    throw new AccountError(503, 'O serviço de contas está indisponível. Tente novamente.');
  } finally {
    clearTimeout(timeout);
  }
}

async function clearLocalSession() {
  activeAccount = undefined;
  nativeToken = null;
  if (!desktop) await SecureStore.deleteItemAsync(secureKey);
}

export async function authenticate(mode: 'login' | 'register', fields: Record<string, string | boolean>) {
  const session = await fetchApi<IssuedSession>(`/account/${mode}`, { method: 'POST', body: fields, publicRequest: true });
  if (!desktop && session.token) {
    await SecureStore.setItemAsync(secureKey, session.token, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    nativeToken = session.token;
  }
  activeAccount = session.user.id;
  return { user: session.user, expires: session.expires };
}

export async function sessionNow() {
  try {
    const session = await fetchApi<Session>('/account/session', { sessionCheck: true });
    activeAccount = session.user.id;
    return session;
  } catch (error) {
    if (error instanceof AccountError && error.status === 401) return null;
    throw error;
  }
}

export async function signOut() {
  try { await fetchApi('/account/logout', { method: 'POST' }); }
  catch (error) { if (!(error instanceof AccountError && error.status === 401)) throw error; }
  finally { if (!desktop) await clearLocalSession(); }
  activeAccount = undefined;
}

export const resetAccount = (mode: 'recovery' | 'reset', body: Record<string, string>) =>
  fetchApi(`/account/${mode}`, { method: 'POST', body, publicRequest: true });

export const api = fetchApi;

export async function uploadShared<T>(path: string, body: unknown, onProgress: (value: number) => void) {
  const address = endpoint() + path;
  const headers = await requestHeaders(true, false, false);
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', address);
    request.withCredentials = desktop;
    request.timeout = 60_000;
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.min(100, Math.round(event.loaded * 100 / event.total)));
    };
    request.onload = () => { void unpack<T>(request.status, request.responseText).then(resolve, reject); };
    request.onerror = request.ontimeout = () => reject(new AccountError(503, 'O envio foi interrompido. Use o botão de envio para tentar novamente.'));
    request.send(JSON.stringify(body));
  });
}
