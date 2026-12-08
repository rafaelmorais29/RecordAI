import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { errorText } from '../hooks/use-diary';
import { api, type Account } from '../lib/accounts';
import type { Attachment } from '../lib/diary';
import { readBase64 } from '../lib/media';
import type { SocialProfileBundle, SocialProfileData } from '../lib/social';
import { Action, Empty, Feedback, Field, journalFont, type Palette } from './diary-ui';
import { MediaTile } from './memory-media';
import { PostPoster, SocialAvatar, type SocialLinks } from './social-edition';

type LocalMemory = { id: string; files: Attachment[]; title: string };
type ViewMode = 'recordações' | 'linha do tempo' | 'álbuns' | 'arquivo';
const tabs: ViewMode[] = ['recordações', 'linha do tempo', 'álbuns', 'arquivo'];

async function avatarFrom(asset: ImagePicker.ImagePickerAsset) {
  if (Platform.OS === 'web') {
    const source = await createImageBitmap(await (await fetch(asset.uri)).blob());
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 320;
      const renderer = canvas.getContext('2d');
      if (!renderer) throw new Error('O navegador não conseguiu preparar a foto.');
      const side = Math.min(source.width, source.height);
      renderer.drawImage(source, (source.width - side) / 2, (source.height - side) / 2, side, side, 0, 0, 320, 320);
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally { source.close(); }
  }
  const mime = asset.mimeType || 'image/jpeg';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('Escolha uma foto JPEG, PNG ou WebP.');
  return `data:${mime};base64,${await readBase64(asset.uri, 195 * 1024)}`;
}

