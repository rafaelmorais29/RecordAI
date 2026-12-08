import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Attachment, Memory } from '../lib/diary';
import { Action, journalFont, type Palette } from './diary-ui';
import { MediaTile } from './memory-media';

export function MemoryReader({ memory, colors, onBack, onEdit, onShare, openMedia, related, analysisStatus }: {
  memory: Memory; colors: Palette; onBack: () => void; onEdit: () => void; onShare: () => void;
  openMedia: (files: Attachment[], index: number) => void; related?: React.ReactNode;
  analysisStatus?: 'ready' | 'running' | 'failed';
}) {
  const cover = memory.arquivos.findIndex(file => file.type === 'image');
  const date = new Date(`${memory.date}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  return <ScrollView contentContainerStyle={styles.content}>
    <View style={styles.toolbar}>
      <Action label="Voltar ao diário" icon="arrow-back" colors={colors} onPress={onBack} />
      <View style={styles.actions}>
        <Action label="Compartilhar com amigos" icon="people-outline" colors={colors} onPress={onShare} />
        <Action label="Editar memória" icon="create-outline" colors={colors} tone="primary" onPress={onEdit} />
      </View>
    </View>
    {analysisStatus === 'running' && <Text accessibilityLiveRegion="polite" style={{ color: colors.muted }}>A IA está analisando suas mídias.</Text>}
    {analysisStatus === 'ready' && <Action label="Revisar sugestões de IA" colors={colors} icon="sparkles-outline" onPress={onEdit} />}
    {analysisStatus === 'failed' && <Action label="Ver falhas de análise" colors={colors} icon="alert-circle-outline" onPress={onEdit} />}
    <View style={[styles.coverTitle, { borderColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.accent }]}>{[date, memory.time, memory.localizacao].filter(Boolean).join(' · ')}</Text>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{memory.titulo || 'Memória sem título'}</Text>
      {!!memory.categoria && <Text style={{ color: colors.muted }}>{memory.categoria}</Text>}
    </View>
    {cover >= 0 && <MediaTile file={memory.arquivos[cover]} style={styles.cover} onPress={() => openMedia(memory.arquivos, cover)} />}
    {!!memory.descricao && <Text selectable style={[styles.story, { color: colors.ink }]}>{memory.descricao}</Text>}
    {(memory.pessoas.length > 0 || memory.humor || memory.etiquetas.length > 0) && <View style={[styles.context, { borderColor: colors.border }]}>
      {memory.pessoas.length > 0 && <Text style={{ color: colors.muted }}>{memory.pessoas.join(' · ')}</Text>}
      {!!memory.humor && <Text style={{ color: colors.muted }}>{memory.humor}</Text>}
      {!!memory.etiquetas.length && <Text style={{ color: colors.accent }}>{memory.etiquetas.map(tag => `#${tag}`).join('  ')}</Text>}
    </View>}
    <View style={styles.actions}>
      {memory.arquivos.map((file, index) => index !== cover &&
        <MediaTile key={`${file.uri}-${index}`} file={file} style={styles.tile} onPress={() => openMedia(memory.arquivos, index)} />)}
    </View>
    {related}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 860, alignSelf: 'center', padding: 22, paddingBottom: 60, gap: 16 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  actions: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' },
  coverTitle: { paddingTop: 12, paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  label: { fontSize: 14, fontWeight: '600', letterSpacing: 0.45 },
  title: { fontFamily: journalFont, fontSize: 49, lineHeight: 53, letterSpacing: -1.5 },
  cover: { aspectRatio: 1.6, width: '100%', maxHeight: 420, borderRadius: 6 },
  story: { fontFamily: journalFont, fontSize: 21, lineHeight: 33, paddingVertical: 6 },
  context: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14, gap: 7 },
  tile: { width: 96, height: 96 },
});
