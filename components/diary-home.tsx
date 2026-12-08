import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, BackHandler, FlatList, Modal, PanResponder, Pressable, ScrollView, SectionList, StyleSheet,
  Text, TextInput, useColorScheme, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useDiary } from '../hooks/use-diary';
import { useMemoryAnalysis } from '../hooks/use-memory-analysis';
import { api, uploadShared, type Account, type AccountNotice } from '../lib/accounts';
import { decodeBackup, encodeBackup, mergeBackup } from '../lib/backup';
import { aiEndpoint, analyzeAttachment, askDiary, candidatesFor, type AiAnswer } from '../lib/diary-ai';
import {
  blankMemory, DAY_MS, emptyDiary, localDay, matches, monthLabel, newId, relatedIds, removeMemories, RETENTION_MS, richText, validDay,
  visibleIds, type Attachment, type Filters, type Memory, type PersonProfile,
} from '../lib/diary';
import { withDiary } from '../lib/diary-store';
import { keepMedia, mediaUri, readBackupFile, readBase64, saveBackupFile } from '../lib/media';
import { DiaryCalendar } from './diary-calendar';
import { Action, ArchiveMark, confirmAction, Empty, Feedback, Field, journalFont, palette, type IconName } from './diary-ui';
import { MemoryEditor } from './memory-editor';
import { FullMedia, MediaTile } from './memory-media';
import { MemoryReader } from './memory-reader';
import { PeopleArchive } from './people-archive';
import { PrivateShares, SocialNotices, SocialPeople } from './private-social';
import { ConversationScreen } from './conversation-screen';
import { SocialAvatar, SocialEdition, type SocialLinks } from './social-edition';
import { SocialProfile } from './social-profile';

type Page = 'feed' | 'explore' | 'home' | 'timeline' | 'calendar' | 'gallery' | 'favorites' | 'trash' | 'settings' | 'profile' | 'local-profile' | 'ai' | 'people' | 'shared' | 'activity' | 'retrospective' | 'chat' | 'saved-social';
type GalleryGroup = { field: 'pessoas' | 'localizacao' | 'categoria'; value: string };
const tabs: { id: Page; label: string; icon: IconName }[] = [
  { id: 'feed', label: 'Início', icon: 'home-outline' },
  { id: 'explore', label: 'Explorar', icon: 'compass-outline' },
  { id: 'home', label: 'Memórias', icon: 'albums-outline' },
  { id: 'profile', label: 'Perfil', icon: 'person-outline' },
];
const secondary: { id: Page; label: string; icon: IconName }[] = [
  { id: 'timeline', label: 'Linha do tempo', icon: 'book-outline' },
  { id: 'calendar', label: 'Calendário', icon: 'calendar-outline' },
  { id: 'gallery', label: 'Galeria', icon: 'images-outline' },
  { id: 'people', label: 'Pessoas', icon: 'people-outline' },
  { id: 'shared', label: 'Compartilhadas', icon: 'albums-outline' },
  { id: 'activity', label: 'Novidades', icon: 'notifications-outline' },
  { id: 'retrospective', label: 'Retrospectivas', icon: 'time-outline' },
  { id: 'favorites', label: 'Favoritos', icon: 'star-outline' },
  { id: 'trash', label: 'Amnésia', icon: 'archive-outline' },
  { id: 'settings', label: 'Ajustes', icon: 'settings-outline' },
];
const filtersDefault: Filters = { query: '', from: '', to: '', type: '' };
const dateLabel = (date: string) => validDay(date)
  ? new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }) : date;
const titleFor = (memory: Memory) => memory.titulo || 'Memória sem título';
const photoUri = (uri: string | null) => uri ? mediaUri(uri) : '';
const types: { id: Attachment['type']; label: string }[] = [
  { id: 'image', label: 'Fotos' }, { id: 'video', label: 'Vídeos' }, { id: 'audio', label: 'Áudios' }, { id: 'document', label: 'Anexos' },
];

