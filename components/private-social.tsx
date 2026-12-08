import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { errorText } from '../hooks/use-diary';
import { api, uploadShared, type Account, type AccountNotice, type Circle, type Friend, type SharedDetail, type SharedItem } from '../lib/accounts';
import { decodeBackup } from '../lib/backup';
import { newId, type Attachment, type Memory } from '../lib/diary';
import { mediaUri, saveBackupFile } from '../lib/media';
import { Action, confirmAction, Empty, Feedback, Field, journalFont, palette, type Palette } from './diary-ui';
import { MediaTile } from './memory-media';
import { SocialAvatar } from './social-edition';

type Network = { friends: Friend[]; circles: Circle[] };
type MemoryOption = { id: string; title: string; date: string };
type Choice = { ids: string[]; circle: string; role: 'reader' | 'contributor' };
const blankChoice: Choice = { ids: [], circle: '', role: 'contributor' };
const blankNetwork: Network = { friends: [], circles: [] };

function useTask() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const active = useRef(false);
  const run = useCallback(async (action: () => Promise<void>) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setNotice('');
    try { await action(); }
    catch (error) { setNotice(errorText(error)); }
    finally { active.current = false; setBusy(false); }
  }, []);
  return { busy, notice, setNotice, run };
}

function Heading({ title, subtitle, colors }: { title: string; subtitle?: string; colors: Palette }) {
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{title}</Text>
      {!!subtitle && <Text style={[styles.detail, { color: colors.muted }]}>{subtitle}</Text>}
    </View>
  );
}

function Person({ person, colors, children }: { person: Account; colors: Palette; children?: React.ReactNode }) {
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return (
    <View style={[styles.person, { borderColor: colors.border }]}>
      <View style={[styles.initials, { backgroundColor: colors.surface, borderColor: colors.border }]}><Text style={{ color: colors.accent, fontWeight: '600' }}>{initials}</Text></View>
      <View style={styles.grow}>
        <Text style={[styles.name, { color: colors.ink }]}>{person.name}</Text>
        <Text style={{ color: colors.muted }}>@{person.username}</Text>
      </View>
      <View style={styles.actions}>{children}</View>
    </View>
  );
}

function FriendChoices({ friends, ids, change, colors }: { friends: Friend[]; ids: string[]; change: (value: string[]) => void; colors: Palette }) {
  return <>
    {friends.filter(person => person.status === 'accepted').map(person => (
      <Pressable key={person.id} accessibilityRole="checkbox" accessibilityState={{ checked: ids.includes(person.id) }}
        onPress={() => change(ids.includes(person.id) ? ids.filter(id => id !== person.id) : [...ids, person.id])}>
        <Person person={person} colors={colors}>
          <Text style={{ color: colors.accent }}>{ids.includes(person.id) ? 'Selecionado' : 'Selecionar'}</Text>
        </Person>
      </Pressable>
    ))}
  </>;
}

