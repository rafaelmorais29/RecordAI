import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Analysis } from '../hooks/use-memory-analysis';
import type { Suggestion } from '../lib/diary-ai';
import { MAX_ATTACHMENTS, splitLabels, validDay, type Album, type Attachment, type Memory } from '../lib/diary';
import { Action, confirmAction, Field, journalFont, type Palette } from './diary-ui';
import { IntegratedCamera } from './integrated-camera';
import { initialPublication, PublicationControls, type Publication } from './publication-controls';
import { MediaTile, useVoiceRecorder } from './memory-media';

export const pickerAttachment = (asset: ImagePicker.ImagePickerAsset): Attachment => ({
  uri: asset.uri,
  type: asset.type === 'video' || asset.mimeType?.startsWith('video/') ? 'video' : 'image',
  name: asset.fileName || undefined,
  mimeType: asset.mimeType,
});

const isVisual = (file: Attachment) => file.type === 'image' || file.type === 'video';

function attachmentType(name: string, mime?: string): Attachment['type'] {
  if (mime?.startsWith('image/') || /\.(avif|heic|heif|jpe?g|png|gif|webp)$/i.test(name)) return 'image';
  if (mime?.startsWith('video/') || /\.(mp4|mov|webm|m4v|3gp|avi)$/i.test(name)) return 'video';
  return mime?.startsWith('audio/') ? 'audio' : 'document';
}

