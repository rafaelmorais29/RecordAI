# Auditoria e retomada do RecordAI

## Rede social privada de memórias

- A navegação inferior liga Início, Explorar, criação, arquivo pessoal e perfil. O sistema visual usa tipografia editorial, símbolo em camadas e a paleta Brasa em claro e escuro, com destaque para as fotos na entrada, no feed, nos perfis e na descoberta.
- O feed consulta apenas publicações autorizadas e apresenta composições para uma a quatro mídias, com acesso à sequência completa. O SQLite aplica audiência e bloqueios aos perfis, resultados, favoritos, prévias e anexos. Os Momentos usam validade no servidor e podem se tornar permanentes. Memórias conjuntas registram eventos de contribuição e alteração de acesso.
- Conversas individuais e em grupo aceitam fotos, vídeos e referências a memórias com acesso prévio para todos os membros. A lista indica mensagens não lidas. O cliente atualiza a conversa aberta por consulta periódica.
- O feed sugere publicações relacionadas por lugar, álbum ou pessoas marcadas. O perfil agrupa as publicações autorizadas por local quando há mais de uma no mesmo lugar. A análise de mídia e a busca em linguagem natural do arquivo usam Gemini quando configurado. O reconhecimento facial e as notificações push continuam pendentes.
- A fotografia de entrada usa [assets/images/entre-nos.png](./assets/images/entre-nos.png), gerada com o ImageGen integrado. Prompt usado:

  > Use case: photorealistic-natural. Editorial photograph for the welcome screen of an intimate, private social photo album. Landscape 4:3 crop, analog 35mm snapshot of the afterglow of a small shared dinner on a Brazilian balcony, seen at an angle from just above the table. A few everyday ceramic plates, a red striped cloth, two glasses of water, a hand passing a final slice of orange. In background dark evening open balcony, no identifiable people or faces. Direct flash on tactile objects with strong deliberate shadows, subtle real film grain. Contemporary independent photography zine, spontaneous and warm, saturated vermilion accents balanced by asphalt black and creamy whites. Composition with point of interest center right, no lettering, no logo, no UI, no watermark, no decorative photomontage.

### Validação da rede social

TypeScript, ESLint e dez testes passaram. O Expo exportou Web, Android e iOS. No Edge, com duas contas e banco isolados, a revisão cobriu login, cadastro, feed em 390 e 1440 px, tema escuro, publicação e ordenação de fotos, perfil, Explorar, arquivo, notificações, ajustes e chat. O percurso também abriu uma foto de um Momento em tela cheia, respondeu diretamente ao autor e promoveu o registro para o feed permanente. Os testes da API cobriram expiração, restrição de mídias, histórico, revogação e mensagens com referências a memórias. A execução em dispositivos nativos segue pendente.

## Etapa anterior de reformulação editorial e social

- A entrada passou a exigir uma sessão validada pelo serviço de contas. A aplicação mantém autenticação e compartilhamento em SQLite e separa o índice e a mídia do diário por conta. O acervo local anterior permanece na instalação original e pode ser associado a uma conta mediante importação explícita de um backup.
- A identidade visual usa papel marfim, verde-oliva e tipografia editorial. A navegação usa uma barra lateral em telas largas e uma barra inferior no celular. O início destaca a memória recente. A memória salva ganhou uma leitura própria, separada da edição. Retrospectivas e álbuns a partir de agrupamentos usam registros existentes.
- A camada social inclui solicitações de amizade, bloqueio, círculos, permissões de leitura ou contribuição, cópias compartilhadas, comentários e respostas, reações discretas e notificações no app. O envio de mídia mostra progresso e reenvios usam a mesma chave enquanto a seleção permanece igual.
- Fotos e vídeos têm 20 posições por memória, com ordem editável. A câmera integrada oferece revisão e recaptura. O editor coloca a mídia selecionada na fila de análise após autorização, permite continuar a edição e mantém as sugestões como revisão.
- O cadastro pessoal oferece vínculo opcional com amizade, notas privadas e retratos autorizados que podem ser removidos. Para ligar uma futura identificação automatizada a uma pessoa, é necessário definir a base para tratamento de dados biométricos, comprovação do consentimento quando aplicável, provedor, precisão, revogação e exclusão de derivados antes de disponibilizar a função. [LGPD, arts. 5º e 11](https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).

### Validação desta etapa

