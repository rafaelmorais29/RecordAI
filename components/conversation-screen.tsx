import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { errorText } from '../hooks/use-diary';
import { api, uploadShared, type Account, type Friend } from '../lib/accounts';
import { encodeBackup } from '../lib/backup';
import { blankMemory, emptyDiary, localDay, newId } from '../lib/diary';
import { readBase64 } from '../lib/media';
import { sharedMemory, type Conversation, type Message, type Thread } from '../lib/social';
import { Action, Empty, Feedback, Field, journalFont, type Palette } from './diary-ui';
import { pickerAttachment } from './memory-editor';
import { SocialAvatar, type SocialLinks } from './social-edition';

export function ConversationScreen({ account, colors, shared, requested, clearShare, links }: {
  account: Account; colors: Palette; shared: string; requested: string; clearShare: () => void; links: SocialLinks;
}) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [people, setPeople] = useState<Friend[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [group, setGroup] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [thread, setThread] = useState<Conversation>();
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [files, setFiles] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const target = useRef('');
  const receipt = useRef('');
  const pending = useRef(false);
  const messages = useRef<FlatList<Message>>(null);
  const isNearEnd = useRef(true);

  async function run(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setNotice('');
    try { await work(); }
    catch (error) { setNotice(errorText(error)); }
    finally { pending.current = false; setBusy(false); }
  }

  const loadThreads = useCallback(async () => {
    const response = await api<{ threads: Thread[] }>('/social/conversations');
    setThreads(response.threads);
  }, []);
  useEffect(() => {
    if (thread?.id) return;
    void Promise.all([loadThreads(), api<{ friends: Friend[] }>('/people')]).then(([, result]) => {
      setPeople(result.friends.filter(friend => friend.status === 'accepted'));
    }).catch(error => setNotice(errorText(error)));
  }, [thread?.id, loadThreads]);

  const refresh = useCallback(async (id: string) => {
    const next = await api<Conversation>(`/social/conversations/${id}`);
    if (target.current !== id) return;
    setThread(current => {
      if (!current || current.id !== id || !current.messages.length) return next;
      const ids = new Set(next.messages.map(item => item.id));
      const oldest = next.messages[0]?.createdAt || 0;
      return { ...next, before: current.messages[0].createdAt < oldest ? current.before : next.before,
        messages: [...current.messages.filter(item => !ids.has(item.id) && item.createdAt <= oldest), ...next.messages] };
    });
  }, []);

  useEffect(() => {
    if (!requested) return;
    target.current = requested;
    void refresh(requested).catch(error => setNotice(errorText(error)));
  }, [requested, refresh]);

  useEffect(() => {
    const id = thread?.id;
    if (!id) return;
    const timer = setInterval(() => {
      if (pending.current) return;
      void refresh(id).catch(error => {
        if (target.current !== id) return;
        target.current = '';
        setThread(undefined);
        setNotice(errorText(error));
      });
    }, 6000);
    return () => clearInterval(timer);
  }, [thread?.id, refresh]);

  async function open(id: string) {
    target.current = id;
    isNearEnd.current = true;
    setNote('');
    setFiles([]);
    receipt.current = '';
    await refresh(id);
  }

  function send() {
    if (!thread) return;
    void run(async () => {
      receipt.current ||= newId();
      const path = `/social/conversations/${thread.id}`;
      const payload = { body: note, requestKey: receipt.current, shareId: shared || undefined };
      if (files.length) {
        const id = newId();
        const memory = { ...blankMemory(localDay()), titulo: 'Mídias da conversa', arquivos: files.map(pickerAttachment) };
        const archive = JSON.parse(await encodeBackup({ ...emptyDiary, memories: { [id]: memory } }, readBase64));
        try { await uploadShared(path, { ...payload, archive }, setProgress); }
        finally { setProgress(undefined); }
      } else await api(path, { method: 'POST', body: payload });
      receipt.current = '';
      setNote('');
      setFiles([]);
      clearShare();
      isNearEnd.current = true;
      await refresh(thread.id);
    });
  }

  function showMessage({ item }: { item: Message }) {
    const mine = item.author === account.id;
    return <View style={[styles.messageRow, mine && styles.mine]}>
      {!mine && <SocialAvatar account={thread?.people.find(person => person.id === item.author) || { name: item.name }} colors={colors}
        size={33} onPress={() => links.onProfile(item.author)} />}
      <View style={[styles.bubble, { backgroundColor: mine ? colors.soft : colors.surface }]}>
        {!mine && <Text style={[styles.caption, { color: colors.accent }]}>{item.name}</Text>}
        {!!item.body && <Text selectable style={[styles.message, { color: colors.ink }]}>{item.body}</Text>}
        {item.shareId && <Action label="Abrir memória enviada" icon="book-outline" colors={colors} onPress={() => links.onPost(item.shareId!)} />}
        {!!item.attachment && thread && <Action label="Abrir fotos e vídeos" icon="images-outline" colors={colors} disabled={busy} onPress={() => run(async () => {
          const { memory } = await sharedMemory(`/social/conversations/${thread.id}/archive/${item.id}`);
          links.openMedia(memory.arquivos, 0);
        })} />}
        <Text style={[styles.time, { color: colors.muted }]}>{new Date(item.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</Text>
      </View>
    </View>;
  }

  if (thread) return <KeyboardAvoidingView style={styles.chat} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[styles.chatHeader, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <Action compact label="Voltar às conversas" icon="arrow-back" colors={colors} onPress={() => { target.current = ''; setThread(undefined); }} />
      <View style={styles.flex}>
        <Text accessibilityRole="header" style={[styles.threadName, { color: colors.ink }]}>{thread.name}</Text>
        {thread.people.length > 2 && <Text style={[styles.caption, { color: colors.muted }]} numberOfLines={1}>{thread.people.map(person => person.name.split(' ')[0]).join(', ')}</Text>}
      </View>
      {thread.people.length === 2 && <SocialAvatar account={thread.people.find(person => person.id !== account.id) || account} colors={colors}
        onPress={() => links.onProfile(thread.people.find(person => person.id !== account.id)?.id || account.id)} />}
    </View>
    <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
    <FlatList ref={messages} style={styles.flex} contentContainerStyle={styles.log} data={thread.messages} renderItem={showMessage} keyExtractor={item => item.id}
      onScroll={({ nativeEvent }) => { isNearEnd.current = nativeEvent.contentSize.height - nativeEvent.contentOffset.y - nativeEvent.layoutMeasurement.height < 110; }}
      scrollEventThrottle={16} onContentSizeChange={() => { if (isNearEnd.current) messages.current?.scrollToEnd({ animated: false }); }}
      ListHeaderComponent={thread.before ? <Action label="Mensagens anteriores" colors={colors} disabled={busy} onPress={() => run(async () => {
        const previous = await api<Conversation>(`/social/conversations/${thread.id}?before=${encodeURIComponent(thread.before!)}`);
        isNearEnd.current = false;
        setThread(current => current ? { ...current, before: previous.before, messages: [...previous.messages, ...current.messages] } : current);
      })} /> : null}
      ListEmptyComponent={<Empty icon="chatbubble-outline" title="Comecem por uma lembrança" colors={colors} />} />
    {shared || files.length ? <View style={styles.attachments}>
      <Text style={[styles.caption, styles.flex, { color: colors.ink }]}>{shared ? 'Memória pronta para enviar' : `${files.length} mídias prontas para enviar`}</Text>
      <Action compact icon="close" label="Remover anexo" colors={colors} onPress={() => { clearShare(); setFiles([]); receipt.current = ''; }} />
    </View> : null}
    {progress !== undefined && <Text accessibilityLiveRegion="polite" style={[styles.caption, { color: colors.muted }]}>Enviando mídias · {progress}%</Text>}
    <View style={[styles.composer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Action compact label="Anexar fotos e vídeos" icon="attach-outline" colors={colors} disabled={busy} onPress={() => run(async () => {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 4, quality: 1 });
        if (!result.canceled) { setFiles(result.assets.slice(0, 4)); receipt.current = ''; }
      })} />
      <TextInput accessibilityLabel="Sua mensagem" placeholder="Escreva uma mensagem…" placeholderTextColor={colors.muted}
        style={[styles.input, { backgroundColor: colors.bg, color: colors.ink }]} value={note} maxLength={4000} multiline
        onChangeText={value => { setNote(value); receipt.current = ''; }} />
      <Action compact label="Enviar mensagem" icon="arrow-up" tone="primary" colors={colors}
        disabled={busy || (!note.trim() && !shared && !files.length)} onPress={send} />
    </View>
  </KeyboardAvoidingView>;

  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
    <View style={styles.listHeader}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>Conversas<Text style={{ color: colors.accent }}>.</Text></Text>
      <Action label={choosing ? 'Fechar nova conversa' : 'Nova conversa'} icon={choosing ? 'close' : 'create-outline'} colors={colors}
        tone={choosing ? undefined : 'primary'} onPress={() => setChoosing(!choosing)} />
    </View>
    <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
    {shared && <Text style={[styles.message, { color: colors.accent }]}>Escolha a conversa para enviar esta memória.</Text>}
    {choosing ? <View style={styles.picker}>
      {!people.length && <Empty icon="people-outline" colors={colors} title="Adicione amigos para conversar" />}
      {people.map(person => (
        <Pressable key={person.id} accessibilityRole="checkbox" accessibilityState={{ checked: selected.includes(person.id) }}
          accessibilityLabel={person.name} style={[styles.row, { borderColor: colors.border }]}
          onPress={() => setSelected(current => current.includes(person.id) ? current.filter(id => id !== person.id) : [...current, person.id])}>
          <SocialAvatar account={person} colors={colors} />
          <Text style={[styles.threadName, styles.flex, { color: colors.ink }]}>{person.name}</Text>
          <Ionicons name={selected.includes(person.id) ? 'checkbox' : 'square-outline'} color={colors.accent} size={21} />
        </Pressable>
      ))}
      {selected.length > 1 && <Field label="Nome do grupo" colors={colors} value={group} onChangeText={setGroup} maxLength={70} />}
      <Action label="Abrir conversa" icon="chatbubble-outline" colors={colors} tone="primary" disabled={busy || !selected.length || (selected.length > 1 && !group.trim())}
        onPress={() => run(async () => {
          const created = await api<Thread>('/social/conversations', { method: 'POST', body: { ids: selected, name: group } });
          setSelected([]); setGroup(''); setChoosing(false); await open(created.id);
        })} />
    </View> : null}
    {threads.map(item => <Pressable key={item.id} accessibilityRole="button"
      accessibilityLabel={item.unread ? `${item.name}, ${item.unread} mensagens não lidas` : item.name}
      style={[styles.row, { borderColor: colors.border }]} onPress={() => run(() => open(item.id))}>
      <SocialAvatar account={item.people.length === 2 ? item.people.find(person => person.id !== account.id) || account : { name: item.name }} colors={colors} size={53} />
      <View style={styles.flex}>
        <Text style={[styles.threadName, { color: colors.ink }]}>{item.name}</Text>
        {!!item.last && <Text style={[styles.caption, { color: colors.muted }]} numberOfLines={1}>{item.last}</Text>}
      </View>
      {!!item.unread && <Text style={{ color: colors.accent, fontWeight: '700' }}>{item.unread}</Text>}
      <Ionicons name="chevron-forward" size={19} color={colors.accent} />
    </Pressable>)}
    {!threads.length && !choosing && <Empty icon="chatbubbles-outline" title="Nenhuma conversa por enquanto" detail="Abra uma conversa individual ou crie um grupo com seus amigos." colors={colors} />}
  </ScrollView>;
}

const styles = StyleSheet.create({
  list: { width: '100%', maxWidth: 740, alignSelf: 'center', paddingHorizontal: 21, paddingTop: 20, paddingBottom: 45, gap: 10 },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  title: { fontFamily: journalFont, fontSize: 49, letterSpacing: -2.5 },
  threadName: { fontSize: 16, fontWeight: '800' },
  caption: { fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  flex: { flex: 1, minWidth: 0 },
  picker: { gap: 8, paddingBottom: 12 },
  chat: { flex: 1, width: '100%', maxWidth: 740, alignSelf: 'center' },
  chatHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  log: { paddingHorizontal: 16, paddingVertical: 14, gap: 9 },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  mine: { justifyContent: 'flex-end' },
  bubble: { maxWidth: '80%', borderTopLeftRadius: 15, borderTopRightRadius: 15, borderBottomRightRadius: 3, borderBottomLeftRadius: 3, padding: 10, gap: 5 },
  message: { fontSize: 15, lineHeight: 22 },
  time: { fontSize: 11, textAlign: 'right' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingVertical: 8, paddingHorizontal: 9, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, minHeight: 43, maxHeight: 112, padding: 10, borderRadius: 14, fontSize: 16 },
  attachments: { paddingLeft: 14, flexDirection: 'row', alignItems: 'center' },
});