export function SocialProfile({ id, account, colors, links, local, localAlbums, openLocal, openAlbum, onEditLocal,
  onSaved, onPeople, onSettings, onChat, onBack, onUpdated }: {
  id: string; account: Account; colors: Palette; links: SocialLinks; local: LocalMemory[];
  localAlbums: { id: string; title: string }[]; openLocal: (id: string) => void; openAlbum: (id: string) => void;
  onEditLocal: () => void; onSaved: () => void; onPeople: () => void; onSettings: () => void;
  onChat: (id: string) => void; onBack: () => void; onUpdated: (profile: Account) => void;
}) {
  const [bundle, setBundle] = useState<SocialProfileBundle>();
  const [edit, setEdit] = useState<SocialProfileData>();
  const [mode, setMode] = useState<ViewMode>('recordações');
  const [collection, setCollection] = useState<{ label: string; kind: 'album' | 'place' }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const own = id === account.id;
  const profile = bundle?.profile;

  useEffect(() => {
    let active = true;
    setBundle(undefined);
    setNotice('');
    setMode('recordações');
    setCollection(undefined);
    setEdit(undefined);
    void api<SocialProfileBundle>(`/social/profile/${id}`).then(value => {
      if (active) setBundle(value);
    }).catch(error => { if (active) setNotice(errorText(error)); });
    return () => { active = false; };
  }, [id]);

  async function run(job: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try { await job(); }
    catch (error) { setNotice(errorText(error)); }
    finally { setBusy(false); }
  }
  const published = bundle?.posts || [];
  const collections = [...new Set(published.flatMap(post => post.album ? [post.album] : []))];
  const places = [...new Set(published.flatMap(post => post.location ? [post.location] : []))]
    .filter(place => published.filter(post => post.location === place).length > 1);
  const posts = published.filter(post => !collection || collection.label === (collection.kind === 'album' ? post.album : post.location));

  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    {!own && <Action label="Voltar ao feed" icon="arrow-back" colors={colors} onPress={onBack} />}
    <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
    {!profile ? (!notice && <ActivityIndicator color={colors.accent} />) : <>
      <View style={[styles.cover, { backgroundColor: colors.soft }]}>
        <View style={[styles.coverEdge, { backgroundColor: colors.accent }]} />
        <SocialAvatar account={profile} colors={colors} size={91} />
        <Text accessibilityRole="header" style={[styles.name, { color: colors.ink }]}>{profile.name}</Text>
        <Text style={[styles.handle, { color: colors.accent }]}>@{profile.username}</Text>
        {!!profile.bio && <Text style={[styles.bio, { color: colors.ink }]}>{profile.bio}</Text>}
        <Text style={[styles.meta, { color: colors.muted }]}>No RecordAI desde {new Date(profile.joinedAt).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</Text>
      </View>
      <View style={styles.actions}>
        {own ? <>
          <Action label="Editar perfil" icon="pencil-outline" colors={colors} tone="primary" onPress={() => setEdit(profile)} />
          <Action label="Amigos e círculos" icon="people-outline" colors={colors} onPress={onPeople} />
          <Action label="Guardadas" icon="bookmark-outline" colors={colors} onPress={onSaved} />
          <Action label="Ajustes" icon="settings-outline" colors={colors} onPress={onSettings} />
        </> : <Action label="Conversar" icon="chatbubble-outline" tone="primary" colors={colors} onPress={() => run(async () => {
          const current = await api<{ threads: { id: string; people: Account[] }[] }>('/social/conversations');
          const direct = current.threads.find(item => item.people.length === 2 && item.people.some(person => person.id === id));
          const channel = direct || await api<{ id: string }>('/social/conversations', { method: 'POST', body: { ids: [id] } });
          onChat(channel.id);
        })} />}
      </View>
      {edit && <View style={[styles.edit, { borderColor: colors.border }]}>
        <Field label="Nome no perfil social" value={edit.name} maxLength={90} colors={colors} onChangeText={name => setEdit({ ...edit, name })} />
        <Field label="Biografia" value={edit.bio} multiline maxLength={500} colors={colors} onChangeText={bio => setEdit({ ...edit, bio })} />
        <Text style={[styles.meta, { color: colors.muted }]}>Amigos e quem recebe suas recordações podem ver este perfil.</Text>
        {edit.avatar && <Image source={edit.avatar} style={styles.thumb} />}
        <View style={styles.actions}>
          <Action label="Escolher foto de perfil" icon="image-outline" colors={colors} disabled={busy} onPress={() => run(async () => {
            const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.45 });
            if (!result.canceled) setEdit({ ...edit, avatar: await avatarFrom(result.assets[0]) });
          })} />
          {!!edit.avatar && <Action label="Remover foto" colors={colors} onPress={() => setEdit({ ...edit, avatar: null })} />}
          <Action label="Salvar perfil social" colors={colors} tone="primary" disabled={busy || edit.name.trim().length < 3} onPress={() => run(async () => {
            const updated = await api<{ profile: SocialProfileData }>('/social/profile', { method: 'POST', body: { name: edit.name, bio: edit.bio, avatar: edit.avatar || null } });
            setBundle(current => current ? { ...current, profile: updated.profile } : current);
            onUpdated(updated.profile);
            setEdit(undefined);
          })} />
          <Action label="Cancelar" colors={colors} onPress={() => setEdit(undefined)} />
        </View>
      </View>}
      <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
        {tabs.filter(tab => own || tab !== 'arquivo').map(tab => (
          <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: mode === tab }} onPress={() => { setMode(tab); setCollection(undefined); }}
            style={[styles.tab, { borderBottomColor: mode === tab ? colors.accent : colors.border }]}>
            <Text style={{ color: mode === tab ? colors.ink : colors.muted, fontWeight: mode === tab ? '800' : '500', textTransform: 'capitalize' }}>{tab}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {mode === 'arquivo' ? <>
        <View style={styles.actions}><Action label="Personalizar perfil local" icon="person-outline" colors={colors} onPress={onEditLocal} /></View>
        {!local.length && <Empty icon="lock-closed-outline" colors={colors} title="Seu arquivo está vazio" />}
        <View style={styles.grid}>
          {local.slice(0, 24).map(item => item.files.length ? <View style={styles.localTile} key={item.id}>
            <MediaTile file={item.files[0]} onPress={() => openLocal(item.id)} style={styles.localImage} />
          </View> : <Pressable key={item.id} accessibilityRole="button" onPress={() => openLocal(item.id)}
            style={[styles.localTile, styles.textTile, { backgroundColor: colors.soft }]}><Text style={{ color: colors.ink }}>{item.title}</Text></Pressable>)}
        </View>
      </> : mode === 'álbuns' ? <>
        <View style={styles.actions}>
          {collections.map(name => <Action key={name} label={name} icon="albums-outline" colors={colors}
            tone={collection?.kind === 'album' && collection.label === name ? 'primary' : undefined}
            onPress={() => setCollection(value => value?.kind === 'album' && value.label === name ? undefined : { label: name, kind: 'album' })} />)}
          {own && localAlbums.map(album => <Action key={album.id} label={album.title} icon="lock-closed-outline" colors={colors} onPress={() => openAlbum(album.id)} />)}
        </View>
        {!!places.length && <>
          <Text accessibilityRole="header" style={[styles.timelineTitle, { color: colors.ink }]}>Coleções por lugar</Text>
          <View style={styles.actions}>
            {places.map(place => <Action key={place} label={place} icon="location-outline" colors={colors}
              tone={collection?.kind === 'place' && collection.label === place ? 'primary' : undefined}
              onPress={() => setCollection(value => value?.kind === 'place' && value.label === place ? undefined : { label: place, kind: 'place' })} />)}
          </View>
        </>}
        {!collections.length && !places.length && (!own || !localAlbums.length) && <Empty icon="albums-outline" colors={colors} title="Nenhum álbum disponível" />}
        {!!collection && posts.map(post => <PostPoster key={post.id} post={post} colors={colors} onOpen={() => links.onPost(post.id)} />)}
      </> : mode === 'linha do tempo' ? <>
        {!posts.length && <Empty icon="time-outline" colors={colors} title="Nenhuma recordação disponível" />}
        {posts.map(post => <Pressable key={post.id} style={[styles.timeline, { borderColor: colors.border }]} accessibilityRole="button"
          onPress={() => links.onPost(post.id)}>
          <Text style={[styles.meta, { color: colors.accent }]}>{new Date(`${post.eventDay}T12:00:00`).toLocaleDateString('pt-BR')}</Text>
          <Text style={[styles.timelineTitle, { color: colors.ink }]}>{post.title}</Text>
        </Pressable>)}
      </> : <>
        {!posts.length && <Empty icon="images-outline" colors={colors} title="Nenhuma recordação disponível" />}
        <View style={styles.masonry}>{[0, 1].map(column => <View key={column} style={styles.column}>
          {posts.filter((_, index) => index % 2 === column).map((post, index) =>
            <PostPoster key={post.id} post={post} colors={colors} tall={(index + column) % 3 === 0} onOpen={() => links.onPost(post.id)} />)}
        </View>)}</View>
      </>}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 820, alignSelf: 'center', padding: 19, paddingBottom: 44, gap: 12 },
  cover: { padding: 22, paddingTop: 25, gap: 6, position: 'relative', overflow: 'hidden' },
  coverEdge: { height: 4, position: 'absolute', top: 0, left: 0, right: 0 },
  name: { fontFamily: journalFont, fontSize: 43, letterSpacing: -1.7, lineHeight: 48, marginTop: 4 },
  handle: { fontSize: 14, fontWeight: '800' },
  bio: { fontSize: 16, lineHeight: 23, maxWidth: 510 },
  meta: { fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  edit: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 12, gap: 6 },
  thumb: { width: 68, height: 68, borderRadius: 34 },
  tabs: { flexDirection: 'row' },
  tab: { paddingVertical: 12, paddingHorizontal: 12, borderBottomWidth: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  localTile: { width: '31%', aspectRatio: 1 },
  localImage: { width: '100%', height: '100%', borderRadius: 2 },
  textTile: { justifyContent: 'center', padding: 9 },
  masonry: { flexDirection: 'row', gap: 9 },
  column: { flex: 1, minWidth: 0 },
  timeline: { borderBottomWidth: StyleSheet.hairlineWidth, gap: 6, paddingVertical: 12 },
  timelineTitle: { fontFamily: journalFont, fontSize: 24 },
});