export function SocialPeople({ colors, archive }: { colors: Palette; archive: (friends: Friend[]) => React.ReactNode }) {
  const { busy, notice, setNotice, run } = useTask();
  const [directory, setDirectory] = useState(blankNetwork);
  const [username, setUsername] = useState('');
  const [found, setFound] = useState<Account | null>();
  const [circleName, setCircleName] = useState('');
  const [circleIds, setCircleIds] = useState<string[]>([]);

  const refresh = useCallback(async () => { setDirectory(await api<Network>('/people')); }, []);
  useEffect(() => { void run(refresh); }, [refresh, run]);

  function action(person: Account, operation: 'invite' | 'accept' | 'remove' | 'block') {
    void run(async () => {
      await api('/people/friend', { method: 'POST', body: { id: person.id, action: operation } });
      setFound(undefined);
      await refresh();
      if (operation === 'invite') setNotice('Solicitação enviada.');
      if (operation === 'block') setNotice('Pessoa bloqueada.');
    });
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Heading title="Pessoas" subtitle="Encontre amigos e revisite quem faz parte das suas lembranças." colors={colors} />
      <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
      <View style={[styles.form, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text accessibilityRole="header" style={[styles.subhead, { color: colors.ink }]}>Encontrar alguém</Text>
        <Field label="Nome de usuário" value={username} onChangeText={value => { setUsername(value); setFound(undefined); }}
          placeholder="@usuario" autoCapitalize="none" maxLength={25} colors={colors} />
        <Action label="Buscar pessoa" icon="search-outline" colors={colors} tone="primary" disabled={busy || !username.trim()} onPress={() => run(async () => {
          const result = await api<{ user: Account | null }>('/people/find', { method: 'POST', body: { username } });
          setFound(result.user);
        })} />
        {found ? <Person person={found} colors={colors}>
          {!directory.friends.some(item => item.id === found.id) && <Action label="Adicionar amigo" icon="person-add-outline" colors={colors} disabled={busy} onPress={() => action(found, 'invite')} />}
          <Action label="Bloquear" colors={colors} tone="danger" disabled={busy}
            onPress={() => confirmAction('Bloquear esta pessoa?', 'O acesso entre vocês às memórias compartilhadas diretamente será revogado.', 'Bloquear', () => action(found, 'block'))} />
        </Person> : found === null && <Text style={{ color: colors.muted }}>Nenhuma pessoa encontrada.</Text>}
      </View>
      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.subhead, { color: colors.ink }]}>Amizades e solicitações</Text>
        {busy && !directory.friends.length && <ActivityIndicator color={colors.accent} />}
        {!busy && !directory.friends.length && <Empty icon="people-outline" title="Sua lista ainda está vazia" colors={colors} />}
        {directory.friends.map(person => (
          <Person key={person.id} person={person} colors={colors}>
            {person.status === 'pending' && !person.outgoing && <Action label="Aceitar" colors={colors} disabled={busy} onPress={() => action(person, 'accept')} />}
            {person.status === 'pending' && person.outgoing === 1 && <Text style={{ color: colors.muted }}>Convite enviado</Text>}
            <Action label={person.status === 'accepted' ? 'Remover amizade' : person.outgoing ? 'Cancelar convite' : 'Recusar'} colors={colors}
              disabled={busy} onPress={() => action(person, 'remove')} />
            {person.status === 'accepted' && <Action label={`Bloquear ${person.name}`} icon="ban-outline" compact colors={colors} tone="danger" disabled={busy}
              onPress={() => confirmAction('Bloquear esta pessoa?', 'O acesso entre vocês às memórias compartilhadas diretamente será revogado.', 'Bloquear', () => action(person, 'block'))} />}
          </Person>
        ))}
      </View>
      {directory.friends.some(friend => friend.status === 'accepted') && <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.subhead, { color: colors.ink }]}>Círculos</Text>
        {directory.circles.map(circle => <Text key={circle.id} style={[styles.detail, { color: colors.ink }]}>{circle.name} · {circle.ids.length} pessoas</Text>)}
        <Field label="Nome do círculo" value={circleName} onChangeText={setCircleName} maxLength={70} colors={colors} />
        <FriendChoices friends={directory.friends} ids={circleIds} change={setCircleIds} colors={colors} />
        <Action label="Criar círculo" icon="add" colors={colors} disabled={busy || !circleName.trim() || !circleIds.length} onPress={() => run(async () => {
          await api('/people/circles', { method: 'POST', body: { name: circleName, ids: circleIds } });
          setCircleName(''); setCircleIds([]); await refresh(); setNotice('Círculo criado.');
        })} />
      </View>}
      {archive(directory.friends)}
      <Action label="Atualizar pessoas" colors={colors} icon="refresh-outline" disabled={busy} onPress={() => run(refresh)} />
    </ScrollView>
  );
}

