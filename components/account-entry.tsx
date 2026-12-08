import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, Pressable, ScrollView, StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { errorText } from '../hooks/use-diary';
import { authenticate, resetAccount, sessionNow, signOut, watchRevoked, type Session } from '../lib/accounts';
import { updateDiary } from '../lib/diary-store';
import { keepMedia } from '../lib/media';
import { DiaryHome } from './diary-home';
import { Action, ArchiveMark, Feedback, Field, journalFont, palette } from './diary-ui';
import { pickerAttachment } from './memory-editor';

const artwork = require('../assets/images/entre-nos.png');
type Mode = 'login' | 'register' | 'recovery' | 'reset';
const captions: Record<Mode, { title: string; detail: string; button: string }> = {
  login: { title: 'De volta ao seu círculo.', detail: 'Entre para ver as histórias que chegaram até você.', button: 'Entrar no RecordAI' },
  register: { title: 'Comece sua história.', detail: 'Crie seu perfil e escolha com quem quer lembrar.', button: 'Criar minha conta' },
  recovery: { title: 'Recupere o acesso.', detail: 'Informe o e-mail cadastrado para receber um código de recuperação.', button: 'Enviar código' },
  reset: { title: 'Escolha uma nova senha.', detail: 'Use o código enviado para o seu e-mail.', button: 'Salvar nova senha' },
};

