# RecordAI

RecordAI é uma rede social privada de memórias. Compartilhe histórias com amigos e círculos escolhidos, acompanhe as contribuições e guarde suas próprias lembranças no arquivo pessoal.

## Instalação

Use Node.js 22.13 ou superior e npm. O projeto usa Expo SDK 54, Expo Router, React Native 0.81, React 19.1 e SQLite no serviço de contas.

```sh
npm ci
npm run account:server
```

Em outro terminal, inicie o Expo.

```sh
npm run web
npm run android
npm run ios
```

A prévia local usa `http://localhost:8081` e o serviço de contas escuta em `127.0.0.1:8788`. Um dispositivo externo exige `EXPO_PUBLIC_RECORDAI_ACCOUNT_URL` com o endereço HTTPS de um proxy autorizado. Configure as origens exatas do cliente e cookies seguros ao hospedar o serviço. O Android exige dispositivo compatível ou emulador configurado. O simulador de iOS exige macOS e Xcode. [Compatibilidade do Expo](https://docs.expo.dev/versions/v55.0.0/).

## Contas e memórias compartilhadas

- **Início** reúne as recordações e os Momentos das pessoas que compartilharam com você. Em **Explorar**, busque pessoas conhecidas, lembranças e coleções autorizadas. Em **Memórias**, abra o calendário, a linha do tempo e os álbuns do seu arquivo.
- Use **Recordar um momento** para preparar fotos e vídeos, decidir a ordem e escolher audiência, álbum e permissão de contribuição. **Guardar** salva a recordação no seu arquivo. **Compartilhar** dá acesso aos amigos ou círculos escolhidos. Para compartilhar um registro passageiro, escolha **Criar momento** e defina 1, 12, 24 ou 48 horas. O autor pode tornar o momento permanente enquanto ele estiver disponível.
- **Conversas** reúne mensagens individuais e em grupo, com indicação de não lidas e envio de fotos, vídeos e referências a memórias. Todos os destinatários de uma referência precisam ter acesso à memória. **Perfil** mostra as recordações e os álbuns conforme as permissões de quem está vendo.

- Cadastre uma conta para abrir o app. A sessão usa cookie HttpOnly no navegador e SecureStore no aparelho. O servidor armazena hash de senha com scrypt, expira sessões em sete dias e invalida as sessões na troca de senha.
- Em **Pessoas**, procure o nome de usuário exato, convide e aguarde o aceite. Crie um círculo para selecionar várias amizades de uma vez. **Novidades** reúne solicitações e contribuições recebidas.
- Abra uma memória salva e escolha **Compartilhar com amigos**. Selecione amigos ou um círculo e conceda leitura ou contribuição. O compartilhamento envia uma cópia pontual. Você pode mudar a audiência depois, inclusive voltar a **Somente eu**.
- Participantes com permissão podem escrever, responder e anexar uma cópia de uma memória própria. Cada autor pode editar o comentário ou remover sua própria contribuição. O servidor verifica os destinatários antes de entregar a mídia. A cota inicial é de 256 MiB de cópias compartilhadas por conta, com até 48 MiB por cópia.
- A recuperação por código usa `RECORDAI_RECOVERY_FROM` e `RESEND_API_KEY` no servidor. Copie [.env.account.example](./.env.account.example) para `.env.account.local` e informe um remetente verificado se quiser testar a entrega real. [API de e-mail do Resend](https://resend.com/features/email-api).

## Diário, mídias e backups

- Registre várias memórias no mesmo dia, com data, hora, lugar, pessoas, categoria, humor e etiquetas. A opção **Nova memória** abre o dia atual. No calendário, escolha um dia para ver suas memórias e iniciar um registro naquela data.
- Em **Mostrar filtros**, combine o intervalo de datas com o tipo de mídia e palavras. A busca local trata acentos e consulta o relato e os demais metadados. A galeria reúne mídias por data e permite filtrar por pessoas, lugares e categorias. Os álbuns aceitam seleção manual de memórias.
- Combine até 20 fotos e vídeos por memória. Áudios e documentos têm até 20 posições adicionais. Você pode trocar a ordem das mídias antes de salvar. A câmera integrada permite foto e vídeo em Android e iOS. Na web, a gravação de vídeo usa MediaRecorder quando disponível. Use localhost ou HTTPS e permita câmera e microfone conforme a ação.
- A **Amnésia** preserva os arquivos por até 30 dias. O app processa a expiração na abertura, quando volta ao primeiro plano e periodicamente enquanto está ativo. Ao excluir a última referência de um arquivo gerenciado, o repositório remove a cópia do RecordAI. Originais da galeria, backups exportados e arquivos compartilhados continuam sujeitos às configurações dos respectivos locais.
- Em **Ajustes**, exporte um arquivo JSON portátil com memórias, perfil, álbuns, datas, metadados e bytes das mídias. O arquivo fica legível e tem limite de 48 MiB. Se um arquivo de um registro antigo tiver sumido do cache original, a exportação avisa sobre o erro. Remova a referência inacessível ou adicione o original novamente antes de repetir.
- Para restaurar, use **Importar backup** no dispositivo de destino. A importação valida o formato antes de copiar mídias. Um diário preenchido recebe as memórias e os álbuns do arquivo, com remapeamento de identificadores em conflito. Importar o mesmo arquivo duas vezes adiciona duas cópias.
- Para compartilhar uma cópia por um canal escolhido por você, abra a memória e selecione **Exportar memória salva**. O arquivo contém apenas esse registro e seus anexos. Outra instalação pode abrir esse arquivo pela importação. O destinatário poderá manter uma cópia.

## Persistência e privacidade

O diário e as mídias locais usam um espaço separado por conta. Na web, o índice usa armazenamento local e as mídias usam IndexedDB. A versão anterior mantinha o acervo sem vínculo com uma conta. As chaves e arquivos antigos permanecem preservados na instalação original. Importe um backup anterior na conta escolhida em **Ajustes** para associar o acervo explicitamente.

O produto atual usa a proteção oferecida pelo sistema operacional ou pelo perfil do navegador. O índice local e as exportações permanecem legíveis no contexto autorizado do usuário. A configuração de aplicativo desativa o Auto Backup do Android. Limpar os dados do navegador ou desinstalar o app pode remover o diário, conforme a plataforma. Em navegadores com Web Locks, as operações e a limpeza são serializadas entre abas. Use uma única aba em navegadores sem essa API.

Memórias privadas permanecem no dispositivo. O servidor armazena contas, relações e cópias compartilhadas. A cópia que um destinatário já exportou permanece sob controle dele. **Pessoas da minha história** organiza fichas, reúne as memórias marcadas e permite guardar retratos privados após registrar a autorização. A revogação remove os retratos da ficha quando você salva. Os retratos de fichas entram no backup completo. O reconhecimento biométrico, a sincronização automática do diário privado, Google e Apple, notificações push e distribuição pública permanecem etapas futuras. Veja o diagnóstico e as etapas em [AUDITORIA.md](./AUDITORIA.md).

## IA opcional

O servidor pessoal encaminha ao Gemini pedidos de descrição de imagem e vídeo, transcrição sugerida de áudio e perguntas sobre o diário. A análise aceita um anexo de até 10 MiB por vez. A consulta mostra previamente até 20 registros candidatos. Para responder, o app exibe trechos que correspondem literalmente às memórias enviadas e inclui as datas e os registros de origem. As sugestões de um anexo ficam separadas do relato até serem adicionadas pelo usuário.

1. Copie [.env.server.example](./.env.server.example) para `.env.server.local`. Configure uma chave Gemini, um identificador de modelo multimodal com saída JSON e um token aleatório de acesso com pelo menos 32 caracteres. Se usar o navegador, configure também a origem exata do cliente.
2. Execute `npm run ai:server`. O servidor escuta em `127.0.0.1:8787`, tem limite diário em memória e aceita até duas requisições simultâneas. Para usar a partir de outro dispositivo, configure um proxy HTTPS autorizado para o servidor local.
3. Configure no cliente `EXPO_PUBLIC_RECORDAI_AI_URL=http://127.0.0.1:8787` para web local. Para um dispositivo externo, use o endereço HTTPS do proxy. Reinicie o Metro após a alteração.
4. Em **Ajustes**, informe o token no campo **Código de acesso ao servidor** e habilite a IA na sessão. A chave Gemini permanece no servidor. O app envia o conteúdo selecionado ao servidor e ao Gemini quando o usuário solicita análise ou consulta.

5. Ative **Analisar mídias ao anexar** para colocar novos anexos na fila. Você pode continuar escrevendo e salvar a memória enquanto a análise está em andamento. Enquanto a sessão do app estiver aberta, as sugestões ficam disponíveis para revisão na memória salva.

O servidor foi desenhado para uso pessoal com uma única credencial. Antes de oferecê-lo a vários usuários, a operação precisa de autenticação por conta, segredos gerenciados, cotas persistentes, controles de custo e revisão dos termos de processamento de dados conforme o projeto Gemini. As respostas podem conter erros de interpretação e devem passar por revisão antes de integrar o diário. [API Gemini](https://ai.google.dev/gemini-api/docs/text-generation).

## Verificação

```sh
npm run typecheck
npm run lint
npm test
npx expo install --check
npx expo export --platform all
```

Os testes cobrem dados legados, busca, Amnésia, backup, sessões, recuperação, compartilhamento, revogação e citações do servidor de IA com um provedor de teste. Para distribuição, valide câmera, áudio, seleção de arquivos e compartilhamento em aparelhos reais, além de rever hospedagem, TLS, termos definitivos e cotas.
