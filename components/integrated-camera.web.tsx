import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { errorText } from '../hooks/use-diary';
import type { Attachment } from '../lib/diary';
import { Action, Empty, Feedback, type Palette } from './diary-ui';
import { FullMedia } from './memory-media';

type TorchTrack = MediaTrackCapabilities & { torch?: boolean };

export function IntegratedCamera({ colors, onCancel, onCapture }: {
  colors: Palette; onCancel: () => void; onCapture: (file: Attachment) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [front, setFront] = useState(false);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [torch, setTorch] = useState(false);
  const [canFlash, setCanFlash] = useState(false);
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Attachment>();

  useEffect(() => {
    if (!enabled || preview) return;
    let alive = true;
    let current: MediaStream | undefined;
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) {
      setNotice('A câmera precisa de localhost ou HTTPS.');
      setEnabled(false);
      return;
    }
    setReady(false);
    setCanFlash(false);
    setTorch(false);
    void media.getUserMedia({ video: { facingMode: { ideal: front ? 'user' : 'environment' } }, audio: mode === 'video' }).then(device => {
      current = device;
      if (!alive || !video.current) {
        device.getTracks().forEach(track => track.stop());
        return;
      }
      stream.current = device;
      video.current.srcObject = device;
      const capability = device.getVideoTracks()[0]?.getCapabilities?.() as TorchTrack | undefined;
      setCanFlash(!!capability?.torch);
      if (video.current.readyState >= 2) setReady(true);
    }).catch(() => {
      if (!alive) return;
      setNotice(mode === 'video' ? 'Permita câmera e microfone nas permissões do navegador.' : 'Permita usar a câmera nas permissões do navegador.');
      setEnabled(false);
    });
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
      if (recorder.current?.state === 'recording') recorder.current.stop();
      current?.getTracks().forEach(track => track.stop());
      stream.current = null;
    };
  }, [enabled, front, mode, preview]);

  function takePhoto() {
    const frame = video.current;
    if (!frame?.videoWidth || !frame.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = frame.videoWidth;
    canvas.height = frame.videoHeight;
    try {
      const renderer = canvas.getContext('2d');
      if (!renderer) throw new Error('O navegador não conseguiu capturar a imagem.');
      renderer.drawImage(frame, 0, 0);
      setPreview({ uri: canvas.toDataURL('image/jpeg', 1), type: 'image', name: 'Fotografia.jpg', mimeType: 'image/jpeg' });
    } catch (error) { setNotice(errorText(error)); }
  }

  function toggleRecord() {
    if (recorder.current?.state === 'recording') { recorder.current.stop(); return; }
    if (!stream.current || typeof MediaRecorder === 'undefined') return;
    try {
      const candidate = ['video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm'].find(format => MediaRecorder.isTypeSupported(format));
      const instance = new MediaRecorder(stream.current, candidate ? { mimeType: candidate } : undefined);
      const chunks: Blob[] = [];
      instance.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      instance.onstop = () => {
        if (timer.current) clearTimeout(timer.current);
        recorder.current = null;
        setRecording(false);
        if (!chunks.length) { setNotice('A gravação não gerou um vídeo.'); return; }
        const mimeType = (instance.mimeType || chunks[0].type || 'video/webm').split(';')[0];
        const uri = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
        setPreview({ uri, type: 'video', name: mimeType === 'video/mp4' ? 'Vídeo.mp4' : 'Vídeo.webm', mimeType });
      };
      recorder.current = instance;
      instance.start(250);
      setRecording(true);
      timer.current = setTimeout(() => { if (instance.state === 'recording') instance.stop(); }, 60_000);
    } catch (error) { setNotice(errorText(error)); }
  }

  function discard() {
    if (preview?.uri.startsWith('blob:')) URL.revokeObjectURL(preview.uri);
  }

  return <Modal visible animationType="slide" onRequestClose={() => { if (!recording) { discard(); onCancel(); } }}>
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <View style={styles.bar}>
        <Action compact icon="close" label="Fechar câmera" colors={colors} disabled={recording} onPress={() => { discard(); onCancel(); }} />
        <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{preview ? 'Revisar captura' : 'Câmera'}</Text>
      </View>
      <Feedback colors={colors} text={notice} onDismiss={() => setNotice('')} />
      {preview ? <>
        <View style={styles.frame}><FullMedia file={preview} /></View>
        <View style={styles.bar}>
          <Action label="Repetir captura" icon="refresh-outline" colors={colors} onPress={() => { discard(); setPreview(undefined); }} />
          <Action label="Adicionar à memória" icon="checkmark" colors={colors} tone="primary" onPress={() => onCapture(preview)} />
        </View>
      </> : enabled ? <>
        <View style={styles.frame}>
          <video ref={video} autoPlay playsInline muted onLoadedData={() => setReady(true)} onCanPlay={() => setReady(true)}
            style={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain', transform: front ? 'scaleX(-1)' : undefined }} aria-label="Prévia da câmera" />
        </View>
        <View style={styles.bar}>
          <Action label="Alternar câmera" icon="camera-reverse-outline" colors={colors} disabled={recording} onPress={() => setFront(!front)} />
          {canFlash && <Action label={torch ? 'Desligar flash' : 'Ligar flash'} icon="flash-outline" colors={colors} onPress={() => {
            void stream.current?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] })
              .then(() => setTorch(!torch)).catch(error => setNotice(errorText(error)));
          }} />}
          {typeof MediaRecorder !== 'undefined' && <Action label={mode === 'photo' ? 'Modo vídeo' : 'Modo foto'} icon={mode === 'photo' ? 'videocam-outline' : 'camera-outline'}
            colors={colors} disabled={recording} onPress={() => setMode(mode === 'photo' ? 'video' : 'photo')} />}
          <Action label={recording ? 'Parar gravação' : mode === 'photo' ? 'Tirar foto' : 'Gravar vídeo'} tone="primary" icon="radio-button-on-outline"
            colors={colors} disabled={!ready} onPress={mode === 'photo' ? takePhoto : toggleRecord} />
        </View>
      </> : <Empty title="Permita o acesso à câmera" detail="Você pode revisar a captura antes de guardar a lembrança." icon="camera-outline" colors={colors}>
        <Action label="Dar acesso à câmera" colors={colors} tone="primary" onPress={() => { setNotice(''); setEnabled(true); }} />
      </Empty>}
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 14 },
  bar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7, paddingVertical: 8 },
  title: { fontSize: 20, fontWeight: '600' },
  frame: { position: 'relative', flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 150, overflow: 'hidden', backgroundColor: '#161B15' },
});
