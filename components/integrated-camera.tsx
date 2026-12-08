import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { useRef, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { errorText } from '../hooks/use-diary';
import type { Attachment } from '../lib/diary';
import { Action, Empty, Feedback, type Palette } from './diary-ui';
import { FullMedia } from './memory-media';

export function IntegratedCamera({ colors, onCancel, onCapture }: {
  colors: Palette; onCancel: () => void; onCapture: (file: Attachment) => void;
}) {
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [, requestMicrophone] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [mode, setMode] = useState<'picture' | 'video'>('picture');
  const [flash, setFlash] = useState(false);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Attachment>();

  async function capture() {
    if (recording) { camera.current?.stopRecording(); return; }
    if (!camera.current || busy || !ready) return;
    setBusy(true);
    setNotice('');
    try {
      if (mode === 'picture') {
        const photo = await camera.current.takePictureAsync({ quality: 1 });
        if (!photo?.uri) throw new Error('A câmera não retornou uma fotografia.');
        setPreview({ uri: photo.uri, type: 'image', name: 'Fotografia.jpg', mimeType: 'image/jpeg' });
      } else {
        if (!(await requestMicrophone()).granted) throw new Error('Permita o microfone para gravar vídeo com som.');
        if (!camera.current) return;
        setRecording(true);
        const video = await camera.current.recordAsync({ maxDuration: 60 });
        if (!video?.uri) throw new Error('O vídeo não foi gravado.');
        const mov = video.uri.toLowerCase().endsWith('.mov');
        setPreview({ uri: video.uri, type: 'video', name: mov ? 'Vídeo.mov' : 'Vídeo.mp4', mimeType: mov ? 'video/quicktime' : 'video/mp4' });
      }
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setRecording(false);
      setBusy(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onCancel(); }}>
      <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
        <View style={styles.toolbar}>
          <Action label="Fechar câmera" icon="close" colors={colors} disabled={busy} compact onPress={onCancel} />
          <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{preview ? 'Revisar captura' : recording ? 'Gravando vídeo' : 'Câmera'}</Text>
        </View>
        <Feedback colors={colors} text={notice} onDismiss={() => setNotice('')} />
        {preview ? <>
          <View style={styles.review}><FullMedia file={preview} /></View>
          <View style={styles.controls}>
            <Action label="Repetir captura" colors={colors} icon="refresh-outline" onPress={() => { setReady(false); setPreview(undefined); }} />
            <Action label="Adicionar à memória" colors={colors} tone="primary" icon="checkmark" onPress={() => onCapture(preview)} />
          </View>
        </> : permission?.granted ? <>
          <CameraView style={styles.camera} ref={camera} facing={facing} mode={mode} flash={flash ? 'on' : 'off'}
            enableTorch={mode === 'video' && flash} onCameraReady={() => setReady(true)} onMountError={error => setNotice(error.message)} />
          <View style={styles.controls}>
            <Action label="Alternar câmera" icon="camera-reverse-outline" colors={colors} disabled={busy}
              onPress={() => { setFacing(current => current === 'back' ? 'front' : 'back'); setFlash(false); }} />
            {facing === 'back' && <Action label={flash ? 'Desligar flash' : 'Ligar flash'} icon={flash ? 'flash' : 'flash-off'}
              colors={colors} disabled={busy} onPress={() => setFlash(!flash)} />}
            <Action label={mode === 'picture' ? 'Modo vídeo' : 'Modo foto'} icon={mode === 'picture' ? 'videocam-outline' : 'camera-outline'} colors={colors}
              disabled={busy} onPress={() => { setMode(mode === 'picture' ? 'video' : 'picture'); setFlash(false); }} />
            <Action label={recording ? 'Parar gravação' : mode === 'picture' ? 'Tirar foto' : 'Gravar vídeo'} icon={recording ? 'stop-circle-outline' : 'radio-button-on-outline'}
              tone="primary" colors={colors} disabled={!ready || (busy && !recording)} onPress={() => { void capture(); }} />
          </View>
        </> : <Empty icon="camera-outline" title="Permita o acesso à câmera" detail="A câmera é usada quando você decide capturar uma lembrança." colors={colors}>
          <Action label="Dar acesso à câmera" colors={colors} tone="primary" disabled={!permission} onPress={() => {
            void requestPermission().then(result => { if (!result.granted) setNotice('Autorize a câmera nas permissões do aplicativo ou navegador.'); })
              .catch(error => setNotice(errorText(error)));
          }} />
        </Empty>}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 14 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingBottom: 8 },
  title: { fontSize: 19, fontWeight: '600' },
  camera: { flex: 1, width: '100%', borderRadius: 8, overflow: 'hidden', backgroundColor: '#171915' },
  review: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#100E15' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, gap: 7 },
});
