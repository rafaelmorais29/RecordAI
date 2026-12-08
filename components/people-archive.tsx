import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { errorText } from '../hooks/use-diary';
import type { Friend } from '../lib/accounts';
import { newId, richText, type Attachment, type PersonProfile } from '../lib/diary';
import { Action, confirmAction, Empty, Feedback, Field, journalFont, type Palette } from './diary-ui';
import { pickerAttachment } from './memory-editor';
import { MediaTile } from './memory-media';

const maxPhotos = 8;
const blank = (name = ''): PersonProfile => ({ id: newId(), name, notes: '', photos: [] });

export function PeopleArchive({ contacts, names, friends, colors, onPerson, save, remove, openMedia }: {
  contacts: PersonProfile[]; names: string[]; friends: Friend[]; colors: Palette; onPerson: (name: string) => void;
  save: (record: PersonProfile) => Promise<void>; remove: (id: string) => Promise<void>;
  openMedia: (files: Attachment[], index: number) => void;
}) {
  const [draft, setDraft] = useState<PersonProfile>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const listedNames = new Set(contacts.map(person => richText(person.name)));
  const unlisted = names.filter(name => !listedNames.has(richText(name)));

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try { await action(); }
    catch (error) { setNotice(errorText(error)); }
    finally { setBusy(false); }
  }

  return <View style={[styles.section, { borderColor: colors.border }]}>
    <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>Pessoas da minha história</Text>
    <Feedback text={notice} colors={colors} onDismiss={() => setNotice('')} />
    {draft ? <>
      <Field label="Nome desta pessoa" colors={colors} value={draft.name} maxLength={90} onChangeText={name => setDraft({ ...draft, name })} />
      <Field label="Notas privadas" colors={colors} value={draft.notes} maxLength={1200} multiline onChangeText={notes => setDraft({ ...draft, notes })} />
      {friends.some(friend => friend.status === 'accepted') && <View style={styles.actions}>
        <Text style={{ color: colors.muted }}>Vincular a uma amizade</Text>
        {friends.filter(friend => friend.status === 'accepted').map(friend => (
          <Action key={friend.id} colors={colors} label={`@${friend.username}`} tone={draft.accountId === friend.id ? 'primary' : undefined}
            onPress={() => setDraft({ ...draft, accountId: draft.accountId === friend.id ? undefined : friend.id })} />
        ))}
      </View>}
      <View style={styles.actions}>
        {draft.consentAt ? <Action label="Revogar autorização e remover retratos" colors={colors} tone="danger" disabled={busy}
          onPress={() => confirmAction('Remover os retratos autorizados?', 'A mudança será aplicada aos retratos desta ficha ao salvar.', 'Remover',
            () => setDraft({ ...draft, photos: [], consentAt: undefined }))} />
          : <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: false }} style={styles.consent}
            onPress={() => setDraft({ ...draft, consentAt: Date.now() })}>
            <Text style={{ color: colors.accent }}>Registrar autorização para guardar retratos</Text>
          </Pressable>}
        <Action label="Escolher retratos autorizados" icon="images-outline" colors={colors}
          disabled={!draft.consentAt || busy || draft.photos.length >= maxPhotos} onPress={() => run(async () => {
            const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: maxPhotos - draft.photos.length, quality: 1 });
            if (!result.canceled) setDraft({ ...draft, photos: [...draft.photos, ...result.assets.map(pickerAttachment)].slice(0, maxPhotos) });
          })} />
      </View>
      {draft.consentAt && <Text style={{ color: colors.muted }}>Autorização registrada em {new Date(draft.consentAt).toLocaleDateString('pt-BR')} · {draft.photos.length} de {maxPhotos} retratos.</Text>}
      <View style={styles.actions}>
        {draft.photos.map((photo, index) => <View key={`${photo.uri}-${index}`}>
          <MediaTile file={photo} style={styles.portrait} onPress={() => openMedia(draft.photos, index)} />
          <Action label={`Remover retrato ${index + 1}`} icon="close" colors={colors} compact disabled={busy}
            onPress={() => setDraft({ ...draft, photos: draft.photos.filter((_, item) => item !== index) })} />
        </View>)}
      </View>
      <View style={styles.actions}>
        <Action label="Salvar ficha da pessoa" colors={colors} icon="checkmark" tone="primary" disabled={busy || !draft.name.trim()} onPress={() => run(async () => {
          await save({ ...draft, name: draft.name.trim(), notes: draft.notes.trim() });
          setDraft(undefined);
        })} />
        <Action label="Cancelar ficha" colors={colors} disabled={busy} onPress={() => setDraft(undefined)} />
      </View>
    </> : <>
      <Text style={{ color: colors.muted }}>Reúna retratos autorizados e encontre as memórias de cada pessoa.</Text>
      <Action label="Cadastrar pessoa" icon="person-add-outline" colors={colors} onPress={() => setDraft(blank())} />
      {!contacts.length && !unlisted.length && <Empty icon="people-circle-outline" title="Nenhuma pessoa catalogada" colors={colors} />}
      {contacts.map(person => <View key={person.id} style={[styles.person, { borderColor: colors.border }]}>
        {person.photos[0] && <MediaTile file={person.photos[0]} style={styles.portrait} onPress={() => openMedia(person.photos, 0)} />}
        <View style={styles.personText}>
          <Text style={[styles.name, { color: colors.ink }]}>{person.name}</Text>
          {!!person.notes && <Text style={{ color: colors.muted }} numberOfLines={2}>{person.notes}</Text>}
          <View style={styles.actions}>
            <Action label="Ver memórias" icon="arrow-forward" colors={colors} onPress={() => onPerson(person.name)} />
            <Action label="Editar ficha" colors={colors} onPress={() => setDraft(person)} />
            <Action label="Remover ficha" tone="danger" colors={colors} onPress={() => confirmAction('Remover esta ficha?', 'Os retratos da ficha serão removidos. As memórias marcadas continuarão no diário.', 'Remover',
              () => { void run(() => remove(person.id)); })} />
          </View>
        </View>
      </View>)}
      {unlisted.map(name => <View key={name} style={[styles.person, { borderColor: colors.border }]}>
        <Text style={[styles.name, styles.personText, { color: colors.ink }]}>{name}</Text>
        <Action label="Ver memórias" colors={colors} onPress={() => onPerson(name)} />
        <Action label="Criar ficha" colors={colors} onPress={() => setDraft(blank(name))} />
      </View>)}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 20, marginTop: 10, gap: 8 },
  title: { fontFamily: journalFont, fontSize: 30, letterSpacing: -0.4 },
  name: { fontFamily: journalFont, fontSize: 22 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  consent: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 7 },
  person: { borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingVertical: 12 },
  personText: { flex: 1, minWidth: 152, gap: 4 },
  portrait: { width: 78, height: 78, borderRadius: 6 },
});
