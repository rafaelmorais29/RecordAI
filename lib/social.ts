import { api } from './accounts';
import { decodeBackup } from './backup';
import type { Account, SharedItem } from './accounts';

export type SocialMedia = { id: string; type: 'image' | 'video' | 'audio' | 'document'; name?: string };
export type SocialPost = SharedItem & {
  author: Account; story: string; location: string; tags: string[]; files: SocialMedia[];
  saved: boolean; appreciated: boolean; replies: number; updatedAt?: number | null;
};
export type PostPage = { items: SocialPost[]; next: string | null };
export type SocialProfileData = Account & { bio: string; joinedAt: number };
export type SocialProfileBundle = { profile: SocialProfileData; posts: SocialPost[]; friends: Account[] };
export type Thread = { id: string; name: string; people: Account[]; last?: string; updated?: number; unread?: number };
export type Message = { id: string; author: string; name: string; body: string; shareId?: string | null; attachment: number; createdAt: number };
export type Conversation = Thread & { messages: Message[]; before: string | null };

export function readFeed(mode: 'feed' | 'saved' | 'moments', query = '', after = '') {
  const params = new URLSearchParams({ mode, q: query, after });
  return api<PostPage>(`/social/feed?${params.toString()}`);
}

export async function sharedMemory(path: string) {
  const result = await api<{ archive: unknown }>(path);
  const contents = JSON.stringify(result.archive);
  const restored = await decodeBackup(contents, async uri => uri);
  const memory = Object.values(restored.memories)[0];
  if (!memory) throw new Error('O conteúdo desta memória está indisponível.');
  return { memory, contents };
}
