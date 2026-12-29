# Ingestão de abates assinados pelo servidor de partida

## O que esta etapa implementa

A Cloud Function HTTP `recordVerifiedKill` recebe somente eventos assinados por um processo de jogo confiável. Ela:
- aceita apenas POST e um esquema fechado de cinco campos;
- valida assinatura HMAC-SHA256 com segredo de servidor (mínimo 32 caracteres);
- rejeita eventos com timestamp fora de 60 segundos;
- deriva o mês em `America/Fortaleza`;
- exige que `partidas-autoritativas/{matchId}` exista, esteja com `status: running` e contenha o UID autenticado em `playerUids`;
- grava o evento em `eventos-abates-verificados/{matchId}_{eventId}` e incrementa `estatisticas-mensais/{AAAA-MM}/jogadores/{uid}.kills` na mesma transação;
- trata reenvio do mesmo eventId como duplicata, sem somar outro abate.

## Contrato mínimo da partida

Antes de aceitar abates, o backend confiável que inicia a partida deve criar `partidas-autoritativas/{matchId}` com `status: running` e `playerUids: [uid, ...]`. O cliente não recebe permissão para criar ou editar essa coleção. O backend deve mudar o estado para `completed` ou `aborted` ao encerrar a sessão. A ingestão rejeita partidas inexistentes, encerradas ou UIDs que não pertençam à partida. O ID do evento é composto com o ID da partida para impedir colisões entre partidas distintas.

Essa verificação é uma barreira adicional, não substitui a simulação autoritativa: somente o servidor de jogo pode assinar o evento após calcular dano e confirmar a morte.

## Configuração do segredo

No projeto Firebase de teste, configure o segredo antes de implantar:

```sh
firebase use noite-sombria-teste-2026
firebase functions:secrets:set GAME_SERVER_HMAC_SECRET
```

Use um segredo aleatório com pelo menos 32 caracteres. Não o coloque no HTML, GitHub, chat ou aplicativo cliente. O processo de partida confiável deve manter o mesmo segredo em armazenamento seguro e assinar a string UTF-8:

```
uid\nmatchId\neventId\ntimestamp\nzombieType
```

O header HTTP é `x-game-signature`, com o HMAC em hexadecimal minúsculo.

## Limitação crítica

Esta Function **não transforma PeerJS/browser em autoridade**. A versão atual do jogo executa simulação e mortes no navegador/host PeerJS. Nenhum navegador deve conhecer o segredo HMAC. Até existir um servidor dedicado que simule e confirme vida, dano, posição, cadência e morte do zumbi, não há origem confiável para emitir os eventos. Portanto, não conectar o navegador diretamente a esta Function nem criar assinatura no frontend.

## Testes

```sh
cd functions
npm test
```

Os testes cobrem assinatura válida/adulterada, replay temporal, campos extras e virada de mês. Testes de transação no Firebase Emulator ainda precisam ser adicionados antes de produção.

## Implantação

Somente no projeto isolado de teste, após configurar o segredo e integrar um servidor de partida autoritativo:

```sh
firebase deploy --only functions:recordVerifiedKill --project noite-sombria-teste-2026
```

Não implantar no projeto público nesta etapa.