export function DiaryHome({ account, onSignOut }: { account: Account; onSignOut: () => Promise<void> }) {
  const { diary, ready, busy, notice, setNotice, commit, run, reload } = useDiary(account.id);
  const analysis = useMemoryAnalysis();
  const memories = diary.memories;
  const system = useColorScheme();
  const dark = diary.theme.dark ?? system === 'dark';
  const colors = palette(dark, diary.theme.primary);
  const [page, setPage] = useState<Page>('feed');
  const [shareDraft, setShareDraft] = useState('');
  const [requestedShare, setRequestedShare] = useState('');
  const [readerId, setReaderId] = useState('');
  const [socialQuery, setSocialQuery] = useState('');
  const [profileId, setProfileId] = useState(account.id);
  const [chatItem, setChatItem] = useState('');
  const [threadId, setThreadId] = useState('');
  const [news, setNews] = useState(false);
  const [unreadChat, setUnreadChat] = useState(false);
  const [socialSelf, setSocialSelf] = useState(account);
  const [progress, setProgress] = useState<number>();
  const { width } = useWindowDimensions();
  const wide = width >= 1050;
  const [menu, setMenu] = useState(false);
  const [month, setMonth] = useState(() => new Date());
  const [retroYear, setRetroYear] = useState(String(new Date().getFullYear()));
  const [retroMonth, setRetroMonth] = useState('');
  const [day, setDay] = useState('');
  const [editor, setEditor] = useState<{ id: string; initial: Memory; existing: boolean; moment?: boolean }>();
  const [viewer, setViewer] = useState<{ files: Attachment[]; index: number }>();
  const [filters, setFilters] = useState(filtersDefault);
  const [showFilters, setShowFilters] = useState(false);
  const [group, setGroup] = useState<GalleryGroup>();
  const [albumId, setAlbumId] = useState('');
  const [albumTitle, setAlbumTitle] = useState('');
  const [manageAlbum, setManageAlbum] = useState(false);
  const [profile, setProfile] = useState<typeof diary.profile>();
  const [token, setToken] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  const [automaticAi, setAutomaticAi] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState<AiAnswer>();
  const [queryPrepared, setQueryPrepared] = useState<{ question: string; candidates: ReturnType<typeof candidatesFor> }>();

  const activeIds = useMemo(() => visibleIds(memories), [memories]);
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    activeIds.forEach(id => {
      const date = memories[id].date;
      result.set(date, (result.get(date) || 0) + 1);
    });
    return result;
  }, [activeIds, memories]);
  const invalidPeriod = Boolean(
    (filters.from && !validDay(filters.from)) || (filters.to && !validDay(filters.to)) ||
    (filters.from && filters.to && filters.from > filters.to),
  );
  const sections = useMemo(() => {
    const result = new Map<string, string[]>();
    if (invalidPeriod) return [];
    activeIds.filter(id => matches(memories[id], { ...filters, favorite: page === 'favorites' })).forEach(id => {
      const month = memories[id].date.slice(0, 7);
      const data = result.get(month) || [];
      data.push(id);
      result.set(month, data);
    });
    return [...result].map(([month, data]) => ({
      title: monthLabel(new Date(`${month}-01T12:00:00`)), data,
    }));
  }, [activeIds, filters, invalidPeriod, memories, page]);

  const today = localDay();
  const anniversaries = activeIds.filter(id => memories[id].date.slice(5) === today.slice(5) && memories[id].date < today);
  const album = diary.albums.find(item => item.id === albumId);
  const galleryIds = activeIds.filter(id => {
    const memory = memories[id];
    if (album) return manageAlbum || album.memoryIds.includes(id);
    if (!group) return memory.arquivos.length > 0;
    const value = memory[group.field];
    const comparable = richText(group.value);
    return Array.isArray(value) ? value.some(item => richText(item) === comparable) : richText(value) === comparable;
  });

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (viewer) setViewer(undefined);
      else if (editor) return true;
      else if (readerId) setReaderId('');
      else if (menu) setMenu(false);
      else if (day) setDay('');
      else if (profile) setProfile(undefined);
      else if (page !== 'feed') setPage('feed');
      else return false;
      return true;
    });
    return () => back.remove();
  }, [day, editor, menu, page, profile, readerId, viewer]);

  useEffect(() => {
    let active = true;
    const check = () => {
      void api<{ events: AccountNotice[] }>('/notifications').then(result => {
        if (active) setNews(result.events.some(item => !item.readAt));
      }).catch(() => { if (active) setNews(false); });
      void api<{ unread: boolean; user: Account }>('/social/status').then(result => {
        if (active) { setUnreadChat(result.unread); setSocialSelf(result.user); }
      }).catch(() => { if (active) setUnreadChat(false); });
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [page]);

  function navigate(target: Page) {
    setPage(target);
    setMenu(false);
    setDay('');
    setFilters(filtersDefault);
    setGroup(undefined);
    setAlbumId('');
    setManageAlbum(false);
    setReaderId('');
    setRequestedShare('');
    if (target !== 'chat') { setChatItem(''); setThreadId(''); }
    if (target === 'profile') setProfileId(account.id);
    setNotice('');
    if (target !== 'shared') setShareDraft('');
  }

  function openMemory(id?: string, date = today, moment = false) {
    if (!ready || busy) return;
    const current = id ? memories[id] : undefined;
    if (id) {
      if (!current || current.deletada) return;
      setEditor(undefined);
      setReaderId(id);
      return;
    }
    setNotice('');
    setEditor({ id: newId(), initial: blankMemory(date), existing: false, moment });
  }

  function shareMemory(id: string) {
    setEditor(undefined);
    navigate('shared');
    setShareDraft(id);
  }

  const openMedia = (files: Attachment[], index: number) => setViewer({ files, index });
  const links: SocialLinks = {
    onPost: id => { navigate('shared'); setShareDraft(''); setRequestedShare(id); },
    onProfile: id => { navigate('profile'); setProfileId(id); },
    onSend: id => { navigate('chat'); setThreadId(''); setChatItem(id); },
    openMedia,
  };
  const changeMedia = useCallback((step: number) => {
    setViewer(current => {
      if (!current) return current;
      const index = current.index + step;
      return index >= 0 && index < current.files.length ? { ...current, index } : current;
    });
  }, []);
  const mediaSwipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 25 && Math.abs(gesture.dx) > 2 * Math.abs(gesture.dy),
    onPanResponderRelease: (_, gesture) => {
      if (Math.abs(gesture.dx) > 50) changeMedia(gesture.dx < 0 ? 1 : -1);
    },
  }), [changeMedia]);
  const dismissNotice = () => setNotice('');
  const feedback = <Feedback text={notice} colors={colors} onDismiss={dismissNotice} />;

  async function packMemory(id: string) {
    const contents = await withDiary(account.id, current => {
      const memory = current.memories[id];
      if (!memory || memory.deletada) throw new Error('A memória já não está disponível.');
      return encodeBackup({ ...emptyDiary, memories: { [id]: memory } }, readBase64);
    });
    return contents;
  }

  function memoryRow(id: string, withImage = true) {
    const memory = memories[id];
    const cover = withImage && (memory.arquivos.find(file => file.type === 'image') || memory.arquivos[0]);
    return (
      <View style={[styles.entry, { borderColor: colors.border }]}>
        <Pressable accessibilityRole="button" onPress={() => openMemory(id)} style={styles.entryText}>
          <Text style={[styles.meta, { color: colors.muted }]}>
            {[dateLabel(memory.date), memory.time, memory.localizacao].filter(Boolean).join(' · ')}
          </Text>
          <Text style={[styles.entryTitle, { color: colors.ink }]} numberOfLines={2}>{titleFor(memory)}</Text>
          {!!memory.descricao && <Text style={[styles.description, { color: colors.muted }]} numberOfLines={2}>{memory.descricao}</Text>}
          {memory.favorito && <Ionicons name="star" size={15} color={colors.accent} accessibilityLabel="Favorita" />}
        </Pressable>
        {cover && <MediaTile file={cover} style={styles.cover} onPress={() => openMedia(memory.arquivos, memory.arquivos.indexOf(cover))} />}
      </View>
    );
  }

  function search() {
    return (
      <>
        <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Ionicons name="search" size={20} color={colors.accent} />
          <TextInput accessibilityLabel="Buscar memórias" placeholder="Buscar nas suas memórias" placeholderTextColor={colors.muted}
            style={[styles.searchInput, { color: colors.ink }]} value={filters.query} onChangeText={query => setFilters(value => ({ ...value, query }))} />
          <Action label={showFilters ? 'Ocultar filtros' : 'Mostrar filtros'} icon="options-outline" compact colors={colors}
            onPress={() => setShowFilters(value => !value)} />
        </View>
        {showFilters && (
          <View style={styles.filterPanel}>
            <View style={styles.actions}>
              <View style={styles.grow}><Field label="De" placeholder="AAAA-MM-DD" maxLength={10} value={filters.from} colors={colors}
                onChangeText={from => setFilters(value => ({ ...value, from }))} /></View>
              <View style={styles.grow}><Field label="Até" placeholder="AAAA-MM-DD" maxLength={10} value={filters.to} colors={colors}
                onChangeText={to => setFilters(value => ({ ...value, to }))} /></View>
            </View>
            {invalidPeriod && <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>Informe um período válido em AAAA-MM-DD.</Text>}
            <View style={styles.actions}>
              {types.map(type => <Action key={type.id} label={type.label} colors={colors} tone={filters.type === type.id ? 'primary' : undefined}
                onPress={() => setFilters(value => ({ ...value, type: value.type === type.id ? '' : type.id }))} />)}
              <Action label="Limpar filtros" colors={colors} onPress={() => setFilters(filtersDefault)} />
            </View>
          </View>
        )}
      </>
    );
  }

  function openPerson(name: string) {
    navigate('gallery');
    setGroup({ field: 'pessoas', value: name });
  }

  async function savePerson(person: PersonProfile) {
    await commit(async current => {
      const old = current.people.find(item => item.id === person.id);
      if (current.people.some(item => item.id !== person.id && richText(item.name) === richText(person.name))) {
        throw new Error('Já há uma ficha com esse nome.');
      }
      const photos: Attachment[] = [];
      if (person.consentAt) {
        for (const photo of person.photos) photos.push({ ...photo, uri: await keepMedia(photo.uri, photo, account.id) });
      }
      const next = { ...person, photos };
      const people = old ? current.people.map(item => item.id === person.id ? next : item) : [...current.people, next];
      const memories = old && old.name !== next.name
        ? Object.fromEntries(Object.entries(current.memories).map(([id, memory]) => [id, {
          ...memory, pessoas: [...new Set(memory.pessoas.map(name => richText(name) === richText(old.name) ? next.name : name))],
        }])) : current.memories;
      return { ...current, memories, people };
    });
  }

  function home() {
    const newest = activeIds[0];
    const latest = newest ? memories[newest] : undefined;
    const cover = latest ? latest.arquivos.find(file => file.type === 'image') : undefined;
    const people = [...new Set(activeIds.slice(0, 40).flatMap(id => memories[id].pessoas))].slice(0, 5);
    return (
      <ScrollView contentContainerStyle={[styles.content, styles.homeContent]} keyboardShouldPersistTaps="handled">
        {feedback}
        <View style={styles.greeting}>
          <View style={styles.grow}>
            <Text style={[styles.eyebrow, { color: colors.muted }]}>{dateLabel(today)}</Text>
            <Text accessibilityRole="header" style={[styles.homeTitle, !wide && styles.homeTitleMobile, { color: colors.ink }]}>Seu arquivo.</Text>
          </View>
          <Action compact label="Abrir busca" colors={colors} icon="search-outline" onPress={() => navigate('timeline')} />
        </View>
        <View style={[styles.feature, { backgroundColor: colors.soft }, cover && wide && styles.featureSplit]}>
          {latest && cover && <MediaTile file={cover} style={wide ? styles.featurePhotoWide : styles.featurePhoto} onPress={() => openMedia(latest.arquivos, latest.arquivos.indexOf(cover))} />}
          <View style={styles.featureText}>
            <Text style={[styles.eyebrow, { color: colors.muted }]}>{latest ? 'MEMÓRIA MAIS RECENTE' : 'SEU DIÁRIO'}</Text>
            <Text style={[styles.featureTitle, { color: colors.ink }]}>{latest ? titleFor(latest) : 'Comece por uma lembrança.'}</Text>
            <Text style={[styles.description, { color: colors.muted }]} numberOfLines={2}>
              {latest ? dateLabel(latest.date) : 'Uma foto, um relato ou sua voz bastam para começar.'}
            </Text>
            <View style={styles.actions}>
              <Action label={latest ? 'Abrir memória' : 'Criar minha primeira memória'} icon={latest ? 'arrow-forward' : 'add'} tone="primary" colors={colors}
                onPress={() => openMemory(newest || undefined)} />
            </View>
          </View>
        </View>
        <View style={styles.homeLinks}>
          <Action label="Linha do tempo" icon="book-outline" colors={colors} onPress={() => navigate('timeline')} />
          <Action label="Calendário" icon="calendar-outline" colors={colors} onPress={() => navigate('calendar')} />
          <Action label="Galeria" icon="images-outline" colors={colors} onPress={() => navigate('gallery')} />
          <Action label="Retrospectivas" icon="time-outline" colors={colors} onPress={() => navigate('retrospective')} />
          <Action label="Mais opções do arquivo" icon="ellipsis-horizontal" colors={colors} onPress={() => setMenu(true)} />
          {!!token && <Action label="Pergunte ao diário" icon="sparkles-outline" colors={colors} onPress={() => navigate('ai')} />}
        </View>
        {anniversaries.length > 0 && <View style={[styles.homeSection, { borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.homeSectionTitle, { color: colors.ink }]}>Neste dia, na sua história</Text>
          {anniversaries.slice(0, 3).map(id => <View key={id}>{memoryRow(id)}</View>)}
        </View>}
        {activeIds.length > 1 && <View style={[styles.homeSection, { borderColor: colors.border }]}>
          <View style={styles.greeting}>
            <Text accessibilityRole="header" style={[styles.homeSectionTitle, { color: colors.ink }]}>Memórias recentes</Text>
            <Action label="Ver todas" colors={colors} icon="arrow-forward" onPress={() => navigate('timeline')} />
          </View>
          {activeIds.slice(1, 5).map(id => <View key={id}>{memoryRow(id)}</View>)}
        </View>}
        {!!people.length && <View style={[styles.homeSection, { borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.homeSectionTitle, { color: colors.ink }]}>Pessoas da minha história</Text>
          <View style={styles.actions}>{people.map(name => <Action key={name} label={name} icon="person-outline" colors={colors} onPress={() => openPerson(name)} />)}</View>
        </View>}
        {diary.albums.length > 0 && <View style={[styles.homeSection, { borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.homeSectionTitle, { color: colors.ink }]}>Meus álbuns</Text>
          <View style={styles.actions}>{diary.albums.slice(-4).reverse().map(collection =>
            <Action key={collection.id} label={collection.title} icon="folder-outline" colors={colors} onPress={() => { navigate('gallery'); setAlbumId(collection.id); }} />)}</View>
        </View>}
      </ScrollView>
    );
  }

  function timeline() {
    const filtered = !!(filters.query || filters.from || filters.to || filters.type);
    return (
      <SectionList
        sections={sections} keyExtractor={id => id} keyboardShouldPersistTaps="handled" stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.content} renderItem={({ item }) => memoryRow(item)}
        renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={[styles.section, { color: colors.accent }]}>{section.title}</Text>}
        ListHeaderComponent={
          <>
            <View style={styles.headingBlock}>
              <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>{page === 'favorites' ? 'Favoritos' : 'Linha do tempo'}</Text>
              {page === 'timeline' && <Text style={[styles.description, { color: colors.muted }]}>{activeIds.length} {activeIds.length === 1 ? 'memória guardada' : 'memórias guardadas'}</Text>}
            </View>
            {feedback}
            {search()}
            {page === 'timeline' && !filtered && anniversaries.length > 0 && (
              <View style={[styles.highlight, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text accessibilityRole="header" style={[styles.entryTitle, { color: colors.ink }]}>Neste dia, na sua história</Text>
                {anniversaries.slice(0, 4).map(id => <View key={id}>{memoryRow(id, false)}</View>)}
              </View>
            )}
          </>
        }
        ListEmptyComponent={invalidPeriod ? null : <Empty icon={page === 'favorites' ? 'star-outline' : 'book-outline'} colors={colors}
          title={filtered ? 'Nenhum resultado' : page === 'favorites' ? 'Nenhuma memória favorita' : 'Seu diário está vazio'}
          detail={filtered ? 'Verifique os termos e o período da busca.' : page === 'timeline' ? 'Guarde a primeira lembrança com um relato, uma foto ou sua voz.' : 'Marque uma estrela ao editar uma memória para encontrá-la aqui.'} />}
      />
    );
  }

  function retrospective() {
    const dateYears = [...new Set([today.slice(0, 4), ...activeIds.map(id => memories[id].date.slice(0, 4))])].sort().reverse();
    const months = [...new Set(activeIds.filter(id => memories[id].date.startsWith(retroYear)).map(id => memories[id].date.slice(5, 7)))];
    const ids = activeIds.filter(id => memories[id].date.startsWith(retroMonth ? `${retroYear}-${retroMonth}` : retroYear));
    const photos = ids.flatMap(id => memories[id].arquivos.flatMap((file, index) => file.type === 'image' ? [{ id, index, file }] : [])).slice(0, 3);
    const people = new Set(ids.flatMap(id => memories[id].pessoas));
    const videos = ids.reduce((count, id) => count + memories[id].arquivos.filter(file => file.type === 'video').length, 0);
    return <ScrollView contentContainerStyle={[styles.content, styles.homeContent]}>
      <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>Retrospectivas</Text>
      <View style={styles.actions}>{dateYears.map(year => <Action key={year} label={year} colors={colors}
        tone={retroYear === year ? 'primary' : undefined} onPress={() => { setRetroYear(year); setRetroMonth(''); }} />)}</View>
      <View style={styles.actions}>
        <Action label="Ano inteiro" colors={colors} tone={!retroMonth ? 'primary' : undefined} onPress={() => setRetroMonth('')} />
        {months.map(number => <Action key={number} label={monthLabel(new Date(`${retroYear}-${number}-01T12:00:00`))}
          colors={colors} tone={retroMonth === number ? 'primary' : undefined} onPress={() => setRetroMonth(number)} />)}
      </View>
      {ids.length ? <>
        <View style={[styles.feature, styles.featureText, { backgroundColor: colors.surface }]}>
          <Text style={[styles.featureTitle, { color: colors.ink }]}>{retroMonth ? monthLabel(new Date(`${retroYear}-${retroMonth}-01T12:00:00`)) : retroYear}</Text>
          <Text style={[styles.description, { color: colors.muted }]}>{ids.length} {ids.length === 1 ? 'memória' : 'memórias'} · {people.size} {people.size === 1 ? 'pessoa' : 'pessoas'} · {videos} {videos === 1 ? 'vídeo' : 'vídeos'}</Text>
          <View style={styles.actions}>{photos.map(({ id, index, file }) => <MediaTile key={`${id}-${index}`} file={file} style={styles.galleryTile}
            onPress={() => openMedia(memories[id].arquivos, index)} />)}</View>
        </View>
        {ids.slice(0, 12).map(id => <View key={id}>{memoryRow(id)}</View>)}
        <Action label="Abrir período no diário" icon="arrow-forward" colors={colors} onPress={() => {
          navigate('timeline');
          setFilters({ ...filtersDefault, from: memories[ids[ids.length - 1]].date, to: memories[ids[0]].date });
          setShowFilters(true);
        }} />
      </> : <Empty icon="time-outline" title="Nenhuma memória nesse período" colors={colors} />}
    </ScrollView>;
  }

  function calendar() {
    const dayIds = activeIds.filter(id => memories[id].date === day);
    const year = month.getFullYear();
    const selectedMonth = month.getMonth();
    const from = localDay(new Date(year, selectedMonth, 1));
    const to = localDay(new Date(year, selectedMonth + 1, 0));
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>Calendário</Text>
        {feedback}
        <DiaryCalendar month={month} changeMonth={value => { setMonth(value); setDay(''); }} counts={counts}
          openDay={value => setDay(value)} colors={colors} />
        <Action label="Ver memórias do mês" icon="list-outline" colors={colors} onPress={() => {
          navigate('timeline');
          setFilters({ ...filtersDefault, from, to });
          setShowFilters(true);
        }} />
        {!!day && (
          <View style={styles.headingBlock}>
            <Text accessibilityRole="header" style={[styles.entryTitle, { color: colors.ink }]}>{dateLabel(day)}</Text>
            {dayIds.map(id => <View key={id}>{memoryRow(id)}</View>)}
            {dayIds.length === 0 && <Text style={[styles.description, { color: colors.muted }]}>Nenhuma memória neste dia.</Text>}
            <Action label="Registrar neste dia" icon="add" colors={colors} disabled={busy} onPress={() => openMemory(undefined, day)} />
          </View>
        )}
      </ScrollView>
    );
  }

  function albumMembership(id: string) {
    return run(() => commit(current => ({
      ...current,
      albums: current.albums.map(item => {
        if (item.id !== albumId || !current.memories[id] || current.memories[id].deletada) return item;
        return { ...item, memoryIds: item.memoryIds.includes(id) ? item.memoryIds.filter(key => key !== id) : [...item.memoryIds, id] };
      }),
    })));
  }

  function gallery() {
    const grouping = [
      { name: 'Pessoas', field: 'pessoas', keys: activeIds.flatMap(id => memories[id].pessoas) },
      { name: 'Lugares', field: 'localizacao', keys: activeIds.map(id => memories[id].localizacao) },
      { name: 'Categorias', field: 'categoria', keys: activeIds.map(id => memories[id].categoria) },
    ] as const;
    return (
      <FlatList data={galleryIds} keyExtractor={id => id} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <>
            <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>{album?.title || group?.value || 'Galeria'}</Text>
            {feedback}
            {album ? <View style={styles.actions}>
              <Action label="Todos os álbuns" icon="arrow-back" colors={colors} onPress={() => { setAlbumId(''); setManageAlbum(false); }} />
              <Action label={manageAlbum ? 'Ver álbum' : 'Escolher memórias'} colors={colors} onPress={() => setManageAlbum(current => !current)} />
              <Action label="Excluir álbum" colors={colors} tone="danger" onPress={() => confirmAction('Excluir este álbum?', 'As memórias continuarão no diário.', 'Excluir',
                () => { void run(async () => { await commit(current => ({ ...current, albums: current.albums.filter(item => item.id !== albumId) })); setAlbumId(''); setManageAlbum(false); }); })} />
            </View> : group ? <View style={styles.actions}>
              <Action label="Ver toda a galeria" icon="arrow-back" colors={colors} onPress={() => setGroup(undefined)} />
              {galleryIds.length > 1 && <Action label="Guardar grupo como álbum" icon="folder-open-outline" colors={colors} disabled={busy} onPress={() => run(async () => {
                const id = newId();
                await commit(current => ({ ...current, albums: [...current.albums, { id, title: group.value, memoryIds: galleryIds }] }));
                setGroup(undefined); setAlbumId(id);
              })} />}
            </View>
              : <View style={styles.headingBlock}>
                <Text accessibilityRole="header" style={[styles.entryTitle, { color: colors.ink }]}>Álbuns</Text>
                <View style={styles.actions}>
                  {diary.albums.map(item => <Action key={item.id} colors={colors} label={item.title} icon="folder-outline" onPress={() => setAlbumId(item.id)} />)}
                </View>
                <View style={styles.actions}>
                  <View style={styles.grow}><Field label="Nome do novo álbum" colors={colors} value={albumTitle} maxLength={80} onChangeText={setAlbumTitle} /></View>
                  <Action label="Criar álbum" icon="add" colors={colors} disabled={busy || !albumTitle.trim()} onPress={() => run(async () => {
                    const id = newId();
                    await commit(current => ({ ...current, albums: [...current.albums, { id, title: albumTitle.trim(), memoryIds: [] }] }));
                    setAlbumTitle('');
                    setAlbumId(id);
                    setManageAlbum(true);
                  })} />
                </View>
                {grouping.map(item => {
                  const keys = [...new Set(item.keys.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
                  return keys.length > 0 && <View key={item.field}>
                    <Text accessibilityRole="header" style={[styles.section, { color: colors.accent }]}>{item.name}</Text>
                    <View style={styles.actions}>{keys.map(key => <Action key={key} colors={colors} label={key} onPress={() => setGroup({ field: item.field, value: key })} />)}</View>
                  </View>;
                })}
              </View>}
          </>
        }
        renderItem={({ item: id }) => (
          <View>
            {memoryRow(id, false)}
            {album && manageAlbum ? <Action label={album.memoryIds.includes(id) ? 'Remover do álbum' : 'Adicionar ao álbum'}
              icon={album.memoryIds.includes(id) ? 'remove-circle-outline' : 'add-circle-outline'} colors={colors} disabled={busy} onPress={() => albumMembership(id)} />
              : <View style={styles.mediaGrid}>
                {memories[id].arquivos.map((file, index) => <MediaTile key={`${file.uri}-${index}`} file={file} style={styles.galleryTile}
                  onPress={() => openMedia(memories[id].arquivos, index)} />)}
              </View>}
          </View>
        )}
        ListEmptyComponent={<Empty icon="images-outline" colors={colors} title={album ? 'Nenhuma memória neste álbum' : 'Nenhuma mídia para mostrar'} />}
      />
    );
  }

  function trash() {
    const removed = Object.entries(memories).filter(([, item]) => item.deletada).sort(([, a], [, b]) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
    return (
      <FlatList data={removed} keyExtractor={([id]) => id} contentContainerStyle={styles.content}
        ListHeaderComponent={<><Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>Amnésia</Text>{feedback}</>}
        ListEmptyComponent={<Empty icon="archive-outline" colors={colors} title="A Amnésia está vazia" />}
        renderItem={({ item: [id, memory] }) => {
          const remaining = Math.max(0, Math.ceil(((memory.deletedAt ?? Date.now()) + RETENTION_MS - Date.now()) / DAY_MS));
          return (
            <View style={[styles.entry, { borderColor: colors.border }]}>
              <View style={styles.entryText}>
                <Text style={[styles.meta, { color: colors.muted }]}>{dateLabel(memory.date)}</Text>
                <Text style={[styles.entryTitle, { color: colors.ink }]}>{titleFor(memory)}</Text>
                <Text style={[styles.description, { color: colors.muted }]}>{remaining === 1 ? 'Resta 1 dia' : remaining > 1 ? `Restam ${remaining} dias` : 'Prazo encerrado'}</Text>
                <View style={styles.actions}>
                  <Action label="Restaurar" colors={colors} icon="arrow-undo-outline" disabled={busy || remaining === 0} onPress={() => run(() => commit(current => {
                    const item = current.memories[id];
                    return item?.deletada ? { ...current, memories: { ...current.memories, [id]: { ...item, deletada: false, deletedAt: undefined } } } : current;
                  }))} />
                  <Action label="Excluir definitivamente" colors={colors} tone="danger" icon="trash-outline" disabled={busy}
                    onPress={() => confirmAction('Excluir definitivamente?', 'A memória e os arquivos exclusivos dela serão excluídos.', 'Excluir',
                      () => { void run(() => commit(current => removeMemories(current, [id]))); })} />
                </View>
              </View>
            </View>
          );
        }}
      />
    );
  }

  function settings() {
    return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>Ajustes</Text>
        {feedback}
        <Text accessibilityRole="header" style={[styles.section, { color: colors.accent }]}>Aparência</Text>
        <View style={styles.actions}>
          {([
            [null, 'Sistema'], [false, 'Claro'], [true, 'Escuro'],
          ] as const).map(([value, label]) => <Action key={label} label={label} colors={colors} tone={diary.theme.dark === value ? 'primary' : undefined}
            disabled={busy} onPress={() => run(() => commit(current => ({ ...current, theme: { ...current.theme, dark: value } })))} />)}
        </View>
        <View style={styles.actions}>
          {([
            ['#AD3125', 'Brasa'], ['#4946A8', 'Íris'], ['#8C3155', 'Amora'], ['#86501F', 'Ocre'],
          ] as const).map(([value, label]) => <Action key={label} label={label} colors={colors} icon={diary.theme.primary === value ? 'checkmark-circle' : 'ellipse-outline'}
            disabled={busy} onPress={() => run(() => commit(current => ({ ...current, theme: { ...current.theme, primary: value } })))} />)}
        </View>
        <Text accessibilityRole="header" style={[styles.section, { color: colors.accent }]}>Backup e recuperação</Text>
        <Text style={[styles.description, { color: colors.muted }]}>O arquivo inclui mídias e metadados. Guarde-o em um local privado. A importação adiciona as memórias ao diário.</Text>
        <View style={styles.actions}>
          <Action label="Exportar backup" icon="download-outline" colors={colors} disabled={busy} onPress={() => run(async () => {
            const contents = await withDiary(account.id, current => encodeBackup(current, readBase64));
            await saveBackupFile(contents, `RecordAI-${localDay()}.json`);
          })} />
          <Action label="Importar backup" icon="cloud-upload-outline" colors={colors} disabled={busy} onPress={() => run(async () => {
            const result = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'application/octet-stream', 'text/plain'], base64: false });
            if (result.canceled) return;
            const selected = result.assets[0];
            const contents = await readBackupFile(selected.uri, selected.file);
            await commit(async current => mergeBackup(current, await decodeBackup(contents, (uri, attachment) => keepMedia(uri, attachment, account.id))));
            setNotice('Importação concluída.');
          })} />
        </View>
        {!!aiEndpoint && <>
          <Text accessibilityRole="header" style={[styles.section, { color: colors.accent }]}>IA opcional</Text>
          <Text style={[styles.description, { color: colors.muted }]}>Ao solicitar análise ou consulta, o conteúdo selecionado é enviado ao servidor configurado e ao provedor Gemini. O código de acesso dura só nesta sessão.</Text>
          <Field label="Código de acesso ao servidor" colors={colors} secureTextEntry value={tokenDraft} onChangeText={setTokenDraft} />
          <View style={styles.actions}>
            <Action label="Habilitar IA nesta sessão" colors={colors} disabled={!tokenDraft.trim()} onPress={() => { setToken(tokenDraft.trim()); setTokenDraft(''); setNotice('IA habilitada para esta sessão.'); }} />
            {!!token && <Action label="Desabilitar IA" colors={colors} onPress={() => {
              setToken(''); setTokenDraft(''); setAutomaticAi(false); setAnswer(undefined); setQueryPrepared(undefined); analysis.clear();
            }} />}
            {!!token && <Action label={automaticAi ? 'Pausar análise automática' : 'Analisar mídias ao anexar'} colors={colors}
              icon="sparkles-outline" onPress={() => {
                if (automaticAi) setAutomaticAi(false);
                else confirmAction('Ativar análise automática?', 'Novas fotos, vídeos e gravações serão enviados ao servidor de IA e ao Gemini durante esta sessão. Você pode salvar sem aguardar.', 'Ativar', () => setAutomaticAi(true), false);
              }} />}
          </View>
        </>}
        <Text accessibilityRole="header" style={[styles.section, { color: colors.danger }]}>Dados locais</Text>
        <Action label="Apagar diário deste dispositivo" colors={colors} tone="danger" icon="trash-outline" disabled={busy}
          onPress={() => confirmAction('Apagar todos os dados?', 'Memórias, perfil, álbuns e arquivos do RecordAI serão apagados deste dispositivo.', 'Apagar',
            () => { void run(async () => { await commit(() => emptyDiary); analysis.clear(); setAnswer(undefined); setQueryPrepared(undefined); }); })} />
        <Text accessibilityRole="header" style={[styles.section, { color: colors.accent }]}>Conta</Text>
        <Text style={{ color: colors.muted }}>@{account.username}</Text>
        <Action label="Sair da conta" icon="log-out-outline" colors={colors} disabled={busy} onPress={() => run(onSignOut)} />
      </ScrollView>
    );
  }

  function profilePage() {
    const current = profile || diary.profile;
    return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>Perfil</Text>
        {feedback}
        <View style={[styles.avatar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {photoUri(current.foto) && current.foto ? <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Abrir foto de perfil"
            onPress={() => { if (current.foto) openMedia([{ uri: current.foto, type: 'image' }], 0); }}>
              <Image source={photoUri(current.foto)} contentFit="cover" style={StyleSheet.absoluteFill} />
            </Pressable>
            : <Ionicons name="person-outline" color={colors.accent} size={42} />}
        </View>
        {profile ? <>
          <Action label="Escolher foto de perfil" colors={colors} icon="image-outline" disabled={busy} onPress={() => run(async () => {
            const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
            if (!result.canceled) setProfile({ ...profile, foto: result.assets[0].uri });
          })} />
          <Field label="Nome" colors={colors} value={profile.nome} maxLength={90} onChangeText={nome => setProfile({ ...profile, nome })} />
          <Field label="Bio" colors={colors} value={profile.bio} maxLength={500} onChangeText={bio => setProfile({ ...profile, bio })} multiline />
          <View style={styles.actions}>
            <Action label="Salvar perfil" colors={colors} tone="primary" disabled={busy} onPress={() => run(async () => {
              await commit(async value => ({
                ...value, profile: { ...profile, nome: profile.nome.trim() || 'Usuário',
                  foto: profile.foto ? await keepMedia(profile.foto, { uri: profile.foto, type: 'image' }, account.id) : null },
              }));
              setProfile(undefined);
            })} />
            <Action label="Cancelar" colors={colors} disabled={busy} onPress={() => setProfile(undefined)} />
          </View>
        </> : <>
          <Text style={[styles.entryTitle, { color: colors.ink }]}>{current.nome === 'Usuário' ? account.name : current.nome}</Text>
          <Text style={[styles.meta, { color: colors.muted }]}>@{account.username}</Text>
          {!!current.bio && <Text style={[styles.description, { color: colors.muted }]}>{current.bio}</Text>}
          <Text style={[styles.description, { color: colors.muted }]}>{activeIds.length} {activeIds.length === 1 ? 'memória guardada' : 'memórias guardadas'}</Text>
          <Action label="Editar perfil" colors={colors} icon="create-outline" onPress={() => setProfile(current)} />
          <Action label="Abrir galeria" colors={colors} icon="images-outline" onPress={() => navigate('gallery')} />
        </>}
      </ScrollView>
    );
  }

  function aiPage() {
    const citations = answer?.citations.filter(({ id }) => memories[id] && !memories[id].deletada) || [];
    return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={[styles.pageTitle, { color: colors.ink }]}>Pergunte ao diário</Text>
        {feedback}
        <Field label="Sua pergunta" colors={colors} value={prompt} maxLength={500} multiline onChangeText={value => {
          setPrompt(value); setQueryPrepared(undefined); setAnswer(undefined);
        }} />
        <Action label="Selecionar memórias" icon="search-outline" colors={colors} disabled={!token || !prompt.trim() || busy}
          onPress={() => { setAnswer(undefined); setQueryPrepared({ question: prompt.trim(), candidates: candidatesFor(memories, prompt) }); }} />
        {queryPrepared && <View style={styles.headingBlock}>
          <Text style={[styles.description, { color: colors.muted }]}>Confira as memórias cujos textos e metadados serão enviados. A consulta usa até 20 registros.</Text>
          {queryPrepared.candidates.map(item => <Text key={item.id} style={{ color: colors.ink }}>{dateLabel(item.date)} · {item.titulo || 'Memória sem título'}</Text>)}
          {queryPrepared.candidates.length ? <Action label="Enviar consulta" tone="primary" icon="sparkles-outline" colors={colors} disabled={busy}
            onPress={() => run(async () => {
              const proposed = queryPrepared.candidates.map(item => item.id);
              const candidates = await withDiary(account.id, async current => candidatesFor(
                Object.fromEntries(Object.entries(current.memories).filter(([id]) => proposed.includes(id))), queryPrepared.question,
              ));
              setAnswer(await askDiary(queryPrepared.question, candidates, token));
              setQueryPrepared(undefined);
            })} /> : <Text style={{ color: colors.muted }}>O diário ainda está vazio.</Text>}
        </View>}
        {answer && <View style={styles.headingBlock}>
          <Text accessibilityRole="header" style={[styles.entryTitle, { color: colors.ink }]}>
            {citations.length ? 'Trechos das suas memórias' : 'Nenhuma evidência encontrada nas memórias consultadas'}
          </Text>
          {citations.map(({ id, excerpt }, index) => <View key={`${id}-${index}`}>
            <Text selectable style={[styles.description, { color: colors.ink }]}>“{excerpt}”</Text>
            {memoryRow(id, false)}
          </View>)}
        </View>}
      </ScrollView>
    );
  }

  function closeEditor() {
    if (editor && !editor.existing) analysis.forget(editor.id);
    setEditor(undefined);
    setNotice('');
  }

  const reader = readerId ? memories[readerId] : undefined;
  const statuses = reader?.arquivos.flatMap(file => analysis.jobs[readerId]?.[file.uri]?.status || []) || [];
  const related = reader && !reader.deletada ? relatedIds(memories, reader, readerId) : [];
  const relatedContent = related.length ? <View style={styles.headingBlock}>
    <Text accessibilityRole="header" style={[styles.section, { color: colors.accent }]}>Memórias relacionadas</Text>
    {related.map(id => <View key={id}>{memoryRow(id, false)}</View>)}
  </View> : undefined;
  const content = page === 'feed' || page === 'explore' || page === 'saved-social' ? <SocialEdition key={page} colors={colors}
    section={page === 'saved-social' ? 'saved' : page} links={links} query={socialQuery}
    setQuery={value => { if (page !== 'explore') navigate('explore'); setSocialQuery(value); }}
    onNew={() => openMemory()} onMoment={() => openMemory(undefined, today, true)} onPeople={() => navigate('people')}
    onArchive={() => navigate('home')} onAI={token ? () => navigate('ai') : undefined} />
    : page === 'chat' ? <ConversationScreen account={account} colors={colors} shared={chatItem} requested={threadId} clearShare={() => setChatItem('')} links={links} />
      : page === 'profile' ? <SocialProfile id={profileId} account={account} colors={colors} links={links}
        local={activeIds.map(id => ({ id, title: titleFor(memories[id]), files: memories[id].arquivos }))} localAlbums={diary.albums}
        openLocal={id => openMemory(id)} openAlbum={id => { navigate('gallery'); setAlbumId(id); }} onEditLocal={() => navigate('local-profile')}
        onSaved={() => navigate('saved-social')} onPeople={() => navigate('people')} onSettings={() => navigate('settings')}
        onChat={id => { navigate('chat'); setChatItem(''); setThreadId(id); }} onBack={() => navigate('feed')} onUpdated={setSocialSelf} />
    : page === 'home' ? home() : page === 'timeline' || page === 'favorites' ? timeline() : page === 'calendar' ? calendar()
    : page === 'gallery' ? gallery() : page === 'trash' ? trash() : page === 'local-profile' ? profilePage() : page === 'ai' ? aiPage()
      : page === 'retrospective' ? retrospective()
        : page === 'activity' ? <SocialNotices colors={colors} onInvite={() => navigate('people')} onShared={id => {
          navigate('shared'); setShareDraft(''); setRequestedShare(id);
        }} />
          : page === 'people' ? <SocialPeople colors={colors} archive={friends => <PeopleArchive colors={colors}
            contacts={diary.people || []} names={[...new Set(activeIds.flatMap(id => memories[id].pessoas))]} friends={friends} onPerson={openPerson}
            save={savePerson} remove={id => commit(current => ({ ...current, people: current.people.filter(item => item.id !== id) }))} openMedia={openMedia} />} />
            : page === 'shared' ? <PrivateShares colors={colors} account={account} draft={shareDraft} requested={requestedShare} clearDraft={() => setShareDraft('')}
          onBackToFeed={() => navigate('feed')}
          options={activeIds.map(id => ({ id, title: titleFor(memories[id]), date: memories[id].date }))} packMemory={packMemory}
          openMedia={openMedia} onSend={(id, replyTo) => {
            if (!replyTo) { links.onSend(id); return; }
            void run(async () => {
              const thread = await api<{ id: string }>('/social/conversations', { method: 'POST', body: { ids: [replyTo] } });
              navigate('chat'); setChatItem(id); setThreadId(thread.id);
            });
          }} onProfile={links.onProfile}
          onPromoted={async id => {
            const { archive } = await api<{ archive: unknown }>(`/shared/${id}/archive`);
            await commit(async current => mergeBackup(current, await decodeBackup(JSON.stringify(archive),
              (uri, attachment) => keepMedia(uri, attachment, account.id))));
          }} /> : settings();

  return (
    <SafeAreaView style={[styles.shell, { backgroundColor: colors.bg }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {editor ? <MemoryEditor key={editor.id} initial={editor.initial} existing={editor.existing} colors={colors} busy={busy} run={run}
        notice={feedback} onClose={closeEditor} openMedia={openMedia} albums={diary.albums} moment={!!editor.moment} progress={progress}
        onSave={async (memory, publication) => {
          const saved: Attachment[] = [];
          if (!editor.moment) await commit(async current => {
            if (editor.existing && (!current.memories[editor.id] || current.memories[editor.id].deletada)) throw new Error('Esta memória foi movida ou excluída. Reabra o diário.');
            for (const file of memory.arquivos) {
              saved.push({ ...file, uri: current.memories[editor.id]?.arquivos.some(previous => previous.uri === file.uri)
                ? file.uri : await keepMedia(file.uri, file, account.id) });
            }
            const albums = publication.album ? current.albums.map(item => item.id === publication.album && !item.memoryIds.includes(editor.id)
              ? { ...item, memoryIds: [...item.memoryIds, editor.id] } : item) : current.albums;
            return { ...current, albums, memories: { ...current.memories, [editor.id]: { ...memory, arquivos: saved } } };
          });
          if (!editor.moment) analysis.remap(editor.id, memory.arquivos, saved);
          if (!editor.existing && publication.mode !== 'private') {
            const archive = editor.moment ? await encodeBackup({ ...emptyDiary, memories: { [editor.id]: { ...memory, titulo: memory.titulo || 'Momento' } } }, readBase64)
              : await packMemory(editor.id);
            setProgress(0);
            try {
              const published = await uploadShared<{ id: string }>('/shared', {
                archive: JSON.parse(archive), ids: publication.mode === 'people' ? publication.ids : [],
                circle: publication.mode === 'circle' ? publication.circle : '',
                role: editor.moment ? 'reader' : publication.role,
                album: diary.albums.find(item => item.id === publication.album)?.title,
                hours: editor.moment ? publication.hours : undefined, requestKey: editor.id,
              }, setProgress);
              if (editor.moment) analysis.forget(editor.id);
              setEditor(undefined);
              links.onPost(published.id);
              return;
            } finally { setProgress(undefined); }
          }
          setEditor(undefined);
          setReaderId(editor.id);
          if (page === 'calendar' && day) {
            setDay(memory.date);
            setMonth(new Date(`${memory.date}T12:00:00`));
          }
        }}
        onTrash={() => run(async () => {
          await commit(current => {
            const memory = current.memories[editor.id];
            if (!memory || memory.deletada) return current;
            return { ...current, memories: { ...current.memories, [editor.id]: { ...memory, deletada: true, deletedAt: Date.now() } } };
          });
          analysis.forget(editor.id);
          setEditor(undefined);
          setReaderId('');
          setAnswer(undefined);
        })}
        onExport={() => run(async () => {
          const contents = await packMemory(editor.id);
          await saveBackupFile(contents, `RecordAI-memoria-${editor.initial.date}.json`);
        })}
        onShare={() => shareMemory(editor.id)}
        analyze={token ? file => analysis.enqueue(editor.id, file, item => analyzeAttachment(item, token)) : undefined}
        automatic={automaticAi}
        analysis={analysis.jobs[editor.id] || {}}
        forgetAnalysis={uri => analysis.forget(editor.id, uri)}
      /> : reader && !reader.deletada ? <MemoryReader memory={reader} colors={colors} openMedia={openMedia}
        onBack={() => setReaderId('')} onEdit={() => {
          if (!busy) setEditor({ id: readerId, initial: reader, existing: true });
        }} onShare={() => shareMemory(readerId)} related={relatedContent}
        analysisStatus={statuses.includes('ready') ? 'ready' : statuses.some(status => status === 'waiting' || status === 'running') ? 'running'
          : statuses.includes('failed') ? 'failed' : undefined} /> : (
        <>
          <View style={[styles.header, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <View style={styles.brand}>
              <ArchiveMark color={colors.accent} />
              <Text style={[styles.wordmark, { color: colors.ink }]}>RecordAI</Text>
            </View>
            <View style={styles.headerActions}>
              <Action label="Buscar" colors={colors} compact icon="search-outline" onPress={() => { setSocialQuery(''); navigate('explore'); }} />
              <View>
                <Action label={unreadChat ? 'Conversas com mensagens novas' : 'Conversas'} colors={colors} compact icon="chatbubble-ellipses-outline" onPress={() => navigate('chat')} />
                {unreadChat && <View pointerEvents="none" style={[styles.unread, { backgroundColor: colors.accent }]} />}
              </View>
              <View>
                <Action label="Notificações" colors={colors} compact icon="notifications-outline" onPress={() => navigate('activity')} />
                {news && <View style={[styles.unread, { backgroundColor: colors.accent }]} />}
              </View>
              <SocialAvatar account={socialSelf} colors={colors} size={33} onPress={() => navigate('profile')} />
            </View>
          </View>
          <View style={styles.workspace}>
          {!ready ? <View style={[styles.content, styles.fill]}>
            {busy ? <ActivityIndicator color={colors.accent} accessibilityLabel="Abrindo diário" /> : <>{feedback}<Action label="Tentar novamente" colors={colors} onPress={reload} /></>}
          </View> : <View style={styles.fill}>{content}</View>}
          </View>
          <View style={[styles.tabs, { borderColor: colors.border, backgroundColor: colors.surface }]} accessibilityRole="tablist">
            {[...tabs.slice(0, 2), null, ...tabs.slice(2)].map(tab => tab ? (
              <Pressable key={tab.id} accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected: page === tab.id }}
                style={styles.tab} onPress={() => navigate(tab.id)}>
                <Ionicons name={tab.icon} size={23} color={page === tab.id ? colors.accent : colors.muted} />
                <Text style={{ color: page === tab.id ? colors.accent : colors.muted, fontWeight: page === tab.id ? '800' : '500', fontSize: 12 }}>{tab.label}</Text>
              </Pressable>
            ) : <Pressable key="create" accessibilityRole="button" accessibilityLabel="Recordar um momento" style={styles.tab}
              disabled={!ready || busy} onPress={() => openMemory()}>
              <View style={[styles.create, { backgroundColor: colors.button }]}><Ionicons name="add" size={23} color={colors.onButton} /></View>
              <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '800' }}>Recordar</Text>
            </Pressable>)}
          </View>
        </>
      )}
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <View style={styles.overlay}>
          <Pressable accessibilityLabel="Fechar menu" style={StyleSheet.absoluteFill} onPress={() => setMenu(false)} />
          <View accessibilityViewIsModal style={[styles.menu, { backgroundColor: colors.surface }]}>
            <Action label="Fechar menu" colors={colors} compact icon="close" onPress={() => setMenu(false)} />
            {secondary.map(item => <Action key={item.id} label={item.label} icon={item.icon} colors={colors} onPress={() => navigate(item.id)} />)}
            {!!token && <Action label="Pergunte ao diário" colors={colors} icon="sparkles-outline" onPress={() => navigate('ai')} />}
          </View>
        </View>
      </Modal>
      <Modal visible={!!viewer} animationType="fade" onRequestClose={() => setViewer(undefined)}>
        <SafeAreaView style={styles.viewer}>
          <View style={styles.viewerBar}>
            <Action colors={palette(true, colors.accent)} label="Fechar mídia" icon="close" compact onPress={() => setViewer(undefined)} />
            {viewer && <Text style={{ color: '#F4F1FF' }}>{viewer.index + 1} / {viewer.files.length}</Text>}
          </View>
          {viewer && <View style={styles.viewerBody}
            {...(viewer.files[viewer.index].type === 'image' && viewer.files.length > 1 ? mediaSwipe.panHandlers : {})}>
            <FullMedia key={viewer.index} file={viewer.files[viewer.index]} />
          </View>}
          {viewer && viewer.files.length > 1 && <View style={styles.actions}>
            <Action colors={palette(true, colors.accent)} label="Mídia anterior" icon="chevron-back" disabled={viewer.index === 0}
              onPress={() => changeMedia(-1)} />
            <Action colors={palette(true, colors.accent)} label="Próxima mídia" icon="chevron-forward" disabled={viewer.index >= viewer.files.length - 1}
              onPress={() => changeMedia(1)} />
          </View>}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1 },
  fill: { flex: 1 },
  grow: { flex: 1, minWidth: 120 },
  header: { minHeight: 67, width: '100%', alignSelf: 'center', paddingHorizontal: 22, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  unread: { borderRadius: 4, width: 7, height: 7, position: 'absolute', top: 8, right: 9 },
  create: { width: 46, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  wordmark: { fontFamily: journalFont, fontSize: 23, fontWeight: '600', letterSpacing: -0.7, flexShrink: 1 },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 22, paddingTop: 24, paddingBottom: 35 },
  headingBlock: { paddingVertical: 12, gap: 5 },
  pageTitle: { fontFamily: journalFont, fontSize: 42, letterSpacing: -1.65, lineHeight: 48 },
  section: { fontSize: 15, fontWeight: '700', marginTop: 20, marginBottom: 10 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  entryText: { flex: 1, gap: 5, minHeight: 46, justifyContent: 'center' },
  meta: { fontSize: 13 },
  entryTitle: { fontFamily: journalFont, fontSize: 23, letterSpacing: -0.25 },
  description: { fontSize: 15, lineHeight: 22 },
  cover: { width: 86, height: 74 },
  mediaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 9 },
  galleryTile: { width: 96, height: 96 },
  highlight: { paddingHorizontal: 14, paddingTop: 14, borderWidth: 1, borderRadius: 13, marginTop: 18 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 11, minHeight: 46, borderRadius: 11, borderWidth: 1 },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 10, fontSize: 16 },
  filterPanel: { paddingVertical: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  tabs: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 5, flexDirection: 'row', justifyContent: 'center' },
  tab: { flex: 1, maxWidth: 190, minHeight: 49, alignItems: 'center', justifyContent: 'center', gap: 4 },
  avatar: { width: 94, height: 94, borderRadius: 47, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1, marginVertical: 18 },
  overlay: { flex: 1, backgroundColor: '#191325AA', alignItems: 'flex-end', justifyContent: 'flex-start' },
  menu: { width: '72%', maxWidth: 315, paddingVertical: 30, paddingHorizontal: 14, borderBottomLeftRadius: 19, alignItems: 'flex-start' },
  workspace: { flex: 1, flexDirection: 'row' },
  rail: { width: 222, padding: 16, gap: 4, borderRightWidth: StyleSheet.hairlineWidth },
  railLink: { padding: 12, minHeight: 44, gap: 10, flexDirection: 'row', alignItems: 'center', borderRadius: 6 },
  railAccount: { marginTop: 'auto', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  homeContent: { maxWidth: 1160, paddingBottom: 45, paddingTop: 30 },
  greeting: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 1.3 },
  homeTitle: { fontFamily: journalFont, fontSize: 68, lineHeight: 72, letterSpacing: -3, marginVertical: 10 },
  homeTitleMobile: { fontSize: 49, lineHeight: 54, letterSpacing: -1.8 },
  feature: { borderRadius: 7, overflow: 'hidden', marginTop: 12 },
  featureSplit: { flexDirection: 'row', alignItems: 'stretch' },
  featurePhotoWide: { width: '53%', minHeight: 290, borderRadius: 0 },
  featurePhoto: { minHeight: 220, borderRadius: 0 },
  featureText: { flex: 1, minHeight: 205, justifyContent: 'center', padding: 25, gap: 12 },
  featureTitle: { fontFamily: journalFont, fontSize: 37, lineHeight: 40, letterSpacing: -1.25 },
  homeLinks: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 8 },
  homeSection: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 20, paddingTop: 19, gap: 6 },
  homeSectionTitle: { fontFamily: journalFont, fontSize: 27, flexShrink: 1 },
  viewer: { flex: 1, backgroundColor: '#100E15', alignItems: 'center', justifyContent: 'center' },
  viewerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingHorizontal: 15 },
  viewerBody: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' },
});