export function SocialNotices({ colors, onInvite, onShared }: { colors: Palette; onInvite: () => void; onShared: (id: string) => void }) {
  const { busy, notice, setNotice, run } = useTask();
  const [events, setEvents] = useState<AccountNotice[]>([]);
  const refresh = useCallback(async () => { setEvents((await api<{ events: AccountNotice[] }>('/notifications')).events); }, []);
  useEffect(() => { void run(refresh); }, [run, refresh]);
  return <ScrollView contentContainerStyle={styles.content}>
    <Heading title="Novidades" subtitle="Convites e contribuições das pessoas que você conhece." colors={colors} />
    <Feedback colors={colors} text={notice} onDismiss={() => setNotice('')} />
    <View style={styles.actions}>
      <Action label="Atualizar novidades" icon="refresh-outline" colors={colors} disabled={busy} onPress={() => run(refresh)} />
      {events.some(event => !event.readAt) && <Action label="Marcar como lidas" icon="checkmark-done-outline" colors={colors} disabled={busy} onPress={() => run(async () => {
        await api('/notifications/read', { method: 'POST' }); await refresh();
      })} />}
    </View>
    {!busy && !events.length && <Empty icon="notifications-outline" colors={colors} title="Você está em dia" />}
    {events.map(event => <Pressable key={event.id} accessibilityRole="button" style={[styles.item, { borderColor: colors.border }]}
      onPress={() => event.shareId ? onShared(event.shareId) : onInvite()}>
      <Text style={[styles.name, { color: colors.ink, fontWeight: event.readAt ? '400' : '700' }]}>
        {event.kind === 'invite' ? `${event.name} enviou uma solicitação de amizade`
          : event.kind === 'shared' ? `${event.name} compartilhou uma memória com você` : `${event.name} adicionou uma contribuição`}
      </Text>
      {event.title && <Text style={{ color: colors.muted }}>{event.title}</Text>}
    </Pressable>)}
  </ScrollView>;
}

function Destinations({ network, choice, change, colors, privateAllowed }: {
  network: Network; choice: Choice; change: (value: Choice) => void; colors: Palette; privateAllowed?: boolean;
}) {
  const selected = choice.ids.length + (choice.circle ? 1 : 0);
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={[styles.subhead, { color: colors.ink }]}>Quem pode acessar</Text>
    {privateAllowed && <Action label="Somente eu" icon="lock-closed-outline" tone={selected ? undefined : 'primary'} colors={colors} onPress={() => change({ ...choice, ids: [], circle: '' })} />}
    <FriendChoices friends={network.friends} ids={choice.ids} change={ids => change({ ...choice, ids })} colors={colors} />
    {!!network.circles.length && <View style={styles.actions}>{network.circles.map(circle =>
      <Action key={circle.id} label={`Círculo ${circle.name}`} icon="people-circle-outline" colors={colors}
        tone={choice.circle === circle.id ? 'primary' : undefined} onPress={() => change({ ...choice, circle: choice.circle === circle.id ? '' : circle.id })} />)}</View>}
    <View style={styles.actions}>
      <Action label="Podem contribuir" colors={colors} tone={choice.role === 'contributor' ? 'primary' : undefined} onPress={() => change({ ...choice, role: 'contributor' })} />
      <Action label="Somente leitura" colors={colors} tone={choice.role === 'reader' ? 'primary' : undefined} onPress={() => change({ ...choice, role: 'reader' })} />
    </View>
  </View>;
}

function chooseMemory(options: MemoryOption[], id: string, select: (value: string) => void, colors: Palette) {
  return <View style={styles.actions}>{options.slice(0, 30).map(option =>
    <Action key={option.id} label={`${option.title} · ${option.date}`} colors={colors} tone={id === option.id ? 'primary' : undefined}
      icon="bookmark-outline" onPress={() => select(id === option.id ? '' : option.id)} />)}</View>;
}

