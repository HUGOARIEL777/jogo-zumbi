# Núcleo backend do Noite Sombria

Este diretório contém:
- lógica determinística do ranking e dos prêmios mensais;
- validação inicial do envelope do protocolo multiplayer;
- Cloud Function agendada para fechar o ranking e conceder os prêmios permanentes;
- testes unitários e testes das regras Firestore.

## Validar

Na pasta `functions/`:

```sh
npm install
npm test
npm run test:rules
```

Os testes de regras precisam do Firestore Emulator, iniciado pela configuração da raiz com Firebase CLI.

## Fechamento mensal e prêmios

A função `monthlyRankingClose` em `src/index.js` executa às 00:05 do primeiro dia de cada mês no fuso `America/Fortaleza`. Ela:
1. calcula o mês anterior;
2. lê `estatisticas-mensais/{AAAA-MM}/jogadores`;
3. ordena todos os jogadores por abates e UID (desempate lexicográfico);
4. publica `ranking-mensal-AAAA-MM`;
5. concede os itens em `inventarios-premios/{uid}/itens/{codigo}`.

Os documentos de inventário usam IDs estáveis e transações que não substituem um item já existente. Os prêmios são permanentes e não dependem de o jogador continuar no TOP 3.

Premiação:
- TOP 1: `icone-campeao-dourado`, `skin-lendaria`, `skin-arma-lendaria`;
- TOP 2: `icone-segundo-prata`;
- TOP 3: `icone-terceiro-bronze`.

## Limite de segurança — bloqueio para uso competitivo

A Cloud Function **não aceita kills enviados pelo navegador**. Ela só lê a coleção `estatisticas-mensais`, que não concede escrita aos clientes nas regras Firestore. Somente código confiável usando Admin SDK pode alimentar essa coleção.

O jogo atual ainda simula zumbis e contabiliza abates no navegador/host PeerJS. Portanto, ainda falta implementar o servidor autoritativo de partidas que autentique jogadores, processe entradas, simule/valide mortes e grave as estatísticas mensais por Admin SDK. Enquanto esse produtor não existir e for testado, a coleção poderá estar vazia e o fechamento não representa uma competição real.

O validador `src/protocol.js` continua sendo apenas uma camada inicial: não autentica Firebase ID tokens, não mantém estado de partida e não simula o jogo.

O endpoint de ingestão também exige que `partidas-autoritativas/{matchId}` esteja com `status: running`, contenha o UID em `playerUids` e tenha `startedAt` válido anterior ou igual ao timestamp do evento. IDs de eventos são armazenados pelo SHA-256 da tupla `(matchId, eventId)`, evitando colisões por concatenação de strings. Isso endurece a ingestão, mas não substitui a necessidade do servidor de jogo: somente o serviço confiável pode manter a chave HMAC e produzir eventos após simular as mortes.

## Regras Firestore

`../firestore.rules` bloqueia escrita de ranking, sessões de abates, estatísticas autoritativas e inventário pelo cliente. Os testes incluem uma tentativa de forjar `estatisticas-mensais`.

**Não implantar as regras no Firebase público.** A página do jogo ainda possui fluxo de sincronização legado que tenta atualizar kills diretamente; ele precisa ser migrado para o servidor autoritativo.

## Implantação

`firebase.json` agora declara `functions/` como fonte de Cloud Functions e o pacote usa Node.js 20. Isso prepara a estrutura de deploy, mas **nenhuma função foi implantada**.

Antes de implantar:
1. confirmar projeto Firebase de teste isolado;
2. ativar o plano/billing e permissões necessárias;
3. implementar e testar o produtor autoritativo de `estatisticas-mensais`;
4. executar testes unitários, Emulator e integração;
5. implantar somente no projeto de teste.

A página `/teste/` e o Firebase público não devem ser atualizados até concluir essas etapas.


## Núcleo inicial de partidas autoritativas

O módulo `src/match-engine.js` introduz uma camada de coordenação mantida no servidor:
- criação de sala, entrada de jogadores (limite de quatro) e início exclusivo pelo host;
- estado de partida e sequência crescente de comandos por jogador;
- processamento de comandos em ticks do servidor;
- contabilização de morte somente quando `resolveShot`, executado no servidor, retorna um zombie resolvido; o pacote do navegador não contém um contador de abates aceito pelo núcleo;
- encerramento de partida e proteção contra pontuar duas vezes o mesmo ID de zumbi.

