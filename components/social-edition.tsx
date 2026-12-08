import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';

import { errorText } from '../hooks/use-diary';
import { api, type Account } from '../lib/accounts';
import { localDay, type Attachment } from '../lib/diary';
import { readFeed, sharedMemory, type SocialPost } from '../lib/social';
import { Action, ArchiveMark, Feedback, journalFont, type Palette } from './diary-ui';

type Preview = { id: string; uri: string };
export type SocialLinks = {
  onPost: (id: string) => void; onProfile: (id: string) => void; onSend: (id: string) => void;
  openMedia: (files: Attachment[], index: number) => void;
};

const dayText = (value: string | number) => new Date(typeof value === 'string' ? `${value}T12:00:00` : value)
  .toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });

export function SocialAvatar({ account, colors, size = 42, onPress }: {
  account: Pick<Account, 'name' | 'avatar'>; colors: Palette; size?: number; onPress?: () => void;
}) {
  const initials = account.name.trim().split(/\s+/).slice(0, 2).map(value => value.charAt(0)).join('').toLocaleUpperCase('pt-BR');
  const content = account.avatar
    ? <Image source={account.avatar} contentFit="cover" style={StyleSheet.absoluteFill} />
    : <Text style={{ fontSize: size * 0.33, fontWeight: '800', color: colors.accent }}>{initials || 'R'}</Text>;
  const style = [styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.soft }];
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={`Abrir perfil de ${account.name}`} style={style} onPress={onPress}>
    {content}
  </Pressable> : <View style={style}>{content}</View>;
}

function usePreviews(id: string, enabled: boolean, poster: boolean) {
  const [previews, setPreviews] = useState<Preview[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void api<{ previews: Preview[] }>(`/social/post/${id}/previews${poster ? '?poster=1' : ''}`).then(response => {
      if (active) setPreviews(response.previews);
    }).catch(() => { if (active) setPreviews([]); });
    return () => { active = false; };
  }, [id, enabled, poster]);
  return previews;
}

function Spread({ post, colors, onTile, poster = false, tall = false }: {
  post: SocialPost; colors: Palette; onTile: (index: number) => void; poster?: boolean; tall?: boolean;
}) {
  const actual = post.files.flatMap((file, index) => file.type === 'image' || file.type === 'video' ? [{ ...file, index }] : []);
  const count = actual.length;
  const previews = usePreviews(post.id, actual.some(file => file.type === 'image'), poster);
  const limit = poster ? 1 : Math.min(count, 4);
  const cells = actual.slice(0, limit);
  const { width } = useWindowDimensions();
  const size = poster ? (tall ? 0.76 : 1.22) : count === 1 ? 1.4 : count === 2 ? (width >= 1050 ? 2.1 : 1.65) : 1.55;

  function tile(cell: typeof cells[number], position: number, style = styles.cell) {
    const source = previews.find(photo => photo.id === cell.id);
    return <Pressable key={cell.id + cell.index} accessibilityRole="button"
      accessibilityLabel={cell.name || (cell.type === 'video' ? 'Abrir vídeo' : `Abrir mídia ${position + 1}`)}
      onPress={() => onTile(cell.index)} style={[style, { backgroundColor: colors.matte }]}>
      {source ? <Image source={source.uri} style={StyleSheet.absoluteFill} contentFit={poster ? 'cover' : 'contain'} recyclingKey={cell.id} />
        : <Ionicons name={cell.type === 'video' ? 'play-circle-outline' : 'image-outline'} size={cell.type === 'video' ? 39 : 29} color={colors.accent} />}
      {!poster && count > 4 && position === 3 && <View style={styles.extra}><Text style={styles.extraText}>+{count - 4}</Text></View>}
    </Pressable>;
  }

  if (!count) {
    if (!poster) return null;
    return <Pressable accessibilityRole="button" accessibilityLabel={post.title} onPress={() => onTile(0)}
      style={[styles.paperPoster, { backgroundColor: colors.soft, aspectRatio: size }]}>
      <ArchiveMark color={colors.accent} size={22} />
      <Text numberOfLines={4} style={[styles.paperTitle, { color: colors.ink }]}>{post.title}</Text>
    </Pressable>;
  }
  return <View style={[styles.spread, { aspectRatio: size }]}>
    {limit <= 2 ? <View style={styles.band}>{cells.map((cell, index) => tile(cell, index, index === 0 && limit === 2 ? styles.leading : styles.cell))}</View>
      : limit === 3 ? <View style={styles.band}>
        {tile(cells[0], 0, styles.leading)}
        <View style={styles.stack}>{tile(cells[1], 1)}{tile(cells[2], 2)}</View>
      </View> : <View style={styles.stack}>
        <View style={styles.band}>{tile(cells[0], 0)}{tile(cells[1], 1)}</View>
        <View style={styles.band}>{tile(cells[2], 2)}{tile(cells[3], 3)}</View>
      </View>}
  </View>;
}

