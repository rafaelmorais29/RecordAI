import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, type Circle, type Friend } from '../lib/accounts';
import type { Album } from '../lib/diary';
import { errorText } from '../hooks/use-diary';
import { Action, Empty, journalFont, type Palette } from './diary-ui';
import { SocialAvatar } from './social-edition';

export type Publication = { mode: 'private' | 'people' | 'circle'; ids: string[]; circle: string; album: string; role: 'reader' | 'contributor'; hours: number };
export const initialPublication: Publication = { mode: 'private', ids: [], circle: '', album: '', role: 'contributor', hours: 24 };

export function PublicationControls({ value, change, albums, moment, colors }: {
  value: Publication; change: (next: Publication) => void; albums: Album[]; moment: boolean; colors: Palette;
}) {
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    void api<{ friends: Friend[]; circles: Circle[] }>('/people').then(response => {
      if (active) { setFriends(response.friends.filter(friend => friend.status === 'accepted')); setCircles(response.circles); }
    }).catch(reason => { if (active) setError(errorText(reason)); });
    return () => { active = false; };
  }, [open]);
  const summary = value.mode === 'private' ? 'Somente eu' : value.mode === 'circle'
    ? circles.find(item => item.id === value.circle)?.name || 'Selecionar círculo' : `${value.ids.length} pessoas`;
  return <View style={[styles.controls, { borderColor: colors.border }]}>
    <View style={styles.row}>
      <Text style={[styles.title, styles.flex, { color: colors.ink }]}>{moment ? 'Quem pode ver o momento' : 'Audiência e álbum'}</Text>
      <Action icon={value.mode === 'private' ? 'lock-closed-outline' : 'people-outline'}
        label={open ? 'Fechar opções' : moment && !value.ids.length && !value.circle ? 'Escolher audiência' : summary} colors={colors} onPress={() => setOpen(!open)} />
    </View>
    {open && <>
      {!!error && <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</Text>}
      <View style={styles.actions}>
        {(['private', 'people', 'circle'] as const).filter(mode => !moment || mode !== 'private').map(mode => (
          <Action key={mode} label={{ private: 'Somente eu', people: 'Amigos selecionados', circle: 'Um círculo' }[mode]}
            colors={colors} tone={value.mode === mode ? 'primary' : undefined} onPress={() => change({ ...value, mode })} />
        ))}
      </View>
      {value.mode === 'people' && (friends.length ? friends.map(friend => (
        <Pressable key={friend.id} accessibilityRole="checkbox" accessibilityLabel={friend.name}
          accessibilityState={{ checked: value.ids.includes(friend.id) }}
          style={[styles.person, { backgroundColor: value.ids.includes(friend.id) ? colors.soft : colors.surface }]}
          onPress={() => change({ ...value, ids: value.ids.includes(friend.id) ? value.ids.filter(id => id !== friend.id) : [...value.ids, friend.id] })}>
          <SocialAvatar account={friend} size={33} colors={colors} /><Text style={{ color: colors.ink }}>{friend.name}</Text>
        </Pressable>
      )) : <Empty icon="people-outline" title="Nenhuma amizade aceita" colors={colors} />)}
      {value.mode === 'circle' && (circles.length ? <View style={styles.actions}>{circles.map(circle =>
        <Action key={circle.id} label={circle.name} colors={colors} tone={value.circle === circle.id ? 'primary' : undefined}
          onPress={() => change({ ...value, circle: circle.id })} />)}</View> : <Empty icon="people-circle-outline" title="Nenhum círculo disponível" colors={colors} />)}
      {!moment && value.mode !== 'private' && <>
        <Text style={[styles.caption, { color: colors.muted }]}>Participantes</Text>
        <View style={styles.actions}>
          <Action label="Podem contribuir" colors={colors} tone={value.role === 'contributor' ? 'primary' : undefined} onPress={() => change({ ...value, role: 'contributor' })} />
          <Action label="Somente leitura" colors={colors} tone={value.role === 'reader' ? 'primary' : undefined} onPress={() => change({ ...value, role: 'reader' })} />
        </View>
      </>}
      {moment && <>
        <Text style={[styles.caption, { color: colors.muted }]}>Disponível por</Text>
        <View style={styles.actions}>{[1, 12, 24, 48].map(hours => <Action key={hours} label={`${hours} h`} colors={colors}
          tone={value.hours === hours ? 'primary' : undefined} onPress={() => change({ ...value, hours })} />)}</View>
      </>}
      {!moment && !!albums.length && <>
        <Text style={[styles.caption, { color: colors.muted }]}>{value.mode === 'private' ? 'Adicionar ao álbum pessoal' : 'Quem receber a recordação poderá ver o nome do álbum.'}</Text>
        <View style={styles.actions}>{albums.map(album => <Action key={album.id} label={album.title} icon="albums-outline" colors={colors}
          tone={value.album === album.id ? 'primary' : undefined} onPress={() => change({ ...value, album: value.album === album.id ? '' : album.id })} />)}</View>
      </>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  controls: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8, paddingVertical: 9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  flex: { flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  title: { fontSize: 21, fontFamily: journalFont },
  caption: { fontSize: 13, lineHeight: 18 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, minHeight: 44 },
});