TypeScript, ESLint e nove testes passaram. O Expo gerou os bundles web, Android e iOS. O fluxo de ponta a ponta no Edge, com serviço e banco isolados para teste, confirmou cadastro, sessão após recarregar, isolamento ao trocar de conta no mesmo navegador, foto de uma câmera de teste, reordenação de anexos, retrato autorizado, amizade, compartilhamento, contribuição e revogação. A verificação de Gemini e da recuperação foi feita contra contratos locais de teste. Entrega real de e-mail e chamadas reais ao Gemini dependem das credenciais e do remetente configurados. A homologação em aparelhos físicos permanece pendente.

### Fotografia da tela de entrada

Arte gerada com a ferramenta integrada ImageGen e armazenada em `assets/images/arquivo-editorial.png`. Prompt usado:

> Use case: photorealistic-natural. Vertical editorial photograph with the atmosphere of an intimate personal archive. A single unmarked ivory bordered physical photograph of a quiet forest river at late afternoon rests at an angle over a folded dark moss linen journal and aged cream paper, indoors on an oak surface. Natural raking sunlight, realistic paper edges and dust, restrained sepia, warm stone and dark olive palette, soft depth of field, contemporary independent magazine photography, elegant restrained composition. No people, no writing, no branding, no watermark, no UI. Uncluttered and tranquil.

## Diagnóstico da versão recebida