export function MemoryEditor({ initial, existing, busy, colors, run, onSave, onClose, onTrash, onExport, onShare, openMedia, notice, analyze, automatic, analysis, forgetAnalysis, albums, moment, progress }: {
  initial: Memory;
  existing: boolean;
  busy: boolean;
  colors: Palette;
  run: (action: () => Promise<void>) => void;
  onSave: (memory: Memory, publication: Publication) => Promise<void>;
  onClose: () => void;
  onTrash: () => void;
  onExport: () => void;
  onShare: () => void;
  openMedia: (files: Attachment[], index: number) => void;
  notice: React.ReactNode;
  analyze?: (file: Attachment) => void;
  automatic: boolean;
  analysis: Record<string, Analysis>;
  forgetAnalysis: (uri: string) => void;
  albums: Album[];
  moment: boolean;
  progress?: number;
}) {
  const [draft, setDraft] = useState(initial);
  const [people, setPeople] = useState(initial.pessoas.join(', '));
  const [tags, setTags] = useState(initial.etiquetas.join(', '));
  const [review, setReview] = useState<{ uri: string; suggestion: Suggestion }>();
  const [camera, setCamera] = useState(false);
  const [details, setDetails] = useState(false);
  const [publication, setPublication] = useState<Publication>(moment ? { ...initialPublication, mode: 'people' } : initialPublication);
  const voice = useVoiceRecorder();
  const visuals = draft.arquivos.filter(isVisual).length;
  const others = draft.arquivos.length - visuals;
  const remaining = Math.max(0, MAX_ATTACHMENTS - visuals);
  const dirty = draft !== initial || people !== initial.pessoas.join(', ') || tags !== initial.etiquetas.join(', ');
  const isShared = !existing && publication.mode !== 'private';
  const audienceMissing = isShared && (publication.mode === 'people' ? !publication.ids.length : !publication.circle);

  function change<K extends keyof Memory>(key: K, value: Memory[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  function attach(files: Attachment[]) {
    let space = remaining;
    let extras = Math.max(0, MAX_ATTACHMENTS - others);
    const accepted = files.filter(file => isVisual(file) ? space-- > 0 : extras-- > 0);
    setDraft(current => ({ ...current, arquivos: [...current.arquivos, ...accepted] }));
    if (automatic && analyze) {
      for (const file of accepted) if (file.type !== 'document') analyze(file);
    }
  }

  function move(index: number, step: number) {
    setDraft(current => {
      const target = index + step;
      if (target < 0 || target >= current.arquivos.length) return current;
      const files = [...current.arquivos];
      const [attachment] = files.splice(index, 1);
      files.splice(target, 0, attachment);
      return { ...current, arquivos: files };
    });
  }

  function validate() {
    if (!validDay(draft.date)) throw new Error('Informe uma data válida no formato AAAA-MM-DD.');
    if (draft.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) throw new Error('Informe o horário no formato HH:MM.');
    if (![draft.titulo, draft.descricao, draft.localizacao, draft.humor, draft.categoria, people, tags].some(value => value.trim()) && !draft.arquivos.length) {
      throw new Error('Escreva algo ou adicione uma mídia para guardar a memória.');
    }
    return { ...draft, titulo: draft.titulo.trim(), categoria: draft.categoria.trim(), humor: draft.humor.trim(), localizacao: draft.localizacao.trim(), pessoas: splitLabels(people), etiquetas: splitLabels(tags) };
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
      <View style={styles.bar}>
        <Action label="Fechar edição" colors={colors} compact icon="close" disabled={busy || voice.recording}
          onPress={() => dirty ? confirmAction('Descartar alterações?', 'As mudanças desta edição serão perdidas.', 'Descartar', onClose) : onClose()} />
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>{existing ? 'Editar memória' : moment ? 'Novo momento' : 'Nova recordação'}</Text>
        <Action label={busy && progress !== undefined ? `Enviando ${progress}%` : moment ? 'Compartilhar momento' : isShared ? 'Compartilhar' : existing ? 'Salvar' : 'Guardar'}
          tone="primary" colors={colors} disabled={busy || voice.recording || audienceMissing} onPress={() => run(async () => onSave(validate(), publication))} />
      </View>
      {notice}
      <Field label="Relato" colors={colors} value={draft.descricao} placeholder={moment ? 'O que está acontecendo agora?' : 'O que vale lembrar deste momento?'}
        onChangeText={value => change('descricao', value)} multiline maxLength={moment ? 2000 : 18000} />
      <View style={[styles.captureBand, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text accessibilityRole="header" style={[styles.heading, styles.mediaHeading, { color: colors.ink }]}>Mídias e anexos</Text>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.muted }}>
        {visuals} de {MAX_ATTACHMENTS} fotos e vídeos · {remaining === 0 ? 'Limite atingido' : `${remaining} vagas`}
      </Text>
      <View style={styles.actions}>
        <Action label="Galeria" icon="images-outline" colors={colors} disabled={busy || !remaining || voice.recording} onPress={() => run(async () => {
          const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: remaining,
            quality: 1, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
          });
          if (!result.canceled) attach(result.assets.map(pickerAttachment));
        })} />
        <Action label="Câmera" icon="camera-outline" colors={colors} disabled={busy || !remaining || voice.recording} onPress={() => setCamera(true)} />
        <Action label={voice.recording ? 'Parar gravação' : 'Gravar áudio'} icon={voice.recording ? 'stop-circle-outline' : 'mic-outline'}
          colors={colors} disabled={busy || (others >= MAX_ATTACHMENTS && !voice.recording)} onPress={() => run(async () => {
            const file = await voice.toggle();
            if (file) attach([file]);
          })} />
        <Action label="Anexar arquivo" icon="attach-outline" colors={colors} disabled={busy || others >= MAX_ATTACHMENTS || voice.recording} onPress={() => run(async () => {
          const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, base64: false, multiple: true });
          if (!result.canceled) attach(result.assets.map(asset => ({
            uri: asset.uri, name: asset.name, mimeType: asset.mimeType,
            type: attachmentType(asset.name, asset.mimeType),
          })));
        })} />
      </View>
      <View style={styles.actions}>
        {draft.arquivos.map((file, index) => {
          const task = analysis[file.uri];
          const pending = task?.status === 'running' || task?.status === 'waiting';
          return (
          <View key={`${file.uri}-${index}`} style={styles.preview}>
            <MediaTile file={file} style={styles.tile} onPress={() => { if (!voice.recording) openMedia(draft.arquivos, index); }} />
            <Text style={{ color: colors.muted, textAlign: 'center' }}>{index + 1}</Text>
            <View style={styles.actions}>
              <Action label={`Mover anexo ${index + 1} para antes`} icon="chevron-back" colors={colors} compact disabled={index === 0 || busy} onPress={() => move(index, -1)} />
              <Action label={`Mover anexo ${index + 1} para depois`} icon="chevron-forward" colors={colors} compact disabled={index + 1 === draft.arquivos.length || busy} onPress={() => move(index, 1)} />
              <Action label={`Remover anexo ${index + 1}`} icon="close" colors={colors} compact disabled={busy || voice.recording}
                onPress={() => {
                  change('arquivos', draft.arquivos.filter((_, item) => item !== index));
                  forgetAnalysis(file.uri);
                  if (review?.uri === file.uri) setReview(undefined);
                }} />
            </View>
            {pending && <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, textAlign: 'center' }}>{task?.status === 'running' ? 'Analisando…' : 'Na fila'}</Text>}
            {task?.status === 'failed' && <Text numberOfLines={2} style={{ color: colors.danger }}>{task.message}</Text>}
            {task?.status === 'ready' ? <Action label="Revisar sugestão" icon="sparkles-outline" colors={colors} onPress={() => setReview({ uri: file.uri, suggestion: task.value })} />
              : analyze && file.type !== 'document' && !pending && <Action label={task?.status === 'failed' ? 'Tentar análise novamente' : 'Analisar mídia'}
                icon="sparkles-outline" colors={colors} onPress={() => confirmAction('Enviar anexo para análise?',
                  'O servidor configurado e o Gemini receberão este arquivo.', 'Enviar', () => analyze(file), false)} />}
          </View>
          );
        })}
      </View>
      </View>
      {review && (
        <View style={[styles.suggestion, { borderColor: colors.border }]}>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink }]}>Sugestão de IA</Text>
          {!!review.suggestion.title && <Text style={{ color: colors.ink }}>{review.suggestion.title}</Text>}
          <Text selectable style={{ color: colors.ink }}>{review.suggestion.description}</Text>
          {!!review.suggestion.category && <Text style={{ color: colors.muted }}>Categoria sugerida · {review.suggestion.category}</Text>}
          {!!review.suggestion.tags.length && <Text style={{ color: colors.muted }}>{review.suggestion.tags.join(', ')}</Text>}
          <View style={styles.actions}>
            <Action label="Adicionar ao relato" colors={colors} onPress={() => {
              const { suggestion, uri } = review;
              setDraft(current => ({
                ...current, titulo: current.titulo || suggestion.title, categoria: current.categoria || suggestion.category,
                descricao: [current.descricao, suggestion.description].filter(Boolean).join('\n\n').slice(0, 18000),
              }));
              setTags(current => splitLabels([current, ...suggestion.tags].join(',')).join(', '));
              forgetAnalysis(uri);
              setReview(undefined);
            }} />
            <Action label="Dispensar" colors={colors} onPress={() => { forgetAnalysis(review.uri); setReview(undefined); }} />
          </View>
        </View>
      )}
      <View style={styles.writing}>
        <Field label="Título" colors={colors} value={draft.titulo} placeholder="Dê um nome a este momento" onChangeText={value => change('titulo', value)} maxLength={140} />
        <View style={styles.row}>
          <View style={styles.fill}><Field colors={colors} label="Data" placeholder="AAAA-MM-DD" value={draft.date} onChangeText={value => change('date', value)} maxLength={10} /></View>
          <View style={styles.fill}><Field colors={colors} label="Horário" placeholder="HH:MM" value={draft.time} onChangeText={value => change('time', value)} maxLength={5} /></View>
        </View>
        <Action label={details ? 'Recolher detalhes' : 'Lugar, pessoas e outros detalhes'} icon={details ? 'chevron-up' : 'chevron-down'} colors={colors} onPress={() => setDetails(!details)} />
        {details && <>
          <View style={styles.row}>
            <View style={styles.fill}><Field label="Lugar" colors={colors} value={draft.localizacao} onChangeText={value => change('localizacao', value)} maxLength={160} /></View>
            <View style={styles.fill}><Field label="Humor" colors={colors} value={draft.humor} onChangeText={value => change('humor', value)} maxLength={80} /></View>
          </View>
          <Field label="Pessoas" placeholder="Separe os nomes com vírgulas" colors={colors} value={people} onChangeText={setPeople} maxLength={600} />
          <View style={styles.row}>
            <View style={styles.fill}><Field label="Categoria" colors={colors} value={draft.categoria} onChangeText={value => change('categoria', value)} maxLength={80} /></View>
            <View style={styles.fill}><Field label="Etiquetas" placeholder="Separe com vírgulas" colors={colors} value={tags} onChangeText={setTags} maxLength={500} /></View>
          </View>
        </>}
      </View>
      {!existing && <PublicationControls value={publication} change={setPublication} albums={albums} moment={moment} colors={colors} />}
      <View style={styles.actions}>
        <Action label={draft.favorito ? 'Remover dos favoritos' : 'Favoritar'} icon={draft.favorito ? 'star' : 'star-outline'}
          colors={colors} disabled={busy} onPress={() => change('favorito', !draft.favorito)} />
        {existing && <Action label="Compartilhar com amigos" icon="people-outline" colors={colors} disabled={busy || voice.recording || dirty} onPress={onShare} />}
        {existing && <Action label="Exportar memória salva" icon="share-outline" colors={colors} disabled={busy || voice.recording || dirty} onPress={onExport} />}
        {existing && <Action label="Mover para Amnésia" icon="trash-outline" colors={colors} tone="danger" disabled={busy || voice.recording}
          onPress={() => confirmAction('Mover para Amnésia?', 'A memória pode ser restaurada por até 30 dias.', 'Mover', onTrash)} />}
      </View>
      {camera && <IntegratedCamera colors={colors} onCancel={() => setCamera(false)} onCapture={file => { attach([file]); setCamera(false); }} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 22, paddingBottom: 32, paddingTop: 8, width: '100%', maxWidth: 760, alignSelf: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 16 },
  heading: { fontFamily: journalFont, fontSize: 25, flexShrink: 1 },
  mediaHeading: { marginBottom: 2 },
  row: { flexDirection: 'row', gap: 12 },
  fill: { flex: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  captureBand: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, padding: 13, gap: 6 },
  writing: { paddingTop: 16 },
  preview: { marginTop: 8, width: 147, gap: 3 },
  tile: { width: 140, height: 108 },
  suggestion: { borderWidth: 1, padding: 14, marginTop: 12, borderRadius: 12, gap: 8 },
});