function SocialArticle({ post, colors, links, onTag, onChanged }: {
  post: SocialPost; colors: Palette; links: SocialLinks; onTag: (tag: string) => void; onChanged: (post: SocialPost) => void;
}) {
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  async function action(task: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    setNotice('');
    try { await task(); }
    catch (error) { setNotice(errorText(error)); }
    finally { setWorking(false); }
  }
  function toggle(key: 'saved' | 'appreciated') {
    void action(async () => {
      await api(key === 'saved' ? `/social/post/${post.id}/saved` : `/shared/${post.id}/appreciation`,
        { method: 'POST', body: { active: !post[key] } });
      onChanged({ ...post, [key]: !post[key] });
    });
  }
  return <View style={[styles.article, { borderBottomColor: colors.border }]}>
    <View style={styles.byline}>
      <SocialAvatar account={post.author} colors={colors} onPress={() => links.onProfile(post.author.id)} />
      <Pressable accessibilityRole="button" accessibilityLabel={`Perfil de ${post.author.name}`} onPress={() => links.onProfile(post.author.id)} style={styles.flex}>
        <Text style={[styles.author, { color: colors.ink }]}>{post.author.name}</Text>
        <Text style={[styles.caption, { color: colors.muted }]}>@{post.author.username}{post.location ? ` · ${post.location}` : ''}</Text>
      </Pressable>
      <Action label="Participantes da memória" compact icon="people-outline" colors={colors} onPress={() => links.onPost(post.id)} />
    </View>
    <Spread post={post} colors={colors} onTile={index => action(async () => {
      const { memory } = await sharedMemory(`/shared/${post.id}/archive`);
      if (memory.arquivos.length) links.openMedia(memory.arquivos, index);
      else links.onPost(post.id);
    })} />
    <View style={styles.articleText}>
      <Text style={[styles.caption, { color: colors.muted }]}>
        {post.expiresAt ? `Momento · até ${new Date(post.expiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`
          : `Compartilhada em ${dayText(post.createdAt)}${localDay(new Date(post.createdAt)) !== post.eventDay ? ` · Aconteceu em ${dayText(post.eventDay)}` : ''}`}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Abrir ${post.title}`} onPress={() => links.onPost(post.id)}>
        <Text accessibilityRole="header" style={[styles.postTitle, { color: colors.ink }]}>{post.title}</Text>
      </Pressable>
      {!!post.story && <Text numberOfLines={5} style={[styles.story, { color: colors.ink }]}>{post.story}</Text>}
      {!!post.tags.length && <View style={styles.tagRow}>{post.tags.slice(0, 6).map((name, index) => (
        <Pressable key={name + index} accessibilityRole="button" onPress={() => onTag(name)} style={styles.tag}>
          <Text style={[styles.caption, { color: colors.accent }]}>{name}</Text>
        </Pressable>
      ))}</View>}
    </View>
    <View style={styles.actions}>
      <Action label={post.appreciated ? 'Remover carinho' : 'Guardar com carinho'} compact icon={post.appreciated ? 'heart' : 'heart-outline'}
        colors={colors} disabled={working} onPress={() => toggle('appreciated')} />
      <Action label="Comentários" compact icon="chatbubble-outline" colors={colors} onPress={() => links.onPost(post.id)} />
      <Action label="Enviar memória na conversa" compact icon="paper-plane-outline" colors={colors} onPress={() => links.onSend(post.id)} />
      <View style={styles.flex} />
      <Action label={post.saved ? 'Remover das memórias guardadas' : 'Guardar memória'} compact icon={post.saved ? 'bookmark' : 'bookmark-outline'}
        colors={colors} disabled={working} onPress={() => toggle('saved')} />
    </View>
    <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
  </View>;
}

export function SocialEdition({ colors, section, query, setQuery, links, onNew, onMoment, onPeople, onArchive, onAI }: {
  colors: Palette; section: 'feed' | 'explore' | 'saved'; query: string; setQuery: (value: string) => void;
  links: SocialLinks; onNew: () => void; onMoment: () => void; onPeople: () => void; onArchive: () => void; onAI?: () => void;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= 860;
  const [mode, setMode] = useState<'feed' | 'moments'>('feed');
  const [items, setItems] = useState<SocialPost[]>([]);
  const [moments, setMoments] = useState<SocialPost[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(true);
  const [people, setPeople] = useState<Account[]>([]);
  const [refresh, setRefresh] = useState(0);
  const pending = useRef(false);
  const generation = useRef(0);
  const currentMode = section === 'saved' ? 'saved' : section === 'explore' ? 'feed' : mode;
  const earliestExpiration = [...moments, ...(currentMode === 'moments' ? items : [])]
    .reduce((earliest, post) => Math.min(earliest, post.expiresAt || Infinity), Infinity);

  useEffect(() => {
    if (!Number.isFinite(earliestExpiration)) return;
    const timeout = setTimeout(() => {
      const now = Date.now();
      const available = (post: SocialPost) => !post.expiresAt || post.expiresAt > now;
      setMoments(current => current.filter(available));
      setItems(current => current.filter(available));
    }, Math.max(0, earliestExpiration - Date.now()) + 25);
    return () => clearTimeout(timeout);
  }, [earliestExpiration]);

  useEffect(() => {
    const turn = ++generation.current;
    pending.current = false;
    setBusy(true);
    setNotice('');
    setNext(null);
    setPeople([]);
    const debounce = setTimeout(() => {
      void readFeed(currentMode, section === 'explore' ? query.trim() : '').then(data => {
        if (generation.current !== turn) return;
        setItems(data.items);
        setNext(data.next);
      }).catch(error => {
        if (generation.current !== turn) return;
        setItems([]);
        setNotice(errorText(error));
      }).finally(() => { if (generation.current === turn) setBusy(false); });
      if (section === 'feed') void readFeed('moments').then(data => {
        if (generation.current === turn) setMoments(data.items.slice(0, 8));
      }).catch(() => { if (generation.current === turn) setMoments([]); });
      if (section === 'explore' && query.trim()) {
        void api<{people: Account[]}>(`/social/people?q=${encodeURIComponent(query.trim())}`).then(data => {
          if (generation.current === turn) setPeople(data.people);
        }).catch(() => { if (generation.current === turn) setPeople([]); });
      }
    }, section === 'explore' ? 230 : 0);
    const active = generation;
    return () => { clearTimeout(debounce); active.current++; };
  }, [currentMode, query, refresh, section]);

  function more() {
    if (!next || pending.current || busy) return;
    const turn = generation.current;
    pending.current = true;
    void readFeed(currentMode, section === 'explore' ? query.trim() : '', next).then(data => {
      if (generation.current !== turn) return;
      setItems(current => [...current, ...data.items.filter(item => !current.some(post => post.id === item.id))]);
      setNext(data.next);
    }).catch(error => {
      if (generation.current === turn) setNotice(errorText(error));
    }).finally(() => { if (generation.current === turn) pending.current = false; });
  }

  const title = section === 'explore' ? 'Explorar' : section === 'saved' ? 'Guardadas' : 'Entre nós';
  const first = items[0];
  const related = section === 'feed' && mode === 'feed' && first && items.slice(1).find(post =>
    (first.location && first.location === post.location) || (first.album && first.album === post.album) ||
    first.tags.some(tag => post.tags.includes(tag)));
  const header = <>
    <View style={styles.masthead}>
      <View style={styles.flex}>
        <Text accessibilityRole="header" style={[styles.title, wide && styles.titleWide, { color: colors.ink }]}>{title}<Text style={{ color: colors.accent }}>.</Text></Text>
        <Text style={[styles.subhead, { color: colors.muted }]}>{section === 'explore'
          ? 'Lembranças, pessoas e coleções do seu círculo.' : section === 'saved' ? 'Memórias compartilhadas que você quis guardar.' : 'O que merece ser lembrado junto.'}</Text>
      </View>
      <Action compact label="Atualizar" icon="refresh-outline" colors={colors} onPress={() => setRefresh(value => value + 1)} />
    </View>
    <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
    {section === 'explore' && <>
      <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        <Ionicons name="search-outline" size={21} color={colors.accent} />
        <TextInput accessibilityLabel="Buscar recordações" placeholder="Pessoas, lugares ou lembranças" placeholderTextColor={colors.muted}
          value={query} onChangeText={setQuery} style={[styles.searchText, { color: colors.ink }]} />
        {!!query && <Action compact label="Limpar busca" icon="close" colors={colors} onPress={() => setQuery('')} />}
      </View>
      <View style={styles.actions}>
        <Action label="Amigos e círculos" icon="people-outline" colors={colors} onPress={onPeople} />
        <Action label="Meu arquivo de memórias" icon="albums-outline" colors={colors} onPress={onArchive} />
        {!!onAI && <Action label="Perguntar ao meu diário" icon="sparkles-outline" colors={colors} onPress={onAI} />}
      </View>
      {!!people.length && <>
        <Text accessibilityRole="header" style={[styles.sectionName, { color: colors.ink }]}>Pessoas</Text>
        <View style={styles.actions}>{people.map(person => <Pressable key={person.id} accessibilityRole="button" accessibilityLabel={person.name}
          onPress={() => links.onProfile(person.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 6 }}>
          <SocialAvatar account={person} colors={colors} />
          <Text style={{ color: colors.ink }}>{person.name}</Text>
        </Pressable>)}</View>
      </>}
    </>}
    {section === 'feed' && <>
      <View style={[styles.sectionTitle, { borderTopColor: colors.border }]}>
        <Text accessibilityRole="header" style={[styles.sectionName, { color: colors.ink }]}>Momentos</Text>
        <Action label="Criar momento" icon="add" colors={colors} onPress={onMoment} />
      </View>
      {!!moments.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {moments.map(item => <View key={item.id} style={styles.stripItem}>
          <Spread post={item} poster tall colors={colors} onTile={() => links.onPost(item.id)} />
          <Text numberOfLines={1} style={[styles.caption, { color: colors.muted }]}>{item.author.name}</Text>
        </View>)}
      </ScrollView>}
      <View style={[styles.sectionTitle, { borderTopColor: colors.border }]}>
        <View style={styles.actions}>
          <Action label="Recordações" colors={colors} tone={mode === 'feed' ? 'primary' : undefined} onPress={() => setMode('feed')} />
          <Action label="Momentos recentes" colors={colors} tone={mode === 'moments' ? 'primary' : undefined} onPress={() => setMode('moments')} />
        </View>
      </View>
      {mode === 'feed' && items.filter(item => item.updatedAt && item.updatedAt > item.createdAt).slice(0, 2).map(item => (
        <Action key={item.id} label={`Nova contribuição · ${item.title}`} icon="layers-outline" colors={colors} onPress={() => links.onPost(item.id)} />
      ))}
    </>}
  </>;

  const empty = busy ? <ActivityIndicator color={colors.accent} style={{ margin: 25 }} accessibilityLabel="Carregando recordações" />
    : <View style={[styles.emptyStage, { backgroundColor: colors.soft }]}>
      <ArchiveMark size={35} color={colors.accent} />
      <Text style={[styles.emptyTitle, { color: colors.ink }]}>{section === 'saved' ? 'Nenhuma memória guardada.'
        : section === 'explore' && query ? 'Nenhuma lembrança encontrada.'
          : mode === 'moments' ? 'Nenhum momento disponível.' : 'Este espaço começa com vocês.'}</Text>
      <Text style={[styles.subhead, { color: colors.muted }]}>{section === 'saved' ? 'Use o marcador de uma recordação para reencontrá-la aqui.'
        : section === 'explore' && query ? 'Experimente outro nome, lugar ou palavra.'
          : 'Convide pessoas próximas ou compartilhe uma lembrança com seu círculo.'}</Text>
      {section !== 'saved' && !query && <View style={styles.actions}>
        <Action label={mode === 'moments' ? 'Criar meu momento' : 'Recordar um momento'} icon="add" tone="primary" colors={colors} onPress={mode === 'moments' ? onMoment : onNew} />
        <Action label="Encontrar amigos" icon="people-outline" colors={colors} onPress={onPeople} />
      </View>}
    </View>;

  if (section === 'explore') return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, styles.explore]}>
    {header}
    {!items.length ? empty : <View style={styles.masonry}>
      {[0, 1].map(column => <View key={column} style={styles.stack}>
        {items.filter((_, index) => index % 2 === column).map((item, index) => <PostPoster key={item.id} post={item} colors={colors}
          tall={(index + column) % 3 !== 1} onOpen={() => links.onPost(item.id)} />)}
      </View>)}
    </View>}
    {!!next && <Action label="Explorar mais memórias" icon="arrow-down" colors={colors} onPress={more} />}
  </ScrollView>;

  return <FlatList key={currentMode} data={items} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
    keyExtractor={item => item.id} initialNumToRender={4} maxToRenderPerBatch={4} windowSize={5}
    ListHeaderComponent={header} ListEmptyComponent={empty} onEndReached={more} onEndReachedThreshold={0.4}
    ListFooterComponent={next ? <Action label="Carregar mais recordações" colors={colors} onPress={more} /> : null}
    renderItem={({ item, index }) => <>
      <SocialArticle post={item} colors={colors} links={links}
        onTag={setQuery} onChanged={post => setItems(current => current.flatMap(previous => previous.id !== post.id ? [previous]
          : section === 'saved' && !post.saved ? [] : [post]))} />
      {index === 0 && related && <Action label={`Lembrança relacionada · ${related.title}`} icon="layers-outline" colors={colors}
        onPress={() => links.onPost(related.id)} />}
    </>} />;
}

export function PostPoster({ post, colors, tall, onOpen }: { post: SocialPost; colors: Palette; tall?: boolean; onOpen: () => void }) {
  return <View style={styles.poster}>
    <Spread post={post} colors={colors} poster tall={tall} onTile={onOpen} />
    <Pressable accessibilityRole="button" onPress={onOpen}>
      <Text numberOfLines={2} style={[styles.posterTitle, { color: colors.ink }]}>{post.title}</Text>
      <Text numberOfLines={1} style={[styles.caption, { color: colors.muted }]}>{post.author.name} · {dayText(post.eventDay)}</Text>
    </Pressable>
  </View>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 758, alignSelf: 'center', paddingHorizontal: 19, paddingTop: 18, paddingBottom: 38 },
  explore: { maxWidth: 950 },
  masthead: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 22 },
  title: { fontFamily: journalFont, letterSpacing: -2.5, fontSize: 48, lineHeight: 55 },
  titleWide: { fontSize: 71, lineHeight: 76, letterSpacing: -4 },
  subhead: { fontSize: 15, lineHeight: 22, marginTop: 4 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 6, marginVertical: 4 },
  sectionName: { fontFamily: journalFont, fontSize: 26, letterSpacing: -0.8 },
  flex: { flex: 1, minWidth: 0 },
  strip: { gap: 8, paddingVertical: 8 },
  stripItem: { width: 106, gap: 5 },
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  article: { gap: 12, marginTop: 14, paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  byline: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  author: { fontSize: 16, fontWeight: '800' },
  caption: { fontSize: 12, lineHeight: 16 },
  spread: { width: '100%', overflow: 'hidden', borderRadius: 2 },
  band: { flex: 1, flexDirection: 'row', gap: 3 },
  stack: { flex: 1, gap: 3 },
  cell: { flex: 1, minWidth: 0, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  leading: { flex: 1.45, minWidth: 0, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  extra: { ...StyleSheet.absoluteFillObject, backgroundColor: '#190F0AAA', alignItems: 'center', justifyContent: 'center' },
  extraText: { color: '#FFF4E9', fontSize: 23, fontWeight: '800' },
  articleText: { gap: 5 },
  postTitle: { fontFamily: journalFont, fontSize: 30, lineHeight: 34, letterSpacing: -0.8 },
  story: { fontSize: 15, lineHeight: 23 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 11 },
  tag: { minHeight: 34, justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  paperPoster: { padding: 13, justifyContent: 'space-between', width: '100%', borderRadius: 2 },
  paperTitle: { fontFamily: journalFont, fontSize: 20, lineHeight: 24 },
  poster: { gap: 6, marginBottom: 16, flex: 1, minWidth: 0 },
  posterTitle: { fontFamily: journalFont, fontSize: 22, lineHeight: 25 },
  masonry: { flexDirection: 'row', gap: 12, marginTop: 18 },
  search: { minHeight: 49, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 11 },
  searchText: { minWidth: 0, flex: 1, fontSize: 16, paddingVertical: 10 },
  emptyStage: { padding: 24, marginTop: 17, gap: 10 },
  emptyTitle: { fontFamily: journalFont, fontSize: 32, lineHeight: 36, letterSpacing: -0.8 },
});