- **Com implementação existente.** Diário local com edição de título, relato, local e favorito, calendário com escolha de mês e ano, perfil com foto, seleção e captura de imagens e vídeos, galeria, favoritos e Amnésia com restauração manual. A inspeção inicial confirmou os caminhos de código, com validação de execução registrada ao fim da retomada.
- **Parcialmente concluído.** A linha do tempo gerava todos os dias de 12 meses e ocultava registros fora da janela. A busca aceitava título e local. A Amnésia guardava apenas um sinalizador e a exclusão removia só metadados. O backup usava compartilhamento de texto, sem mídias e sem importação. O modo escuro se perdia ao reiniciar. A galeria criava um player por vídeo.
- **Inexistente.** Áudio no diário, anexos de documentos, horário, pessoas, humor, etiquetas, álbuns, sugestões, busca conversacional, conta, sincronização, círculos e compartilhamento privado. A dependência Gemini não tinha chamada associada. Notificações e PIN eram interruptores locais sem efeito.
- **Bugs.** O manifesto apontava para quatro imagens que não existiam naqueles caminhos, declarava permissões de armazenamento obsoletas e usava um identificador EAS de exemplo. O TypeScript estrito tinha parâmetros implícitos. A data como chave causava colisões de memórias no mesmo dia. Resultados de câmera e galeria podiam apontar para cache. Excluir tudo limpava todas as chaves do AsyncStorage.
- **Arquitetura.** Expo Router com uma rota e navegação interna em estado React. Sem backend, banco remoto, autenticação, APIs ou regras de acesso. AsyncStorage continha o índice completo, perfil e cor. A rota agrupava persistência, navegação, mídia e interface. Os componentes e hooks do template ficavam fora do fluxo, com exceção do potencial reaproveitamento de tema.
- **Dependências.** Expo SDK 54, React Native 0.81.5, React 19.1, Router 6 e TypeScript 5.9. A matriz Expo confirma a combinação principal. Manter a base durante a estabilização, usar Expo Audio no lugar de Expo AV e aposentar o SDK Gemini no cliente. A migração de SDK e exigências das lojas devem ser verificadas antes da distribuição. [Matriz do Expo](https://docs.expo.dev/versions/v55.0.0/).
- **Simplificação.** Retirar os controles sem efeito. Preservar as telas existentes e substituir as listas de dias vazios por registros reais. O calendário continua como ponto de entrada para qualquer dia.

## Ordem de execução

1. Corrigir manifesto e tipos e instalar as dependências do SDK.
2. Isolar domínio e repositório local. Preservar o formato legado com migração e um fluxo de gravação serializado.
3. Entregar edição com metadados, captura, mídia durável, filtros, Amnésia e backup recuperável.
4. Adicionar recursos derivados do acervo local e preparar IA opcional com credencial no servidor.
5. Melhorar a hierarquia e os estados da interface sem substituir a identidade do produto.
6. Verificar tipos, lint, empacotamento e casos de regressão, atualizar as instruções e registrar os limites de lançamento.

## Evolução por dependências

- «Neste dia», memórias relacionadas e linha do tempo de pessoas podem usar os metadados locais. Capítulos podem usar álbuns. Retrospectivas podem reutilizar filtros por período e galeria.
- Mapa depende de coordenadas confiáveis e consentimento para captura. Cartas precisam de persistência e regras distintas para lembrete próprio e entrega a terceiros. Diário por voz deve preservar o áudio original e manter a transcrição como sugestão editável.
- Contas, sincronização, amigos, círculos e colaboração exigem autenticação, armazenamento privado, regras testadas por usuário e histórico de direitos sobre anexos. Implementar conta e autorização antes de compartilhar qualquer memória. Identificação biométrica fica condicionada a consentimento explícito, revogação e exclusão aplicáveis ao titular.

## Implementação da retomada

- **Modelo local.** Cada memória tem data e identificador independentes. A migração interpreta os registros por data, preserva perfil, cor, favoritos e metadados existentes e copia os arquivos ainda disponíveis. As alterações passam por um repositório serializado. Android e iOS mantêm as mídias em arquivo. O navegador usa IndexedDB.
- **Registro e consulta.** A edição ganhou voz, anexos e metadados pesquisáveis. A linha do tempo inclui todo o acervo ativo. O calendário mostra quantas memórias existem no dia e oferece consulta ao mês. A galeria oferece álbuns manuais e grupos por pessoa, lugar e categoria. «Neste dia» e as memórias relacionadas usam os dados do próprio diário.
- **Recuperação.** Amnésia com prazo de 30 dias, remoção das referências a álbuns e coleta de arquivos exclusivos. Backup JSON versionado e portátil com mídia e importação validada. Exportação individual para que o usuário possa escolher o destinatário fora do aplicativo. A primeira versão do backup comporta até 48 MiB e preserva os bytes dos arquivos incluídos.
- **IA.** Ponte opcional com o Gemini para foto, vídeo, áudio e perguntas. Os candidatos a uma consulta são mostrados antes do envio. A API mantém a chave do provedor no processo servidor, limita uso e descarta referências a identificadores ausentes do pedido. As descrições e etiquetas entram no registro somente após revisão. Um projeto Gemini configurado é necessário para verificar saídas do provedor real.
- **Interface.** Navegação principal por diário, calendário e galeria, com favoritos, perfil, Amnésia e ajustes acessíveis no menu. Tipografia editorial e temas claro, escuro e do sistema. Estados de carregamento, vazio e erro usam as telas existentes. As preferências inoperantes de PIN e lembrete foram retiradas da interface.

## Verificações

- O TypeScript em modo estrito, o ESLint e os cinco testes automatizados passaram. Os testes incluem migração, busca, retenção, integridade do backup e autorização e citações da API de IA com um provedor de teste.
- O Expo gerou o bundle web e o bytecode Hermes de Android e iOS. O ambiente Windows da retomada tinha Edge, sem emulador Android ou Xcode para a homologação nativa.
- O teste de ponta a ponta no Edge em largura móvel abriu a aplicação exportada, salvou duas memórias na mesma data, selecionou uma foto, gravou áudio com entrada de teste, recarregou o acervo, navegou pelo calendário, filtrou registros e criou um álbum. O teste também restaurou da Amnésia, importou um backup em um contexto limpo, exportou uma memória separadamente e verificou a remoção física dos dados do IndexedDB ao excluir a memória.

## Auditoria de dependências

Atualizações compatíveis de `cross-spawn`, `shell-quote` e `tar` eliminaram as três ocorrências classificadas como críticas no lockfile auditado. A nova verificação reportou 49 entradas, das quais 22 altas, 26 moderadas e uma baixa. A árvore mantém alertas no Expo, Expo Router e React Native. A correção ampla indicada pelo npm inclui mudanças de versões principais e fica vinculada à atualização do SDK e à homologação nativa.

## Próximos marcos de lançamento

1. Homologar câmera, áudio, seleção de arquivos e compartilhamento em Android e iOS reais. Definir assinatura e identificadores definitivos. Atualizar o SDK e verificar os requisitos das lojas.
2. Migrar o índice local para um banco com atualizações por memória ao crescer o acervo. Usar armazenamento privado de objetos, transferência em partes e backup por streaming para comportar vídeos grandes.
3. Configurar a hospedagem do serviço de contas com HTTPS, operação do banco, recuperação por e-mail e verificação de endereços. Validar os termos definitivos e a integração Google e Apple antes de uma distribuição pública.
4. Acrescentar sincronização das memórias privadas entre instalações com versões por registro. Testar as políticas de revogação sob concorrência na infraestrutura de produção.
5. Validar custo e qualidade da IA com o serviço efetivo. Antes de habilitar identificação de pessoas, homologar consentimento, precisão, revogação e exclusão dos dados derivados.
