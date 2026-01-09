import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useVideoPlayer, VideoView } from 'expo-video';
import React, { useEffect, useMemo, useState } from 'react';
import {
    Alert, Dimensions,
    FlatList,
    Image,
    KeyboardAvoidingView,
    Modal,
    Platform,
    SafeAreaView,
    ScrollView,
    SectionList,
    Share,
    StatusBar,
    StyleSheet,
    Switch,
    Text,
    TextInput, TouchableOpacity,
    TouchableWithoutFeedback,
    View
} from 'react-native';

const { width, height } = Dimensions.get('window');

// --- COMPONENTE DE VÍDEO ---
const VideoItem = ({ uri, isZoom = false }: { uri: string, isZoom?: boolean }) => {
  const player = useVideoPlayer(uri, (p) => { 
    p.loop = true; 
    p.play();
    p.muted = !isZoom;
  });
  return (
    <VideoView 
      player={player} 
      style={isZoom ? styles.zoomMedia : styles.mediaPreview} 
      nativeControls={isZoom}
    />
  );
};

// --- COMPONENTE DE IMAGEM COM ZOOM (Duplo Clique e Arrastar) ---
const ZoomableImage = ({ uri }) => {
  const [lastTap, setLastTap] = useState<number | null>(null);
  const [scale, setScale] = useState(1);

  const handleDoubleTap = () => {
    const now = Date.now();
    if (lastTap && (now - lastTap) < 300) {
      // Alterna zoom no duplo clique
      setScale(scale === 1 ? 2 : 1);
    } else {
      setLastTap(now);
    }
  };

  return (
    <ScrollView
      minimumZoomScale={1}
      maximumZoomScale={3}
      centerContent={true}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ width: width, height: height }}
    >
      <TouchableWithoutFeedback onPress={handleDoubleTap}>
        <Image 
          source={{ uri }} 
          style={[styles.zoomImg, { transform: [{ scale: scale }] }]} 
          resizeMode="contain" 
        />
      </TouchableWithoutFeedback>
    </ScrollView>
  );
};