**Limitação importante:** este é o núcleo de coordenação e seu contrato de integração, não o servidor de jogo completo. As funções `createWorld`, `applyInput` e `resolveShot` ainda precisam receber a implementação real de mapa, colisão, movimento, munição, cadência, linha de visão e IA dos zumbis. O código atual do navegador/PeerJS ainda é o fluxo legado e não foi conectado a este módulo. Portanto, ainda não é seguro atribuir ranking competitivo com base no jogo atual.

O módulo é coberto por `test/match-engine.test.js`, incluído em `npm test`. Antes de qualquer implantação, será necessário integrar um processo de jogo confiável (por exemplo, serviço persistente no Cloud Run), autenticação Firebase dos jogadores, persistência transacional de partidas e testes de integração no projeto Firebase de teste. Nenhuma implantação foi realizada.


## Adaptador inicial de combate no servidor

`src/combat-adapter.js` fornece uma implementação configurável para ligar o coordenador de partidas ao estado do mundo:
- cria jogadores e zumbis a partir de spawns definidos pelo servidor;
- aplica movimento do jogador no estado mantido pelo servidor, respeitando a grade de colisão;
- controla munição, recarga e intervalo mínimo entre disparos;
- percorre a linha de tiro no servidor e interrompe o disparo em paredes;
- aplica dano ao zumbi e só retorna um abate quando o HP chega a zero; o coordenador então deduplica o ID e chama o gravador de abates verificados.

O mapa, os pontos de spawn e os parâmetros da arma são configurações confiáveis do processo servidor, nunca dados aceitos do navegador. Este adaptador ainda não implementa a IA/ataque dos zumbis, sincronização em tempo real, persistência distribuída do estado da partida nem o serviço persistente que hospedará o motor. Não conectá-lo ao cliente como fonte competitiva antes dessas partes e de testes de integração com Firebase Emulator/Cloud Run.


### Simulação de zumbis no servidor

O adaptador de combate expõe `advanceWorld`, executado uma vez por tick pelo `match-engine`. Os zumbis usam o campo de distâncias da grade para perseguir jogadores vivos, respeitando paredes; ataques aplicam dano no servidor com alcance e intervalo configuráveis. A vida chega a zero e marca o jogador como derrotado. Isso ainda é um núcleo de simulação: não configura hospedagem contínua, transporte em tempo real nem snapshots/reconexão para clientes.


### Snapshots e reconexão multiplayer

O coordenador de partidas agora expõe `snapshot(matchId)`, que retorna metadados da sala, participantes/conectividade e uma cópia do snapshot do mundo (quando o adaptador oferece `snapshot()`). O retorno é serializável e não entrega referências mutáveis internas.

As sessões possuem janela de reconexão configurável (padrão: 30 segundos). `disconnect(matchId, uid)` limpa o input pendente e marca o jogador desconectado; inputs de sessões desconectadas são recusados. `reconnect(matchId, uid)` restaura a sessão dentro da janela e reinicia a sequência de comandos. Depois do prazo, o jogador é marcado como desistente e, se o adaptador expuser `world.state.players`, sua entidade é marcada como derrotada. O prazo é avaliado no tick seguinte.

Este é o contrato de ciclo de vida/snapshot em memória. Ainda não substitui transporte WebSocket, armazenamento compartilhado, autenticação de sessão, heartbeat, recuperação após reinício do processo ou testes de carga multi-instância. Não usar como implantação competitiva até conectar um host persistente e validar a sincronização ponta a ponta.


### Gateway de comandos autenticados

`src/match-gateway.js` fornece uma fronteira de aplicação para o futuro transporte (por exemplo, WebSocket hospedado em processo persistente). Cada comando exige um Firebase ID token; o gateway chama `verifyIdToken(token, true)` e deriva o UID exclusivamente da identidade verificada. Campos de identidade enviados pelo cliente e campos extras são recusados. O gateway limita o tamanho da mensagem e encaminha apenas create, join, start, input, snapshot, disconnect e reconnect para o motor.

