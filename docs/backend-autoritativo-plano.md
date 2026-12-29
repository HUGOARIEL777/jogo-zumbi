# Backend autoritativo — decisão técnica e plano de migração

## Diagnóstico confirmado no código atual

- A simulação do jogo acontece no navegador: movimento, IA dos zumbis, colisões, tiros, dano e morte são calculados no JavaScript de `index.html` e `teste/index.html`.
- A função local `damage()` remove o zumbi e incrementa `kills` no cliente.
- O modo multiplayer usa PeerJS/DataChannel; o host do navegador transmite estado e placar aos outros participantes.
- O cliente grava perfil, sessões de abates e ranking diretamente no Firestore.
- Logo, nem uma Callable Function que receba `kills`, nem uma transação Firestore, nem o host PeerJS podem provar que um abate ocorreu. Aceitar esses valores no backend apenas mudaria o local onde a falsificação é registrada.

## Decisão de segurança

**Não implementar uma função que aceite contagem de abates ou placar enviado pelo navegador como verdade.** Isso criaria aparência de proteção sem impedir trapaça.

Para ranking competitivo e prêmios permanentes, a autoridade precisa controlar o estado da partida. A arquitetura indicada é um servidor de partidas (por exemplo, Cloud Run com WebSocket), autenticando cada participante com Firebase Authentication e mantendo no servidor:
- criação/entrada/saída de salas e associação UID-sessão;
- estado da partida, posições, ondas, zumbis, saúde, munição e aleatoriedade;
- validação de comandos de movimento/disparo, linha de visão, cadência, munição, dano e morte;
- pontuação derivada exclusivamente das mortes calculadas pelo servidor;
- encerramento da sessão e emissão de um resultado assinado/registrado pelo servidor.

O cliente deve enviar **comandos de intenção** (mover, mirar, disparar), nunca `kills`, `xp`, moedas, colocação no ranking ou prêmios. O servidor não deve confiar no host PeerJS; o modo competitivo deverá migrar para salas hospedadas pelo servidor. PeerJS poderá permanecer apenas como modo casual sem recompensas competitivas, se desejado.

## Fluxo de dados proposto

1. Cliente autentica com Firebase Auth e apresenta o ID token ao servidor de partidas.
2. Servidor valida token, UID, sala, limites e estado da sessão.
3. Servidor simula/valida a partida e calcula mortes e resultado.
4. Ao encerrar, servidor grava um evento imutável de sessão e atualiza perfil/ranking com transação idempotente. Uma chave única por sessão impede repetição.
5. A concessão mensal lê apenas resultados autoritativos, usa o mês de `America/Fortaleza`, e grava prêmios permanentes com IDs determinísticos e transação.
6. Cliente apenas lê ranking/inventário e solicita ações permitidas; regras Firestore bloqueiam escrita direta de pontuação e inventário.

## Etapas de implementação

- [ ] Definir protocolo versionado de comandos e snapshots, limites de frequência e reconexão.
- [ ] Extrair a simulação atual para um módulo JavaScript/TypeScript sem DOM, relógio ou aleatoriedade não controlados, com testes determinísticos.
- [ ] Implementar servidor de salas e simulação autoritativa; adicionar testes de cadência, munição, colisão, linha de visão, mortes e concorrência.
- [ ] Adaptar cliente e multiplayer para WebSocket autoritativo; manter a rota `/teste/` isolada e sem bônus de produção.
- [ ] Implementar persistência idempotente de resultados e integração com ranking.
- [ ] Implementar fechamento mensal agendado e concessão idempotente de itens permanentes.
- [ ] Executar testes de ponta a ponta em projeto Firebase de teste separado, inclusive troca de aparelho, reconexão, replay e tentativas de falsificação.
- [ ] Só depois revisar regras finais e planejar publicação. Não implantar regras nem funções no projeto atual nesta etapa.

## Escopo desta mudança

Este documento registra o diagnóstico e a arquitetura; não adiciona endpoints falsamente autoritativos, não conecta projetos Firebase, não implanta funções/regras e não altera a branch `main` ou o site público.