export default function RecordAI() {
  // Estados de Navegação e Tema
  const [isDark, setIsDark] = useState(false);
  const [corPrimaria, setCorPrimaria] = useState('#575fcf');
  const [modoVista, setModoVista] = useState<'timeline' | 'calendario'>('timeline');
  const [telaAtual, setTelaAtual] = useState<'home' | 'perfil' | 'midia' | 'config' | 'amnesia' | 'favoritos'>('home');
  // NOVO: Controla de onde o usuário veio para o botão voltar funcionar direito
  const [origemNavegacao, setOrigemNavegacao] = useState<'home' | 'perfil'>('home'); 
  const [menuAberto, setMenuAberto] = useState(false);

  // Estados de Dados do Usuário
  const [nomeUsuario, setNomeUsuario] = useState('Usuário');
  const [bio, setBio] = useState('Colecionando momentos...');
  const [fotoPerfil, setFotoPerfil] = useState<string | null>(null);
  
  // Estados de Memórias
  const [memorias, setMemorias] = useState<any>({});
  const [secoes, setSecoes] = useState<any[]>([]);
  const [mesAtual, setMesAtual] = useState(new Date());
  
  // Filtro de Busca
  const [filtroBusca, setFiltroBusca] = useState('');

  // Modais e Foco de Mídia
  const [modalVisivel, setModalVisivel] = useState(false);
  const [midiaFocada, setMidiaFocada] = useState<{index: number, arquivos: any[]} | null>(null);
  const [modalEdicaoPerfil, setModalEdicaoPerfil] = useState(false);
  const [modalSeletorData, setModalSeletorData] = useState(false);

  // Configurações
  const [notificacoes, setNotificacoes] = useState(true);
  const [bloqueioSeguranca, setBloqueioSeguranca] = useState(false);

  // Estados Temporários (Forms)
  const [dataSelecionada, setDataSelecionada] = useState('');
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [arquivos, setArquivos] = useState<any[]>([]);
  const [localizacao, setLocalizacao] = useState('');
  const [favorito, setFavorito] = useState(false);

  // Estados Edição Perfil
  const [tempNome, setTempNome] = useState('');
  const [tempBio, setTempBio] = useState('');
  const [tempFoto, setTempFoto] = useState<string | null>(null);

  const cores = useMemo(() => ({
    bg: isDark ? '#121212' : '#FFFFFF',
    card: isDark ? '#1E1E1E' : '#F9F9F9',
    texto: isDark ? '#E0E0E0' : '#333333',
    sub: isDark ? '#888' : '#AAA',
    primaria: corPrimaria,
    borda: isDark ? '#333' : '#EEE',
    inputBg: isDark ? '#252525' : '#F5F5F5',
    danger: '#ff4757',
    success: '#05c46b',
    star: '#f1c40f'
  }), [isDark, corPrimaria]);

  useEffect(() => {
    gerarDadosTimeline();
    carregarDados();
  }, []);

  const carregarDados = async () => {
    const mem = await AsyncStorage.getItem('@memorias');
    if (mem) setMemorias(JSON.parse(mem));
    const perf = await AsyncStorage.getItem('@perfil');
    if (perf) {
      const p = JSON.parse(perf);
      setNomeUsuario(p.nome); setBio(p.bio); setFotoPerfil(p.foto);
    }
    const configCor = await AsyncStorage.getItem('@cor_primaria');
    if (configCor) setCorPrimaria(configCor);
  };

  const mudarCorApp = async (cor: string) => {
    setCorPrimaria(cor);
    await AsyncStorage.setItem('@cor_primaria', cor);
  };

  const exportarDados = async () => {
    try {
      const dados = JSON.stringify(memorias, null, 2);
      await Share.share({
        message: dados,
        title: "Backup_RecordAI.json",
      });
    } catch (error) {
      Alert.alert("Erro", "Falha ao exportar dados.");
    }
  };

  const apagarTudo = () => {
    Alert.alert("ATENÇÃO!", "Isso apagará TODAS as suas memórias permanentemente.", [
      { text: "Cancelar", style: "cancel" },
      { text: "APAGAR TUDO", style: "destructive", onPress: async () => {
        await AsyncStorage.clear();
        setMemorias({});
        setNomeUsuario('Usuário');
        setFotoPerfil(null);
        setTelaAtual('home');
      }}
    ]);
  };

  const salvarPerfil = async () => {
    setNomeUsuario(tempNome); setBio(tempBio); setFotoPerfil(tempFoto);
    await AsyncStorage.setItem('@perfil', JSON.stringify({ nome: tempNome, bio: tempBio, foto: tempFoto }));
    setModalEdicaoPerfil(false);
  };

  const mudarFotoPerfil = async () => {
    let res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.5 });
    if (!res.canceled) setTempFoto(res.assets[0].uri);
  };

  const gerarDadosTimeline = () => {
    const lista = [];
    const hoje = new Date();
    for (let m = 0; m < 12; m++) {
      const dMes = new Date(hoje.getFullYear(), hoje.getMonth() - m, 1);
      const nome = dMes.toLocaleString('pt-br', { month: 'long', year: 'numeric' });
      const diasNoMes = new Date(dMes.getFullYear(), dMes.getMonth() + 1, 0).getDate();
      const dias = [];
      for (let d = diasNoMes; d >= 1; d--) {
        dias.push(`${dMes.getFullYear()}-${String(dMes.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
      }
      lista.push({ title: nome.charAt(0).toUpperCase() + nome.slice(1), data: dias });
    }
    setSecoes(lista);
  };

  const secoesFiltradas = useMemo(() => {
    if (!filtroBusca) return secoes;
    return secoes.map(secao => ({
      ...secao,
      data: secao.data.filter(dataStr => {
        const m = memorias[dataStr];
        if (!m || m.deletada) return false;
        const textoBusca = (m.titulo || '') + ' ' + (m.localizacao || '');
        return textoBusca.toLowerCase().includes(filtroBusca.toLowerCase());
      })
    })).filter(secao => secao.data.length > 0);
  }, [filtroBusca, secoes, memorias]);

  const abrirRegistro = (data: string) => {
    const m = memorias[data] || {};
    if (m.deletada) {
      Alert.alert("Memória Esquecida", "Restaurar da Amnésia?", [
        { text: "Não" },
        { text: "Restaurar", onPress: () => restaurarDaAmnesia(data) }
      ]);
      return;
    }
    setDataSelecionada(data);
    setTitulo(m.titulo || ''); 
    setDescricao(m.descricao || '');
    setArquivos(m.arquivos || []); 
    setLocalizacao(m.localizacao || '');
    setFavorito(m.favorito || false);
    setModalVisivel(true);
  };

  const salvarMemoria = async () => {
    const nova = { ...memorias, [dataSelecionada]: { titulo, descricao, arquivos, localizacao, favorito, deletada: false } };
    await AsyncStorage.setItem('@memorias', JSON.stringify(nova));
    setMemorias(nova);
    setModalVisivel(false);
  };

  const excluirMemoria = () => {
    Alert.alert("Mover para Amnésia", "Ir para lixeira?", [
      { text: "Cancelar", style: "cancel" },
      { text: "Mover", style: "destructive", onPress: async () => {
        const nova = { ...memorias };
        if (nova[dataSelecionada]) {
          nova[dataSelecionada].deletada = true;
          await AsyncStorage.setItem('@memorias', JSON.stringify(nova));
          setMemorias(nova);
          setModalVisivel(false);
        }
      }}
    ]);
  };

  const restaurarDaAmnesia = async (data: string) => {
    const nova = { ...memorias };
    nova[data].deletada = false;
    await AsyncStorage.setItem('@memorias', JSON.stringify(nova));
    setMemorias(nova);
  };

  const excluirPermanente = (data: string) => {
    Alert.alert("Apagar Definitivamente", "Não pode ser desfeito.", [
      { text: "Cancelar" },
      { text: "Apagar", style: "destructive", onPress: async () => {
        const nova = { ...memorias };
        delete nova[data];
        await AsyncStorage.setItem('@memorias', JSON.stringify(nova));
        setMemorias(nova);
      }}
    ]);
  };

  const escolherArquivos = async () => {
    let res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.All,
      allowsMultipleSelection: true,
      selectionLimit: 20 - arquivos.length,
    });
    if (!res.canceled) setArquivos([...arquivos, ...res.assets].slice(0, 20));
  };

  // Funcao atualizada para garantir Foto e Video
  const tirarFoto = async () => {
    const permissao = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissao.granted) return Alert.alert("Erro", "Precisamos de acesso à câmera.");
    
    let res = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.All, // Permite video e foto
        quality: 0.8,
        allowsEditing: false, 
    });
    
    if (!res.canceled) setArquivos([...arquivos, res.assets[0]].slice(0, 20));
  };

  const confirmarRemocaoMidia = (index: number) => {
    Alert.alert("Remover", "Tirar do registro?", [
      { text: "Cancelar" },
      { text: "Sim", style: "destructive", onPress: () => {
        const n = [...arquivos];
        n.splice(index, 1);
        setArquivos(n);
      }}
    ]);
  };

  // --- NAVEGAÇÃO INTELIGENTE (VOLTAR) ---
  const lidarComVoltar = () => {
    if (telaAtual === 'home') {
        setMenuAberto(true);
    } else if (telaAtual === 'midia' && origemNavegacao === 'perfil') {
        setTelaAtual('perfil'); // Volta para o perfil se veio de lá
    } else {
        setTelaAtual('home');
    }
  };

  // --- RENDERS DAS TELAS ---

  const renderTelaAmnesia = () => {
    const deletados = Object.keys(memorias).filter(key => memorias[key].deletada);
    return (
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <View style={{ padding: 20 }}>
          <Text style={{ color: cores.sub, marginBottom: 20 }}>Memórias que você escolheu esquecer...</Text>
          {deletados.length === 0 ? (
            <View style={{ alignItems: 'center', marginTop: 50 }}>
              <Ionicons name="leaf-outline" size={60} color={cores.sub} />
              <Text style={{ color: cores.sub, marginTop: 10 }}>A Amnésia está vazia.</Text>
            </View>
          ) : (
            deletados.map(data => (
              <View key={`amn-${data}`} style={[styles.configCard, { backgroundColor: cores.card, flexDirection: 'row', alignItems: 'center', padding: 15, marginBottom: 10 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: cores.texto, fontWeight: 'bold' }}>{data}</Text>
                  <Text style={{ color: cores.sub }} numberOfLines={1}>{memorias[data].titulo}</Text>
                </View>
                <TouchableOpacity onPress={() => restaurarDaAmnesia(data)} style={{ marginRight: 15 }}>
                  <Ionicons name="refresh-outline" size={24} color={cores.success} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => excluirPermanente(data)}>
                  <Ionicons name="trash-outline" size={24} color={cores.danger} />
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    );
  };

  const renderTelaConfig = () => (
    <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
      <View style={{ padding: 20 }}>
        <Text style={[styles.secaoTitulo, { color: cores.sub, paddingLeft: 0 }]}>APARÊNCIA</Text>
        <View style={[styles.configCard, { backgroundColor: cores.card }]}>
          <View style={styles.configItem}>
            <Text style={{ color: cores.texto, fontSize: 16 }}>Modo Escuro</Text>
            <Switch value={isDark} onValueChange={setIsDark} trackColor={{ false: '#767577', true: cores.primaria }} />
          </View>
          <View style={[styles.linha, { backgroundColor: cores.borda, height: 1, width: '100%', marginVertical: 10 }]} />
          <View style={styles.colorGrid}>
            {['#575fcf', '#ef5777', '#05c46b', '#ffa801', '#8854d0'].map(cor => (
              <TouchableOpacity key={cor} style={[styles.colorCircle, { backgroundColor: cor, borderWidth: corPrimaria === cor ? 3 : 0, borderColor: cores.texto }]} onPress={() => mudarCorApp(cor)} />
            ))}
          </View>
        </View>

        <Text style={[styles.secaoTitulo, { color: cores.sub, paddingLeft: 0, marginTop: 20 }]}>SEGURANÇA E NOTIFICAÇÕES</Text>
        <View style={[styles.configCard, { backgroundColor: cores.card }]}>
          <View style={styles.configItem}>
            <Text style={{ color: cores.texto, fontSize: 16 }}>Bloqueio do App (PIN)</Text>
            <Switch value={bloqueioSeguranca} onValueChange={setBloqueioSeguranca} trackColor={{ false: '#767577', true: cores.primaria }} />
          </View>
          <View style={[styles.linha, { backgroundColor: cores.borda, height: 1, width: '100%', marginVertical: 10 }]} />
          <View style={styles.configItem}>
            <Text style={{ color: cores.texto, fontSize: 16 }}>Lembrete Diário</Text>
            <Switch value={notificacoes} onValueChange={setNotificacoes} trackColor={{ false: '#767577', true: cores.primaria }} />
          </View>
        </View>

        <Text style={[styles.secaoTitulo, { color: cores.sub, paddingLeft: 0, marginTop: 20 }]}>DADOS</Text>
        <View style={[styles.configCard, { backgroundColor: cores.card }]}>
          <TouchableOpacity style={styles.configItem} onPress={exportarDados}>
            <Text style={{ color: cores.texto, fontSize: 16 }}>Exportar Backup (.json)</Text>
            <Ionicons name="share-outline" size={20} color={cores.primaria} />
          </TouchableOpacity>
          <View style={[styles.linha, { backgroundColor: cores.borda, height: 1, width: '100%', marginVertical: 10 }]} />
          <TouchableOpacity style={styles.configItem} onPress={apagarTudo}>
            <Text style={{ color: cores.danger, fontSize: 16, fontWeight: 'bold' }}>Apagar Tudo</Text>
            <Ionicons name="trash-outline" size={20} color={cores.danger} />
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );

  const renderTelaFavoritos = () => {
    const favoritos = Object.keys(memorias)
      .filter(key => memorias[key].favorito && !memorias[key].deletada)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

    return (
        <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <View style={{ padding: 20 }}>
                <Text style={{ color: cores.sub, marginBottom: 20 }}>Momentos especiais...</Text>
                {favoritos.length === 0 ? (
                    <View style={{ alignItems: 'center', marginTop: 50 }}>
                        <Ionicons name="star-outline" size={60} color={cores.sub} />
                        <Text style={{ color: cores.sub, marginTop: 10 }}>Nenhum favorito ainda.</Text>
                    </View>
                ) : (
                    favoritos.map(data => (
                        <TouchableOpacity key={`fav-${data}`} style={[styles.configCard, { backgroundColor: cores.card, padding: 15, marginBottom: 15 }]} onPress={() => abrirRegistro(data)}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <Text style={{ color: cores.texto, fontWeight: 'bold', fontSize: 16 }}>{data}</Text>
                                <Ionicons name="star" size={20} color={cores.star} />
                            </View>
                            <Text style={{ color: cores.primaria, marginVertical: 5, fontSize: 18, fontWeight: 'bold' }}>{memorias[data].titulo || 'Sem título'}</Text>
                            {memorias[data].arquivos && memorias[data].arquivos.length > 0 && (
                                <Image source={{ uri: memorias[data].arquivos[0].uri }} style={{ width: '100%', height: 150, borderRadius: 10, marginTop: 10 }} />
                            )}
                        </TouchableOpacity>
                    ))
                )}
            </View>
        </ScrollView>
    );
  };

  const renderTelaMidia = () => {
    const diasComMidia = Object.keys(memorias)
      .filter(data => !memorias[data].deletada && memorias[data].arquivos?.length > 0)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

    return (
      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <View style={{ padding: 20 }}>
          {diasComMidia.length === 0 ? (
            <View style={{ alignItems: 'center', marginTop: 50 }}>
              <Ionicons name="images-outline" size={60} color={cores.sub} />
              <Text style={{ color: cores.sub, marginTop: 10 }}>Galeria vazia.</Text>
            </View>
          ) : (
            diasComMidia.map(data => (
              <View key={`galeria-${data}`} style={{ marginBottom: 25 }}>
                <TouchableOpacity onPress={() => abrirRegistro(data)} style={styles.galeriaHeader}>
                   <View style={{flexDirection: 'row', alignItems: 'center'}}>
                      <Text style={{ color: cores.texto, fontWeight: 'bold', fontSize: 16 }}>{data}</Text>
                      {memorias[data].favorito && <Ionicons name="star" size={14} color={cores.star} style={{marginLeft: 5}} />}
                   </View>
                   <Text style={{ color: cores.primaria }}>{memorias[data].titulo} ›</Text>
                </TouchableOpacity>
                <View style={styles.midiaGridGaleria}>
                  {memorias[data].arquivos.map((arq: any, idx: number) => (
                    <TouchableOpacity key={`img-${data}-${idx}`} onPress={() => setMidiaFocada({index: idx, arquivos: memorias[data].arquivos})} style={styles.itemGaleria}>
                      {arq.type === 'video' ? <View pointerEvents="none"><VideoItem uri={arq.uri} /></View> : <Image source={{ uri: arq.uri }} style={styles.mediaPreview} />}
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: cores.bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} translucent backgroundColor="transparent" />
      
      <View style={[styles.mainHeader, { marginTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0 }]}>
        <TouchableOpacity onPress={lidarComVoltar}>
          <Ionicons name={telaAtual === 'home' ? "menu-outline" : "arrow-back"} size={32} color={cores.primaria} />
        </TouchableOpacity>
        <Text style={[styles.tituloApp, { color: cores.primaria }]}>
          {telaAtual === 'perfil' ? 'Perfil' : telaAtual === 'midia' ? 'Galeria' : telaAtual === 'config' ? 'Ajustes' : telaAtual === 'amnesia' ? 'Amnésia' : telaAtual === 'favoritos' ? 'Favoritos' : 'RecordAI'}
        </Text>
        <TouchableOpacity onPress={() => {setTelaAtual('home'); setModoVista(modoVista === 'timeline' ? 'calendario' : 'timeline')}}>
          <Ionicons name={modoVista === 'timeline' ? "calendar-outline" : "list-outline"} size={28} color={cores.primaria} />
        </TouchableOpacity>
      </View>

      {/* BARRA DE BUSCA (Só na Home) */}
      {telaAtual === 'home' && modoVista === 'timeline' && (
        <View style={[styles.searchContainer, {backgroundColor: cores.card}]}>
            <Ionicons name="search" size={20} color={cores.sub} />
            <TextInput 
                style={[styles.searchInput, {color: cores.texto}]} 
                placeholder="Buscar título ou local..." 
                placeholderTextColor={cores.sub}
                value={filtroBusca}
                onChangeText={setFiltroBusca}
            />
        </View>
      )}

      <View style={{flex: 1}}>
        {telaAtual === 'perfil' ? (
          <ScrollView contentContainerStyle={styles.scrollPerfil} showsVerticalScrollIndicator={false}>
            <View style={styles.perfilHeader}>
              <TouchableOpacity activeOpacity={0.8} onPress={() => fotoPerfil ? setMidiaFocada({index: 0, arquivos: [{uri: fotoPerfil, type: 'image'}]}) : null} style={[styles.avatarGrande, {borderColor: cores.primaria}]}>
                {fotoPerfil ? <Image source={{uri: fotoPerfil}} style={styles.avatarImg} /> : <Ionicons name="person" size={60} color={cores.sub} />}
              </TouchableOpacity>
              <Text style={[styles.txtNome, {color: cores.texto}]}>{nomeUsuario}</Text>
              <Text style={[styles.txtBio, {color: cores.sub}]}>{bio}</Text>
              <TouchableOpacity style={[styles.btnEditarPerfil, {backgroundColor: cores.primaria}]} onPress={() => {setTempNome(nomeUsuario); setTempBio(bio); setTempFoto(fotoPerfil); setModalEdicaoPerfil(true);}}>
                <Ionicons name="create-outline" size={20} color="#FFF" /><Text style={styles.btnEditarTexto}>Editar Perfil</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={[styles.statsCard, {backgroundColor: cores.card}]} onPress={() => { setOrigemNavegacao('perfil'); setTelaAtual('midia'); }}>
              <Text style={{color: cores.texto, fontWeight: 'bold', fontSize: 22}}>{Object.keys(memorias).filter(k => !memorias[k].deletada).length}</Text>
              <Text style={{color: cores.sub}}>Recordações Guardadas ›</Text>
            </TouchableOpacity>
          </ScrollView>
        ) : telaAtual === 'midia' ? (
          renderTelaMidia()
        ) : telaAtual === 'config' ? (
          renderTelaConfig()
        ) : telaAtual === 'amnesia' ? (
          renderTelaAmnesia()
        ) : telaAtual === 'favoritos' ? (
            renderTelaFavoritos()
        ) : (
          modoVista === 'timeline' ? (
            <SectionList
              sections={secoesFiltradas}
              keyExtractor={(item) => `timeline-${item}`}
              renderItem={({ item }) => {
                const mem = memorias[item];
                const visivel = mem && !mem.deletada;
                return (
                  <TouchableOpacity style={styles.cardDia} onPress={() => abrirRegistro(item)}>
                    <View style={styles.timelineGuia}>
                      <View style={[styles.ponto, {backgroundColor: visivel ? cores.primaria : cores.borda}]} />
                      <View style={[styles.linha, {backgroundColor: cores.borda}]} />
                    </View>
                    <View style={styles.cardConteudo}>
                      <Text style={[styles.dataNum, { color: cores.sub }]}>{item.split('-')[2]}</Text>
                      <View style={[styles.infoBox, { backgroundColor: cores.card, borderColor: visivel ? cores.primaria : cores.borda, borderWidth: visivel ? 1.5 : 0 }]}>
                        <View style={{flexDirection: 'row', justifyContent: 'space-between'}}>
                             <Text style={[styles.infoTitulo, { color: cores.texto }]}>{visivel ? mem.titulo : "Recordar"}</Text>
                             {visivel && mem.favorito && <Ionicons name="star" size={16} color={cores.star} />}
                        </View>
                        {visivel && mem.arquivos?.length > 0 && <Image source={{ uri: mem.arquivos[0].uri }} style={styles.miniImg} />}
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              }}
              renderSectionHeader={({ section: { title } }) => <Text style={[styles.secaoTitulo, { backgroundColor: cores.bg, color: cores.texto }]}>{title}</Text>}
            />
          ) : (
            <CalendarioInterativo cores={cores} memorias={memorias} mesAtual={mesAtual} setMesAtual={setMesAtual} abrirRegistro={abrirRegistro} abrirSeletor={() => setModalSeletorData(true)} />
          )
        )}
      </View>

      <Modal visible={menuAberto} animationType="fade" transparent>
        <TouchableOpacity style={styles.menuOverlay} activeOpacity={1} onPress={() => setMenuAberto(false)}>
          <View style={[styles.menuContainer, { backgroundColor: cores.bg }]}>
            <Text style={[styles.menuLabel, { color: cores.primaria }]}>RecordAI</Text>
            <TouchableOpacity style={styles.menuItem} onPress={() => {setTelaAtual('perfil'); setMenuAberto(false);}}><Ionicons name="person-outline" size={22} color={cores.texto}/><Text style={[styles.menuItemTxt, {color: cores.texto}]}>Perfil</Text></TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => {setOrigemNavegacao('home'); setTelaAtual('midia'); setMenuAberto(false);}}><Ionicons name="images-outline" size={22} color={cores.texto}/><Text style={[styles.menuItemTxt, {color: cores.texto}]}>Galeria</Text></TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => {setTelaAtual('favoritos'); setMenuAberto(false);}}><Ionicons name="star-outline" size={22} color={cores.texto}/><Text style={[styles.menuItemTxt, {color: cores.texto}]}>Favoritos</Text></TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => {setTelaAtual('config'); setMenuAberto(false);}}><Ionicons name="settings-outline" size={22} color={cores.texto}/><Text style={[styles.menuItemTxt, {color: cores.texto}]}>Configurações</Text></TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => {setTelaAtual('amnesia'); setMenuAberto(false);}}><Ionicons name="flash-off-outline" size={22} color={cores.sub}/><Text style={[styles.menuItemTxt, {color: cores.sub}]}>Amnésia</Text></TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* MODAL EDITAR / CRIAR MEMORIA */}
      <Modal visible={modalVisivel} animationType="slide">
        <SafeAreaView style={[styles.modal, { backgroundColor: cores.bg }]}>
          <View style={styles.modalHead}>
            <TouchableOpacity onPress={() => setModalVisivel(false)}><Ionicons name="close" size={30} color={cores.texto}/></TouchableOpacity>
            <Text style={{ fontWeight: 'bold', color: cores.texto }}>{dataSelecionada}</Text>
            <View style={{flexDirection: 'row', alignItems: 'center'}}>
              <TouchableOpacity onPress={() => setFavorito(!favorito)} style={{marginRight: 15}}>
                 <Ionicons name={favorito ? "star" : "star-outline"} size={26} color={cores.star} />
              </TouchableOpacity>
              <TouchableOpacity onPress={excluirMemoria} style={{marginRight: 15}}><Ionicons name="trash-outline" size={24} color="red"/></TouchableOpacity>
              <TouchableOpacity onPress={salvarMemoria}><Text style={{color: cores.primaria, fontWeight: 'bold'}}>Salvar</Text></TouchableOpacity>
            </View>
          </View>
          <ScrollView style={{ padding: 20 }}>
            <TextInput style={[styles.input, { backgroundColor: cores.inputBg, color: cores.texto }]} placeholder="Título" placeholderTextColor={cores.sub} value={titulo} onChangeText={setTitulo} />
            <TextInput style={[styles.input, { backgroundColor: cores.inputBg, color: cores.texto }]} placeholder="Local" placeholderTextColor={cores.sub} value={localizacao} onChangeText={setLocalizacao} />
            
            <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 15}}>
                <TouchableOpacity style={[styles.btnMidiaMetade, {backgroundColor: cores.card}]} onPress={escolherArquivos}>
                    <Ionicons name="images" size={20} color={cores.primaria} /><Text style={{color: cores.primaria, marginLeft: 5}}>Galeria</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btnMidiaMetade, {backgroundColor: cores.card}]} onPress={tirarFoto}>
                    <Ionicons name="camera" size={20} color={cores.primaria} /><Text style={{color: cores.primaria, marginLeft: 5}}>Câmera (Foto/Vídeo)</Text>
                </TouchableOpacity>
            </View>

            <View style={styles.midiaGrid}>
              {arquivos.map((item, index) => (
                <View key={`edit-img-${index}`} style={styles.previewContainer}>
                  <TouchableOpacity activeOpacity={0.9} onPress={() => setMidiaFocada({index, arquivos})}>
                    {item.type === 'video' ? <View pointerEvents="none"><VideoItem uri={item.uri} /></View> : <Image source={{ uri: item.uri }} style={styles.mediaPreview} />}
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.btnRemove} onPress={() => confirmarRemocaoMidia(index)}>
                    <Ionicons name="close-circle" size={22} color="red" />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
            <TextInput style={[styles.input, { height: 150, textAlignVertical: 'top', backgroundColor: cores.inputBg, color: cores.texto }]} multiline placeholder="Recordar sentimentos..." placeholderTextColor={cores.sub} value={descricao} onChangeText={setDescricao} />
          </ScrollView>
        </SafeAreaView>
      </Modal>

      {/* SELETOR DE DATA */}
      <Modal visible={modalSeletorData} transparent animationType="fade">
        <View style={styles.overlayMeses}>
          <View style={[styles.cardMeses, {backgroundColor: cores.bg}]}>
            <View style={styles.seletorAnoRow}>
                <TouchableOpacity onPress={() => setMesAtual(new Date(mesAtual.getFullYear() - 1, mesAtual.getMonth()))}><Ionicons name="chevron-back" size={32} color={cores.primaria}/></TouchableOpacity>
                <Text style={[styles.txtAnoSeletor, {color: cores.texto}]}>{mesAtual.getFullYear()}</Text>
                <TouchableOpacity onPress={() => setMesAtual(new Date(mesAtual.getFullYear() + 1, mesAtual.getMonth()))}><Ionicons name="chevron-forward" size={32} color={cores.primaria}/></TouchableOpacity>
            </View>
            <View style={styles.gridMeses}>
              {['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'].map((m, i) => (
                <TouchableOpacity key={`month-${m}`} style={[styles.itemMesLista, {backgroundColor: mesAtual.getMonth() === i ? cores.primaria : cores.card}]} onPress={() => { setMesAtual(new Date(mesAtual.getFullYear(), i, 1)); setModalSeletorData(false); }}>
                  <Text style={[styles.txtMesLista, {color: mesAtual.getMonth() === i ? '#FFF' : cores.primaria}]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={[styles.btnFecharSeletor, {backgroundColor: cores.primaria}]} onPress={() => setModalSeletorData(false)}><Text style={{color: '#FFF', fontWeight:'bold'}}>Fechar</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ZOOM MÍDIA COM CARROSSEL (SWIPE) E ZOOM (PINCH/DOUBLE TAP) */}
      <Modal visible={!!midiaFocada} transparent animationType="fade">
        <View style={styles.zoomOverlay}>
          <TouchableOpacity style={styles.btnCloseZoom} onPress={() => setMidiaFocada(null)}><Ionicons name="close" size={40} color="white" /></TouchableOpacity>
          {midiaFocada && (
            <FlatList
                data={midiaFocada.arquivos}
                horizontal
                pagingEnabled
                initialScrollIndex={midiaFocada.index}
                getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
                keyExtractor={(_, i) => String(i)}
                renderItem={({ item }) => (
                    <View style={{ width, height: height, justifyContent: 'center', alignItems: 'center' }}>
                        {item.type === 'video' ? (
                            <VideoItem uri={item.uri} isZoom />
                        ) : (
                            <ZoomableImage uri={item.uri} />
                        )}
                    </View>
                )}
            />
          )}
        </View>
      </Modal>

      {/* EDIÇÃO PERFIL */}
      <Modal visible={modalEdicaoPerfil} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
          <View style={[styles.modalEdicaoContent, {backgroundColor: cores.bg}]}>
            <View style={styles.modalEdicaoHeader}><Text style={[styles.modalEdicaoTitulo, {color: cores.texto}]}>Editar Dados</Text><TouchableOpacity onPress={() => setModalEdicaoPerfil(false)}><Ionicons name="close" size={28} color={cores.texto}/></TouchableOpacity></View>
            <ScrollView showsVerticalScrollIndicator={false}>
              <TouchableOpacity style={styles.editFotoBtn} onPress={mudarFotoPerfil}>
                <View style={[styles.avatarEdit, {borderColor: cores.primaria}]}>
                  {tempFoto ? <Image source={{uri: tempFoto}} style={styles.avatarImg} /> : <Ionicons name="camera" size={40} color={cores.sub} />}
                </View>
              </TouchableOpacity>
              <TextInput style={[styles.inputEdit, {backgroundColor: cores.inputBg, color: cores.texto}]} value={tempNome} onChangeText={setTempNome} placeholder="Nome" />
              <TextInput style={[styles.inputEdit, {backgroundColor: cores.inputBg, color: cores.texto, height: 80}]} multiline value={tempBio} onChangeText={setTempBio} placeholder="Bio" />
              <TouchableOpacity style={[styles.btnSalvarGeral, {backgroundColor: cores.primaria}]} onPress={salvarPerfil}><Text style={styles.btnSalvarTexto}>SALVAR</Text></TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

// --- CALENDÁRIO ---
function CalendarioInterativo({ cores, memorias, mesAtual, setMesAtual, abrirRegistro, abrirSeletor }) {
  const diasSemana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
  const ano = mesAtual.getFullYear();
  const mes = mesAtual.getMonth();
  
  const diasGrid = useMemo(() => {
    const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
    const diasNoMes = new Date(ano, mes + 1, 0).getDate();
    return Array.from({ length: 42 }, (_, i) => {
      const dia = i - primeiroDiaSemana + 1;
      return dia > 0 && dia <= diasNoMes ? dia : null;
    });
  }, [ano, mes]);

  const onScrollEnd = (e) => {
    const contentOffset = e.nativeEvent.contentOffset.x;
    if (contentOffset > width + 50) setMesAtual(new Date(ano, mes + 1, 1));
    else if (contentOffset < width - 50) setMesAtual(new Date(ano, mes - 1, 1));
  };

  return (
    <View style={styles.calContainer}>
      <View style={styles.calHeader}>
        <TouchableOpacity onPress={() => setMesAtual(new Date(ano, mes - 1))}><Ionicons name="chevron-back" size={28} color={cores.primaria} /></TouchableOpacity>
        <TouchableOpacity style={[styles.btnSeletorMes, {backgroundColor: cores.card}]} onPress={abrirSeletor}>
          <Text style={[styles.calMesNome, {color: cores.texto}]}>{mesAtual.toLocaleString('pt-br', { month: 'long', year: 'numeric' })}</Text>
          <Ionicons name="chevron-down" size={16} color={cores.primaria} style={{marginLeft: 5}} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setMesAtual(new Date(ano, mes + 1))}><Ionicons name="chevron-forward" size={28} color={cores.primaria} /></TouchableOpacity>
      </View>
      <View style={styles.semanaRow}>{diasSemana.map((d) => <Text key={`header-${d}`} style={[styles.semanaTxt, {color: cores.sub}]}>{d}</Text>)}</View>
      <ScrollView 
        key={`cal-scroll-${mesAtual.toISOString()}`} 
        horizontal 
        pagingEnabled 
        showsHorizontalScrollIndicator={false} 
        onMomentumScrollEnd={onScrollEnd} 
        contentOffset={{x: width, y: 0}}
      >
        <View style={{width}} />
        <View style={styles.diasGrid}>
          {diasGrid.map((d, i) => {
            const dataStr = `${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const temMem = !!(d && memorias[dataStr] && !memorias[dataStr].deletada);
            return (
              <TouchableOpacity key={`day-${i}`} style={[styles.diaSquare, temMem && {backgroundColor: cores.primaria}]} disabled={!d} onPress={() => d && abrirRegistro(dataStr)}>
                {d ? <Text style={[styles.diaTxt, {color: temMem ? '#FFF' : cores.texto}]}>{d}</Text> : null}
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={{width}} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  mainHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, height: 60 },
  tituloApp: { fontSize: 22, fontWeight: 'bold' },
  searchContainer: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, paddingHorizontal: 15, borderRadius: 12, height: 45, marginBottom: 10 },
  searchInput: { flex: 1, marginLeft: 10, fontSize: 16 },
  scrollPerfil: { alignItems: 'center', paddingBottom: 40 },
  perfilHeader: { alignItems: 'center', marginTop: 10, width: '100%' },
  avatarGrande: { width: 130, height: 130, borderRadius: 65, borderWidth: 3, justifyContent: 'center', alignItems: 'center', overflow: 'hidden', marginBottom: 15 },
  avatarImg: { width: '100%', height: '100%', borderRadius: 100 },
  txtNome: { fontSize: 24, fontWeight: 'bold' },
  txtBio: { fontSize: 16, textAlign: 'center', paddingHorizontal: 40, marginTop: 5 },
  btnEditarPerfil: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 20, marginTop: 20 },
  btnEditarTexto: { color: '#FFF', fontWeight: 'bold', marginLeft: 8 },
  statsCard: { width: width * 0.85, padding: 20, borderRadius: 20, alignItems: 'center', marginTop: 30 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalEdicaoContent: { borderTopLeftRadius: 30, borderTopRightRadius: 30, padding: 25, height: '75%' },
  modalEdicaoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  modalEdicaoTitulo: { fontSize: 20, fontWeight: 'bold' },
  editFotoBtn: { alignItems: 'center', marginBottom: 20 },
  avatarEdit: { width: 110, height: 110, borderRadius: 55, borderWidth: 2, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  inputEdit: { borderRadius: 15, padding: 15, fontSize: 16, marginBottom: 10 },
  btnSalvarGeral: { padding: 18, borderRadius: 15, alignItems: 'center', marginTop: 20 },
  btnSalvarTexto: { color: '#FFF', fontWeight: 'bold' },
  cardDia: { flexDirection: 'row', paddingHorizontal: 20 },
  timelineGuia: { alignItems: 'center', width: 20 },
  ponto: { width: 10, height: 10, borderRadius: 5, marginTop: 15 },
  linha: { flex: 1, width: 2 },
  cardConteudo: { flex: 1, flexDirection: 'row', marginLeft: 15, paddingBottom: 30 },
  dataNum: { fontSize: 20, fontWeight: 'bold', width: 35, marginTop: 5 },
  infoBox: { flex: 1, borderRadius: 15, padding: 15 },
  infoTitulo: { fontWeight: '600', fontSize: 16 },
  miniImg: { width: '100%', height: 160, borderRadius: 12, marginTop: 10 },
  secaoTitulo: { padding: 15, fontWeight: 'bold', fontSize: 18 },
  calContainer: { paddingVertical: 15, flex: 1 },
  calHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, paddingHorizontal: 15 },
  btnSeletorMes: { padding: 10, borderRadius: 12, flexDirection: 'row', alignItems: 'center' },
  calMesNome: { fontSize: 18, fontWeight: 'bold', textTransform: 'capitalize' },
  semanaRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, paddingHorizontal: 25 },
  semanaTxt: { fontWeight: 'bold', fontSize: 12, width: (width - 60) / 7, textAlign: 'center' },
  diasGrid: { flexDirection: 'row', flexWrap: 'wrap', width: width - 30, marginHorizontal: 15 },
  diaSquare: { width: (width - 60) / 7, height: 45, justifyContent: 'center', alignItems: 'center', borderRadius: 10, marginVertical: 2 },
  diaTxt: { fontSize: 15, fontWeight: 'bold' },
  overlayMeses: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  cardMeses: { width: '85%', padding: 20, borderRadius: 25 },
  seletorAnoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  txtAnoSeletor: { fontSize: 22, fontWeight: 'bold' },
  gridMeses: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  itemMesLista: { width: '30%', padding: 12, margin: 5, borderRadius: 12, alignItems: 'center' },
  txtMesLista: { fontWeight: 'bold' },
  btnFecharSeletor: { marginTop: 20, padding: 15, borderRadius: 15, alignItems: 'center' },
  menuOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  menuContainer: { width: '75%', height: '100%', padding: 30, paddingTop: 60 },
  menuLabel: { fontSize: 24, fontWeight: 'bold', marginBottom: 40 },
  menuItem: { flexDirection: 'row', alignItems: 'center', marginBottom: 30 },
  menuItemTxt: { fontSize: 18, marginLeft: 15 },
  modal: { flex: 1 },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', padding: 20, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#EEE' },
  input: { borderRadius: 15, padding: 15, fontSize: 16, marginBottom: 12 },
  midiaGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginVertical: 15 },
  midiaGridGaleria: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start' },
  galeriaHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  itemGaleria: { margin: 2 },
  previewContainer: { margin: 5 },
  mediaPreview: { width: (width - 50) / 3, height: (width - 50) / 3, borderRadius: 12 },
  btnMidiaMetade: { flex: 0.48, padding: 12, borderRadius: 12, alignItems: 'center', flexDirection: 'row', justifyContent: 'center' },
  btnRemove: { position: 'absolute', top: -5, right: -5, backgroundColor: 'white', borderRadius: 12 },
  zoomOverlay: { flex: 1, backgroundColor: 'black', justifyContent: 'center', alignItems: 'center' },
  zoomImg: { width: width, height: height * 0.8 },
  zoomMedia: { width: width, height: height * 0.8 },
  btnCloseZoom: { position: 'absolute', top: 50, right: 20, zIndex: 10 },
  configCard: { borderRadius: 20, padding: 15, marginTop: 5 },
  configItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10 },
  colorGrid: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 10 },
  colorCircle: { width: 35, height: 35, borderRadius: 18 }
});