Este módulo **não abre sockets, não faz deploy e não cria sessões persistentes**. A aplicação que hospedar o gateway ainda precisa implementar TLS/WSS, limites por conexão/IP, heartbeat, encerramento de conexões, controle de origem, proteção contra abuso e ciclo de vida do processo. A validação do token ocorre em cada comando; uma integração WebSocket deve definir também política de renovação/reautenticação antes da expiração do token. A identidade autenticada não transforma o motor em serviço multi-instância: o estado das salas continua em memória.


### Transporte WebSocket (adaptador inicial)

`src/match-websocket.js` liga conexões WebSocket já aceitas ao gateway autenticado:
- valida o envelope `{ idToken, message }` e encaminha cada comando ao gateway;
- serializa o processamento de mensagens por conexão;
- limita o tamanho do frame (8 KiB) e a taxa por conexão (60 mensagens/10 s);
- fecha conexões que excedem os limites e acompanha as salas vistas na conexão;
- ao fechar, tenta sinalizar desconexão das salas ao gateway.

O adaptador **não cria nem configura o servidor HTTP/WSS**, não valida a origem do handshake, não configura TLS, proxy, autenticação na etapa de upgrade, heartbeat/ping-pong nem limites globais por IP. A camada de hospedagem deve aplicar essas proteções antes de aceitar a conexão. O estado das salas continua em memória e o fechamento depende de um token ainda válido; por isso, isto não é ainda um serviço de produção nem um transporte implantado. Os testes do adaptador estão em `test/match-websocket.test.js` e foram adicionados ao comando `npm test`.


### Host WebSocket endurecido (preparação para serviço persistente)

`src/match-websocket-server.js` cria um host WSS sobre um servidor HTTP já existente:
- exige uma lista explícita de origens HTTPS permitidas e rejeita upgrades sem origem autorizada;
- limita conexões simultâneas (padrão: 200);
- define payload máximo de 8 KiB e desativa compressão por mensagem;
- executa heartbeat ping/pong e encerra conexões que deixam de responder;
- conecta o WSS ao adaptador/gateway autenticado e oferece encerramento ordenado.

A dependência de runtime `ws` foi adicionada. O host não cria o servidor HTTP, não termina TLS e não substitui proxy reverso. Em produção, executar atrás de HTTPS/WSS (por exemplo, Cloud Run + proxy), configurar limites adicionais por IP/usuário no edge e fornecer `allowedOrigins` com os domínios exatos de teste. O ID token Firebase continua sendo validado pelo gateway em cada mensagem; não enviar tokens em query strings. Ainda não existe estado de partida distribuído: múltiplas instâncias não podem compartilhar salas até adicionar armazenamento/coordenação distribuída. Não há deploy configurado nem realizado.

Os testes de host estão em `test/match-websocket-server.test.js` e fazem parte de `npm test`. O teste automatizado precisa ser executado em CI antes de qualquer implantação.


### Armazenamento transacional de estado de partidas (preparação)

`src/firestore-match-store.js` adiciona um repositório de estado baseado no Firestore Admin SDK:
- criação de sala sem sobrescrever IDs existentes;
- leitura com validação de versão/schema;
- mutações transacionais com `expectedVersion` (controle otimista de concorrência);
- incremento de versão a cada gravação e validação de tamanho/estado;
- remoção protegida por versão esperada.

Os testes unitários com Firestore falso estão em `test/firestore-match-store.test.js` e foram incluídos em `npm test`.

**Limite atual:** este repositório ainda não foi ligado ao `match-engine` nem ao host WebSocket. O motor mantém as salas em memória; portanto, não alegar recuperação após reinício nem suporte multi-instância. O próximo trabalho é adaptar o coordenador para persistir transições e ticks com controle de versão, tratar conflitos/retries e adicionar testes com Firestore Emulator. O documento Firestore deve ser gravável apenas pelo Admin SDK; não abrir escrita a clientes. Nenhuma implantação foi feita.


### Scheduler de ticks autoritativos

O módulo `src/match-tick-scheduler.js` dirige os ticks do motor no servidor em
intervalo configurável (padrão de 50 ms), sem depender de mensagens dos clientes.
Ele enumera somente salas em execução por `engine.listRunning()`, usa
`engine.step()` para preservar a serialização por sala e isola falhas entre salas.
O host precisa iniciar e parar explicitamente o scheduler junto do ciclo de vida
do processo. Este módulo não configura sozinho um processo de hospedagem nem
conecta o armazenamento Firestore ao motor.