export function AccountEntry() {
  const scheme = useColorScheme();
  const dark = scheme === 'dark';
  const colors = palette(dark, '#AD3125');
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [session, setSession] = useState<Session | null>();
  const [mode, setMode] = useState<Mode>('login');
  const [fields, setFields] = useState({ name: '', username: '', email: '', password: '', confirmation: '', code: '' });
  const [accepted, setAccepted] = useState(false);
  const [terms, setTerms] = useState(false);
  const [avatar, setAvatar] = useState<ImagePicker.ImagePickerAsset>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [checkFailed, setCheckFailed] = useState(false);
  const checking = useRef(false);
  const working = useRef(false);
  const loggedIn = !!session;

  const verify = useCallback(async () => {
    if (checking.current || working.current) return;
    checking.current = true;
    try {
      const current = await sessionNow();
      setSession(current);
      setCheckFailed(false);
    } catch (error) {
      setSession(null);
      setCheckFailed(true);
      setNotice(errorText(error));
    } finally {
      checking.current = false;
    }
  }, []);

  useEffect(() => {
    void verify();
    watchRevoked(() => {
      setSession(null);
      setNotice('A sessão mudou. Entre novamente para abrir o diário.');
    });
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void verify();
    });
    const timer = setInterval(() => { if (loggedIn) void verify(); }, 60_000);
    const check = () => { if (document.visibilityState === 'visible' && loggedIn) void verify(); };
    if (Platform.OS === 'web') window.addEventListener('focus', check);
    return () => {
      watchRevoked();
      listener.remove();
      clearInterval(timer);
      if (Platform.OS === 'web') window.removeEventListener('focus', check);
    };
  }, [loggedIn, verify]);

  function change(key: keyof typeof fields, value: string) {
    setFields(current => ({ ...current, [key]: value }));
  }

  function choose(next: Mode) {
    setMode(next);
    setNotice('');
    setTerms(false);
    setFields(current => ({ ...current, password: '', confirmation: '' }));
  }

  async function submit() {
    if (working.current || checking.current) return;
    working.current = true;
    setBusy(true);
    setNotice('');
    try {
      if (mode === 'recovery') {
        await resetAccount('recovery', { email: fields.email });
        choose('reset');
        setNotice('Se o e-mail tiver uma conta, o código será enviado.');
      } else if (mode === 'reset') {
        await resetAccount('reset', { code: fields.code.trim(), password: fields.password, confirmation: fields.confirmation });
        choose('login');
        setNotice('Senha atualizada. Entre com a nova senha.');
      } else {
        const result = await authenticate(mode, mode === 'login'
          ? { email: fields.email, password: fields.password }
          : { name: fields.name, username: fields.username, email: fields.email, password: fields.password, confirmation: fields.confirmation, accepted });
        if (mode === 'register') {
          try {
            const foto = avatar ? await keepMedia(avatar.uri, pickerAttachment(avatar), result.user.id) : null;
            await updateDiary(result.user.id, current => ({ ...current, profile: { ...current.profile, nome: result.user.name, foto } }));
          } catch {
            // A conta foi criada. A foto ainda pode ser salva pelo perfil.
          }
        }
        choose('login');
        setSession(result);
        setAvatar(undefined);
      }
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  if (session) return <DiaryHome key={session.user.id} account={session.user} onSignOut={async () => {
    working.current = true;
    try {
      await signOut();
      setSession(null);
      choose('login');
    } finally {
      working.current = false;
    }
  }} />;

  if (session === undefined) return <SafeAreaView style={[styles.loading, { backgroundColor: colors.bg }]}>
    <StatusBar style={dark ? 'light' : 'dark'} />
    <ArchiveMark color={colors.accent} size={30} />
    <ActivityIndicator color={colors.accent} accessibilityLabel="Verificando sessão do RecordAI" />
  </SafeAreaView>;

  const content = captions[mode];
  const password = mode === 'login' || mode === 'register' || mode === 'reset';
  const canSubmit = !busy && (mode === 'login' ? fields.email.trim() && fields.password
    : mode === 'register' ? fields.name.trim() && fields.username.trim() && fields.email.trim() && fields.password && fields.confirmation && accepted
      : mode === 'recovery' ? fields.email.trim() : fields.code.trim() && fields.password && fields.confirmation);
  const artworkPanel = (
    <View style={[styles.art, wide ? styles.artWide : styles.artSmall]}>
      <Image source={artwork} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="center" accessibilityElementsHidden />
      <View style={styles.artShade} />
      <View style={styles.artCopy}>
        <View style={styles.brand}>
          <ArchiveMark color="#FFF4E8" />
          <Text style={styles.brandLight}>RecordAI</Text>
        </View>
        {wide && <View>
          <Text style={styles.artTitle}>A gente lembra{'\n'}junto.</Text>
          <Text style={styles.artDetail}>Uma rede privada para as pessoas que fazem parte da sua história.</Text>
        </View>}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.bg }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View style={[styles.layout, wide && styles.layoutWide]}>
        {artworkPanel}
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.formArea, wide && styles.formWide]}>
          <View style={styles.form}>
            <View style={styles.switcher} accessibilityRole="tablist">
              {(['login', 'register'] as const).map(item => (
                <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: mode === item }} disabled={busy}
                  onPress={() => choose(item)} style={[styles.switchTab, { borderBottomColor: mode === item ? colors.accent : colors.border }]}>
                  <Text style={{ color: mode === item ? colors.ink : colors.muted, fontWeight: mode === item ? '700' : '400' }}>{item === 'login' ? 'Entrar' : 'Criar conta'}</Text>
                </Pressable>
              ))}
            </View>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>{content.title}</Text>
            <Text style={[styles.detail, { color: colors.muted }]}>{content.detail}</Text>
            <Feedback colors={colors} text={notice} onDismiss={() => setNotice('')} />
            {checkFailed && <Action label="Verificar conexão" icon="refresh-outline" colors={colors} onPress={() => { setNotice(''); void verify(); }} />}

            {mode === 'register' && <>
              <Field label="Nome completo" colors={colors} value={fields.name} onChangeText={value => change('name', value)} maxLength={90} autoComplete="name" />
              <Field label="Nome de usuário" colors={colors} value={fields.username} onChangeText={value => change('username', value)} maxLength={24}
                autoCapitalize="none" autoCorrect={false} placeholder="ex.: maria.silva" />
            </>}
            {mode !== 'reset' && <Field label="E-mail" colors={colors} value={fields.email} onChangeText={value => change('email', value)}
              autoCapitalize="none" autoComplete="email" keyboardType="email-address" maxLength={254} />}
            {mode === 'reset' && <Field label="Código de recuperação" colors={colors} value={fields.code} onChangeText={value => change('code', value)} autoCapitalize="none" />}
            {password && <Field label={mode === 'reset' ? 'Nova senha' : 'Senha'} colors={colors} value={fields.password}
              onChangeText={value => change('password', value)} secureTextEntry maxLength={128} autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={mode === 'login' ? undefined : 'Mínimo de 10 caracteres'} onSubmitEditing={mode === 'login' && canSubmit ? () => { void submit(); } : undefined} />}
            {(mode === 'register' || mode === 'reset') && <Field label="Confirmar senha" colors={colors} value={fields.confirmation}
              onChangeText={value => change('confirmation', value)} secureTextEntry autoComplete="new-password" maxLength={128} />}
            {mode === 'register' && <>
              <View style={styles.avatarRow}>
                {avatar && <Image accessibilityLabel="Foto de perfil selecionada" source={avatar.uri} contentFit="cover" style={styles.avatar} />}
                <Action label={avatar ? 'Trocar foto de perfil' : 'Adicionar foto de perfil (opcional)'} colors={colors} icon="person-circle-outline" disabled={busy}
                  onPress={() => { void ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }).then(result => {
                    if (!result.canceled) setAvatar(result.assets[0]);
                  }).catch(error => setNotice(errorText(error))); }} />
              </View>
              <Pressable style={styles.accept} accessibilityRole="checkbox" accessibilityState={{ checked: accepted }} onPress={() => setAccepted(!accepted)}>
                <Ionicons name={accepted ? 'checkbox' : 'square-outline'} size={22} color={colors.accent} />
                <Text style={[styles.detailSmall, { color: colors.ink }]}>Aceito os termos de uso e a política de privacidade.</Text>
              </Pressable>
              <Action label={terms ? 'Ocultar termos e privacidade' : 'Ler termos e privacidade'} colors={colors} onPress={() => setTerms(!terms)} />
              {terms && <View style={[styles.terms, { borderColor: colors.border }]}>
                <Text style={[styles.detailSmall, { color: colors.ink }]}>Envie somente conteúdo que você tenha autorização para guardar ou compartilhar. Você escolhe os destinatários e pode revogar o acesso no RecordAI. Destinatários podem manter cópias que já exportaram.</Text>
                <Text style={[styles.detailSmall, { color: colors.ink }]}>O diário fica nesta instalação. O serviço de contas guarda seu nome, usuário, e-mail e o conteúdo que você compartilhar. A análise de IA depende de outra autorização no aplicativo.</Text>
              </View>}
            </>}
            <View style={styles.submit}>
              <Action label={busy ? 'Aguarde…' : content.button} icon={mode === 'login' ? 'arrow-forward' : undefined} colors={colors} disabled={!canSubmit}
                tone="primary" onPress={() => { void submit(); }} />
              {mode === 'login' && <Action label="Esqueci minha senha" colors={colors} disabled={busy} onPress={() => choose('recovery')} />}
              {mode === 'recovery' && <Action label="Já tenho um código" colors={colors} disabled={busy} onPress={() => choose('reset')} />}
              {mode === 'reset' && <Action label="Voltar para entrar" colors={colors} disabled={busy} onPress={() => choose('login')} />}
            </View>
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 17 },
  layout: { flex: 1 },
  layoutWide: { flexDirection: 'row-reverse' },
  art: { overflow: 'hidden', backgroundColor: '#29201B' },
  artWide: { width: '57%', maxWidth: 1080 },
  artSmall: { height: 151 },
  artShade: { ...StyleSheet.absoluteFillObject, backgroundColor: '#1A0D0877' },
  artCopy: { flex: 1, justifyContent: 'space-between', padding: 28 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandLight: { fontFamily: journalFont, color: '#FFF4E8', fontSize: 29, fontWeight: '700', letterSpacing: -1.1 },
  artTitle: { fontFamily: journalFont, color: '#FFF4E8', fontSize: 77, lineHeight: 79, letterSpacing: -3.4 },
  artDetail: { maxWidth: 335, color: '#FFF4E8', fontSize: 16, lineHeight: 24, marginTop: 18, marginBottom: 20 },
  scroll: { flex: 1 },
  formArea: { paddingHorizontal: 24, paddingVertical: 26, flexGrow: 1, alignItems: 'center' },
  formWide: { justifyContent: 'center', paddingVertical: 42, paddingHorizontal: 48 },
  form: { width: '100%', maxWidth: 428 },
  switcher: { flexDirection: 'row', marginBottom: 24, alignSelf: 'flex-start' },
  switchTab: { paddingHorizontal: 14, minHeight: 42, justifyContent: 'center', borderBottomWidth: 2 },
  title: { fontFamily: journalFont, fontSize: 47, lineHeight: 50, letterSpacing: -1.5, marginBottom: 10 },
  detail: { fontSize: 15, lineHeight: 23, marginBottom: 24 },
  detailSmall: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  submit: { gap: 7, marginTop: 14 },
  avatarRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  avatar: { width: 38, height: 38, borderRadius: 20 },
  accept: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 3 },
  terms: { gap: 9, padding: 12, borderWidth: 1, marginTop: 6 },
});