export function PrivateShares({ account, colors, draft, requested, clearDraft, options, packMemory, openMedia, onProfile, onSend, onPromoted, onBackToFeed }: {
  account: Account; colors: Palette; draft: string; clearDraft: () => void; options: MemoryOption[];
  requested?: string;
  onProfile: (id: string) => void;
  onSend: (id: string, replyTo?: string) => void;
  onPromoted: (id: string) => Promise<void>;
  onBackToFeed: () => void;
  packMemory: (id: string) => Promise<string>; openMedia: (files: Attachment[], index: number) => void;
}) {
  const { busy, notice, setNotice, run } = useTask();
  const [items, setItems] = useState<SharedItem[]>([]);
  const [network, setNetwork] = useState(blankNetwork);
  const [detail, setDetail] = useState<SharedDetail>();
  const [view, setView] = useState<{ memory: Memory; archive: string }> ();
  const [choice, setChoice] = useState(blankChoice);
  const [access, setAccess] = useState(false);
  const [composing, setComposing] = useState(!!draft);
  const [selected, setSelected] = useState(draft);
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const [contribution, setContribution] = useState('');
  const [selectContribution, setSelectContribution] = useState(false);
  const [stage, setStage] = useState('');
  const [editing, setEditing] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const requestKey = useRef('');
  const noteKey = useRef('');

  const fetchList = useCallback(async () => {
    const [shared, contacts] = await Promise.all([api<{ items: SharedItem[] }>('/shared'), api<Network>('/people')]);
    setItems(shared.items); setNetwork(contacts);
  }, []);
  useEffect(() => {
    void run(async () => {
      await fetchList();
      if (requested) {
        const current = await api<SharedDetail>(`/shared/${requested}`);
        setDetail(current);
        setShowHistory(false);
        setView(undefined);
        if (current.expiresAt) await loadArchive(requested);
      }
    });
  }, [fetchList, requested, run]);

  useEffect(() => {
    const expiresAt = detail?.expiresAt;
    if (!expiresAt) return;
    const timeout = setTimeout(() => {
      setView(undefined);
      setDetail(undefined);
      setNotice('Este momento expirou.');
    }, Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [detail?.expiresAt, setNotice]);

  function open(id: string) {
    void run(async () => {
      const current = await api<SharedDetail>(`/shared/${id}`);
      setDetail(current);
      setView(undefined); setAccess(false); setNote(''); setReply(''); setContribution(''); setEditing('');
      setShowHistory(false);
      if (current.expiresAt) await loadArchive(id);
    });
  }

  async function publish() {
    setStage('Preparando os arquivos…');
    try {
      const archive = JSON.parse(await packMemory(selected));
      setStage('Enviando a memória…');
      requestKey.current ||= newId();
      const result = await uploadShared<{ id: string }>('/shared', { ...choice, archive, requestKey: requestKey.current },
        progress => setStage(progress < 100 ? `Enviando a memória… ${progress}%` : 'Confirmando acesso…'));
      setDetail(await api<SharedDetail>(`/shared/${result.id}`));
      setComposing(false); setSelected(''); setChoice(blankChoice); requestKey.current = ''; clearDraft(); await fetchList();
    } finally { setStage(''); }
  }

  async function loadArchive(id: string, contribution?: string) {
    setView(undefined);
    const { archive } = await api<{ archive: unknown }>(`/shared/${id}/archive${contribution ? '/' + contribution : ''}`);
    const serialized = JSON.stringify(archive);
    const diary = await decodeBackup(serialized, async uri => uri);
    const memory = Object.values(diary.memories)[0];
    if (!memory) throw new Error('A memória está indisponível.');
    setView({ memory, archive: serialized });
  }

  function saveNote() {
    if (!detail) return;
    const id = detail.id;
    void run(async () => {
      try {
        if (editing) {
          await api(`/shared/${id}/contributions/${editing}`, { method: 'POST', body: { body: note } });
          setDetail(await api<SharedDetail>(`/shared/${id}`));
          setEditing(''); setNote('');
          return;
        }
        const archive = contribution ? JSON.parse(await packMemory(contribution)) : undefined;
        setStage('Enviando contribuição…');
        noteKey.current ||= newId();
        const body = { body: note, replyTo: reply || undefined, archive, requestKey: noteKey.current };
        if (archive) await uploadShared(`/shared/${id}/contributions`, body, progress => setStage(`Enviando contribuição… ${progress}%`));
        else await api(`/shared/${id}/contributions`, { method: 'POST', body });
        setDetail(await api<SharedDetail>(`/shared/${id}`));
        noteKey.current = '';
        setNote(''); setReply(''); setContribution(''); setSelectContribution(false);
      } finally { setStage(''); }
    });
  }

  const currentNotes = detail?.notes || [];
  function chooseAccess(current: SharedDetail) {
    setChoice({ ids: current.people.map(person => person.id), circle: '', role: current.people.some(person => person.role === 'contributor') ? 'contributor' : 'reader' });
    setAccess(value => !value);
  }
  function accessPanel(current: SharedDetail, theme: Palette) {
    return access && <>
      <Destinations network={network} choice={choice} change={setChoice} colors={theme} privateAllowed />
      <Action label="Salvar acesso" colors={theme} tone="primary" disabled={busy} onPress={() => run(async () => {
        await api(`/shared/${current.id}/access`, { method: 'POST', body: choice });
        setDetail(await api<SharedDetail>(`/shared/${current.id}`)); setAccess(false); setNotice('Acesso atualizado.');
      })} />
    </>;
  }
  function appreciate(current: SharedDetail) {
    void run(async () => {
      await api(`/shared/${current.id}/appreciation`, { method: 'POST', body: { active: !current.appreciated } });
      setDetail(await api<SharedDetail>(`/shared/${current.id}`));
    });
  }
  if (detail?.expiresAt) {
    const night = palette(true, colors.accent);
    const media = view?.memory.arquivos.filter(file => file.type !== 'document') || [];
    const cover = media[0];
    return <ScrollView style={{ backgroundColor: night.bg }} contentContainerStyle={styles.moment}>
      <View style={styles.momentTop}>
        <Action label="Voltar ao feed" icon="arrow-back" colors={night} compact onPress={onBackToFeed} />
        <SocialAvatar account={detail.creator} colors={night} onPress={() => onProfile(detail.creator.id)} />
        <View style={styles.grow}>
          <Text style={[styles.name, { color: night.ink }]}>{detail.creator.name}</Text>
          <Text style={{ color: night.muted }}>Disponível até {new Date(detail.expiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</Text>
        </View>
        {detail.role === 'owner' && <Action label="Alterar acesso" icon="lock-closed-outline" colors={night} compact onPress={() => chooseAccess(detail)} />}
      </View>
      <Feedback text={notice} colors={night} onDismiss={() => setNotice('')} />
      {accessPanel(detail, night)}
      {busy && !view && <ActivityIndicator color={night.accent} accessibilityLabel="Abrindo momento" />}
      {cover?.type === 'image' ? <Pressable style={styles.momentCover} accessibilityRole="button" accessibilityLabel="Ver foto do momento em tela cheia"
        onPress={() => openMedia(media, 0)}>
        <Image source={mediaUri(cover.uri)} style={StyleSheet.absoluteFill} contentFit="contain" />
      </Pressable> : cover && <MediaTile file={cover} style={styles.momentCover} onPress={() => openMedia(media, 0)} />}
      <View style={[styles.momentStory, !cover && { backgroundColor: night.soft }]}>
        <Text accessibilityRole="header" style={[styles.momentTitle, { color: night.ink }]}>{detail.title}</Text>
        {!!view?.memory.descricao && <Text selectable style={[styles.detail, { color: night.ink }]}>{view.memory.descricao}</Text>}
      </View>
      <View style={styles.momentActions}>
        <Action label={detail.appreciated ? 'Remover carinho' : 'Guardar com carinho'} icon={detail.appreciated ? 'heart' : 'heart-outline'}
          colors={night} disabled={busy} onPress={() => appreciate(detail)} />
        <Action label={detail.role === 'owner' ? 'Enviar na conversa' : 'Responder na conversa'} icon="paper-plane-outline"
          colors={night} onPress={() => onSend(detail.id, detail.role === 'owner' ? undefined : detail.creator.id)} />
        {detail.role === 'owner' && <Action label="Tornar memória permanente" icon="bookmark-outline"
          tone="primary" colors={night} disabled={busy} onPress={() => run(async () => {
            await api(`/social/post/${detail.id}/promote`, { method: 'POST' });
            setDetail(await api<SharedDetail>(`/shared/${detail.id}`));
            await onPromoted(detail.id);
            setNotice('Momento guardado como memória.');
          })} />}
      </View>
    </ScrollView>;
  }
  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Heading title={detail?.title || (composing ? 'Compartilhar memória' : 'Compartilhadas')}
        subtitle={detail ? `Criada por ${detail.creator.name} · ${detail.eventDay}` : 'Um lugar para guardar os momentos que vocês viveram juntos.'} colors={colors} />
      <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
      {!!stage && <View style={styles.actions}><ActivityIndicator color={colors.accent} /><Text accessibilityLiveRegion="polite" style={{ color: colors.ink }}>{stage}</Text></View>}
      {detail ? <>
        <View style={[styles.postPeople, { borderColor: colors.border, backgroundColor: colors.soft }]}>
          <SocialAvatar account={detail.creator} colors={colors} onPress={() => onProfile(detail.creator.id)} />
          <View style={styles.grow}>
            <Text style={[styles.name, { color: colors.ink }]}>{detail.creator.name}</Text>
            <Text style={{ color: colors.muted }}>{detail.people.length ? 'Memória conjunta' : 'Memória privada'} · @{detail.creator.username}</Text>
          </View>
          {detail.people.slice(0, 3).map(person =>
            <SocialAvatar key={person.id} account={person} colors={colors} size={32} onPress={() => onProfile(person.id)} />)}
        </View>
        <View style={styles.actions}>
          <Action label="Voltar para compartilhadas" icon="arrow-back" colors={colors} onPress={() => { setDetail(undefined); setView(undefined); void run(fetchList); }} />
          {!view && <Action label="Abrir conteúdo original" icon="images-outline" colors={colors} disabled={busy} onPress={() => run(() => loadArchive(detail.id))} />}
          <Action label="Atualizar memória" icon="refresh-outline" colors={colors} disabled={busy} onPress={() => open(detail.id)} />
          <Action label="Enviar na conversa" icon="paper-plane-outline" colors={colors} onPress={() => onSend(detail.id)} />
          <Action label={detail.appreciated ? 'Remover carinho' : 'Guardar com carinho'} icon={detail.appreciated ? 'heart' : 'heart-outline'}
            colors={colors} disabled={busy} onPress={() => appreciate(detail)} />
          {detail.role === 'owner' && <Action label="Alterar acesso" icon="lock-closed-outline" colors={colors} onPress={() => chooseAccess(detail)} />}
        </View>
        {accessPanel(detail, colors)}
        {view && <View style={[styles.form, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <Text style={[styles.subhead, { color: colors.ink }]}>{view.memory.titulo || 'Conteúdo da memória'}</Text>
          {!!view.memory.descricao && <Text selectable style={[styles.detail, { color: colors.ink }]}>{view.memory.descricao}</Text>}
          <View style={styles.actions}>
            {view.memory.arquivos.filter(file => file.type !== 'document').map((file, index, files) =>
              <MediaTile key={index} file={file} style={styles.preview} onPress={() => openMedia(files, index)} />)}
          </View>
          <Action label="Exportar uma cópia" icon="download-outline" colors={colors} onPress={() => run(() => saveBackupFile(view.archive, `RecordAI-${view.memory.date}.json`))} />
        </View>}
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.subhead, { color: colors.ink }]}>Participantes</Text>
          {detail.people.length ? <Text style={[styles.detail, { color: colors.muted }]}>{detail.people.map(person => person.name).join(' · ')}</Text>
            : <Text style={{ color: colors.muted }}>Acesso privado.</Text>}
        </View>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={[styles.subhead, { color: colors.ink }]}>Contribuições</Text>
          {!!detail.history?.length && <Action label={showHistory ? 'Ocultar histórico' : 'Histórico de alterações'} icon="time-outline"
            colors={colors} onPress={() => setShowHistory(!showHistory)} />}
          {showHistory && detail.history?.map(change => <Text key={change.id} style={{ color: colors.muted }}>
            {change.name} {({ added: 'adicionou uma contribuição', edited: 'editou uma contribuição', removed: 'removeu uma contribuição', access: 'alterou o acesso' })[change.kind]}
            {' · '}{new Date(change.createdAt).toLocaleString('pt-BR')}
          </Text>)}
          {currentNotes.length === 0 && <Text style={{ color: colors.muted }}>Ainda não há contribuições.</Text>}
          {currentNotes.map(item => <View key={item.id} style={[styles.item, { borderColor: colors.border }, item.replyTo && styles.reply]}>
            <Text style={[styles.name, { color: colors.ink }]}>{item.name}</Text>
            <Text style={{ color: colors.muted }}>{new Date(item.createdAt).toLocaleDateString('pt-BR')}{item.replyTo ? ` · Resposta a ${currentNotes.find(note => note.id === item.replyTo)?.name || 'uma contribuição'}` : ''}</Text>
            {!!item.body && <Text selectable style={[styles.detail, { color: colors.ink }]}>{item.body}</Text>}
            <View style={styles.actions}>
              {!!item.attachment && <Action label="Abrir mídia enviada" icon="attach-outline" colors={colors} disabled={busy} onPress={() => run(() => loadArchive(detail.id, item.id))} />}
              {detail.role !== 'reader' && <Action label="Responder" colors={colors} onPress={() => { setEditing(''); setReply(item.id); noteKey.current = ''; }} />}
              {item.author === account.id && item.body !== 'Contribuição removida.' && <Action label="Editar meu comentário" colors={colors}
                onPress={() => { setEditing(item.id); setNote(item.body); setReply(''); }} />}
              {item.author === account.id && item.body !== 'Contribuição removida.' && <Action label="Excluir minha contribuição" colors={colors} tone="danger" disabled={busy}
                onPress={() => confirmAction('Excluir sua contribuição?', 'O texto e os arquivos dessa contribuição serão removidos do conjunto compartilhado.', 'Excluir', () => {
                  void run(async () => {
                    await api(`/shared/${detail.id}/contributions/${item.id}`, { method: 'DELETE' });
                    setDetail(await api<SharedDetail>(`/shared/${detail.id}`));
                  });
                })} />}
            </View>
          </View>)}
          {(detail.role !== 'reader' || editing) && <View>
            {!!reply && <View style={styles.actions}>
              <Text style={{ color: colors.muted }}>Respondendo a {currentNotes.find(item => item.id === reply)?.name}</Text>
              <Action label="Cancelar resposta" colors={colors} onPress={() => setReply('')} />
            </View>}
            <Field label="Seu relato ou comentário" multiline colors={colors} value={note} maxLength={4000} onChangeText={value => { setNote(value); noteKey.current = ''; }} />
            {!editing && <Action label={selectContribution ? 'Ocultar suas memórias' : 'Anexar mídia de uma memória sua'} icon="attach-outline" colors={colors}
              onPress={() => setSelectContribution(!selectContribution)} />}
            {!editing && selectContribution && chooseMemory(options, contribution, value => { setContribution(value); noteKey.current = ''; }, colors)}
            <Action label={editing ? 'Salvar comentário' : 'Enviar contribuição'} colors={colors} tone="primary" disabled={busy || (!note.trim() && (!contribution || !!editing))} onPress={saveNote} />
            {!!editing && <Action label="Cancelar edição" colors={colors} onPress={() => { setEditing(''); setNote(''); }} />}
          </View>}
        </View>
      </> : composing ? <>
        {!draft && <>
          <Text accessibilityRole="header" style={[styles.subhead, { color: colors.ink }]}>Escolha uma memória salva</Text>
          {chooseMemory(options, selected, value => { setSelected(value); requestKey.current = ''; }, colors)}
        </>}
        {draft && <Text style={[styles.subhead, { color: colors.ink }]}>{options.find(item => item.id === selected)?.title}</Text>}
        {!network.friends.some(friend => friend.status === 'accepted') && <Empty icon="people-outline" title="Adicione amigos para compartilhar"
          detail="Solicitações e círculos ficam na área Pessoas." colors={colors} />}
        <Destinations network={network} choice={choice} change={value => { setChoice(value); requestKey.current = ''; }} colors={colors} />
        <View style={styles.actions}>
          <Action label="Compartilhar com selecionados" icon="lock-closed-outline" colors={colors} tone="primary"
            disabled={busy || !selected || (!choice.ids.length && !choice.circle)} onPress={() => run(publish)} />
          <Action label="Cancelar" colors={colors} disabled={busy} onPress={() => { setComposing(false); setSelected(''); clearDraft(); }} />
        </View>
      </> : <>
        <View style={styles.actions}>
          <Action label="Compartilhar uma memória" icon="add" colors={colors} tone="primary" disabled={busy || !options.length}
            onPress={() => { setChoice(blankChoice); setComposing(true); }} />
          <Action label="Atualizar compartilhadas" icon="refresh-outline" colors={colors} disabled={busy} onPress={() => run(fetchList)} />
        </View>
        {items.length === 0 && <Empty icon="albums-outline" title="Nenhuma memória compartilhada" detail="Você pode convidar amigos a partir de uma memória salva." colors={colors} />}
        {items.map(item => <Pressable key={item.id} style={[styles.item, { borderColor: colors.border }]} accessibilityRole="button" onPress={() => open(item.id)}>
          <Text style={[styles.subhead, { color: colors.ink }]}>{item.title}</Text>
          <Text style={{ color: colors.muted }}>{item.eventDay} · {item.role === 'owner' ? 'Criada por você' : 'Compartilhada com você'}</Text>
        </Pressable>)}
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  moment: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 16, paddingBottom: 30, gap: 14 },
  momentTop: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 5 },
  momentCover: { aspectRatio: 1.35, width: '100%', maxHeight: 470, backgroundColor: '#0F0D0C' },
  momentStory: { padding: 18, gap: 10, justifyContent: 'center', flexGrow: 1, minHeight: 114 },
  momentTitle: { fontFamily: journalFont, fontSize: 38, letterSpacing: -1.1 },
  momentActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  postPeople: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', padding: 12, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  content: { width: '100%', maxWidth: 900, alignSelf: 'center', padding: 23, paddingBottom: 58, gap: 15 },
  heading: { gap: 8, marginBottom: 7 },
  title: { fontFamily: journalFont, fontSize: 46, lineHeight: 50, letterSpacing: -1.6 },
  subhead: { fontFamily: journalFont, fontSize: 25, lineHeight: 29 },
  detail: { fontSize: 15, lineHeight: 22 },
  name: { fontSize: 16, fontWeight: '600' },
  form: { padding: 17, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8 },
  section: { gap: 8, marginTop: 8 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  grow: { flex: 1, minWidth: 115 },
  person: { minHeight: 61, alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 11, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
  initials: { width: 39, height: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
  preview: { width: 100, height: 100 },
  item: { paddingVertical: 13, gap: 5, borderBottomWidth: StyleSheet.hairlineWidth },
  reply: { marginLeft: 17, paddingLeft: 10, borderLeftWidth: StyleSheet.hairlineWidth },
});
