import Ionicons from '@expo/vector-icons/Ionicons';
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer,
  useAudioPlayerStatus, useAudioRecorder,
} from 'expo-audio';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { errorText } from '../hooks/use-diary';
import { type Attachment } from '../lib/diary';
import { mediaUri, openAttachment, stagePlayback } from '../lib/media';

export function MediaTile({ file, style, onPress }: { file: Attachment; style?: StyleProp<ViewStyle>; onPress: () => void }) {
  const uri = mediaUri(file.uri);
  return (
    <Pressable style={[styles.tile, style]} onPress={onPress} accessibilityRole="button"
      accessibilityLabel={file.name || { image: 'Abrir foto', video: 'Abrir vídeo', audio: 'Ouvir áudio', document: 'Ver anexo' }[file.type]}>
      {file.type === 'image' && uri ? <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={uri} /> :
        <Ionicons name={file.type === 'video' ? 'play-circle-outline' : file.type === 'audio' ? 'mic-outline' : 'document-outline'} size={29} color="#F1E8D7" />}
    </Pressable>
  );
}

function Video({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} nativeControls allowsFullscreen style={styles.video} />;
}

function Audio({ uri }: { uri: string }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={status.playing ? 'Pausar áudio' : 'Reproduzir áudio'} style={styles.open}
      onPress={async () => {
        if (status.playing) player.pause();
        else {
          if (status.didJustFinish || status.currentTime >= status.duration) await player.seekTo(0);
          player.play();
        }
      }}>
      <Ionicons name={status.playing ? 'pause-circle' : 'play-circle'} size={58} color="#F1E8D7" />
      <Text style={styles.lightText}>{status.playing ? 'Pausar gravação' : 'Ouvir gravação'}</Text>
    </Pressable>
  );
}

export function FullMedia({ file }: { file: Attachment }) {
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState('');
  const [stagedUri, setStagedUri] = useState('');
  const needsFile = Platform.OS !== 'web' && file.uri.startsWith('data:') && (file.type === 'video' || file.type === 'audio');
  useEffect(() => {
    if (!needsFile) return;
    try {
      const staged = stagePlayback(file);
      setStagedUri(staged.uri);
      return staged.dispose;
    } catch (error) { setFailed(errorText(error)); }
  }, [file, needsFile]);
  if (needsFile && !stagedUri && !failed) return <ActivityIndicator color="#F1E8D7" accessibilityLabel="Preparando a mídia" />;
  const uri = needsFile ? stagedUri : mediaUri(file.uri);
  if (!uri || failed) return <Text style={styles.lightText}>{failed || 'Este arquivo não está mais disponível.'}</Text>;
  if (file.type === 'video') return <Video uri={uri} />;
  if (file.type === 'audio') return <Audio uri={uri} />;
  if (file.type === 'image') return (
    <Pressable style={styles.video} onPress={() => setZoom(value => !value)} accessibilityRole="button"
      accessibilityLabel={zoom ? 'Reduzir foto' : 'Ampliar foto'}>
      <Image source={uri} contentFit="contain" onError={() => setFailed('Não foi possível abrir esta foto.')}
        style={[StyleSheet.absoluteFill, zoom && { transform: [{ scale: 1.8 }] }]} />
    </Pressable>
  );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Salvar ou abrir anexo" style={styles.open}
      onPress={() => { void openAttachment(file).catch(error => setFailed(errorText(error))); }}>
      <Ionicons name="download-outline" size={42} color="#F1E8D7" />
      <Text style={styles.lightText}>{file.name || 'Abrir anexo'}</Text>
    </Pressable>
  );
}

export function useVoiceRecorder() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const active = useRef(false);

  async function toggle(): Promise<Attachment | undefined> {
    if (!active.current) {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) throw new Error('Permita o acesso ao microfone para gravar um relato.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      try {
        await recorder.prepareToRecordAsync();
        recorder.record();
        active.current = true;
        setRecording(true);
      } catch (error) {
        await setAudioModeAsync({ allowsRecording: false });
        throw error;
      }
      return;
    }
    try {
      await recorder.stop();
      if (!recorder.uri) throw new Error('A gravação não gerou um arquivo.');
      const uri = recorder.uri;
      const mimeType = Platform.OS === 'web'
        ? (await fetch(uri)).headers.get('content-type')?.split(';')[0] || 'audio/webm'
        : 'audio/mp4';
      const extension = mimeType === 'audio/ogg' ? 'ogg' : mimeType === 'audio/mp4' ? 'm4a' : 'webm';
      return { uri, name: `Relato.${extension}`, type: 'audio', mimeType };
    } finally {
      active.current = false;
      setRecording(false);
      await setAudioModeAsync({ allowsRecording: false });
    }
  }

  return { recording, toggle };
}

const styles = StyleSheet.create({
  tile: { backgroundColor: '#30392E', borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', minHeight: 64 },
  video: { width: '100%', height: '78%', overflow: 'hidden' },
  open: { alignItems: 'center', gap: 12, padding: 24 },
  lightText: { color: '#F4F1FF', fontSize: 16, textAlign: 'center', padding: 8 },
});
