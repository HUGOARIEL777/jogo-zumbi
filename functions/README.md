# Núcleo backend do Noite Sombria

Este diretório contém lógica pura e testes automatizados para o fechamento mensal, validação inicial do protocolo de partidas e preparação dos prêmios. **Ainda não contém um servidor de partidas implantável nem uma Cloud Function pronta para produção.**

## Validar

Na pasta `functions/`:

```sh
npm test
```

## Protocolo de partidas — etapa atual

- `src/protocol.js` valida o envelope v1, tipos de mensagem, campos permitidos e limites básicos dos comandos de entrada.
- `SequenceGuard` rejeita sequência repetida ou fora de ordem por conexão.
- `test/protocol.test.js` cobre mensagens válidas, campos autoritativos proibidos, valores fora dos limites e replay.

**Limite:** esse validador não autentica Firebase ID tokens, não mantém estado de partida, não simula zumbis e não calcula abates. É apenas a primeira camada de validação; não deve ser exposto como servidor de jogo.

## Limite de segurança obrigatório

O navegador atualmente simula a partida e contabiliza abates. Uma transação Firestore e um campo enviado pelo cliente não provam que os abates aconteceram. Portanto:

- Não passar o ranking atual do navegador para `buildMonthlyAwards`.
- O argumento `source: 'authoritative'` é uma trava de programação, não uma autenticação; só a camada de servidor pode decidir fornecê-lo após validar eventos de partida confiáveis.
- Antes de conceder itens, implementar autenticação de conexões, simulação/validação autoritativa, persistência idempotente, fechamento mensal agendado e regras Firestore que impeçam o cliente de escrever ranking e inventário.
- Os IDs determinísticos dos prêmios permitem que a futura gravação use criação idempotente por mês/UID/item. A gravação real ainda não foi implementada.

O fuso mensal é `America/Fortaleza`. O desempate nesta primeira versão é por UID em ordem lexicográfica; essa regra precisa ser aceita antes de ser usada num ranking público competitivo.

## Regras Firestore preparadas para revisão (não implantar ainda)

O arquivo `../firestore.rules` foi adicionado à branch como proposta restritiva:
- leitura de ranking liberada e escrita do cliente bloqueada;
- contagem de abates e sessões protegidas contra gravação pelo navegador;
- inventário permanente legível pelo próprio UID, com concessão exclusiva pelo backend;
- amizades limitadas aos dois participantes e validadas pelos IDs reservados;
- coleções públicas e `-teste` separadas.

**Não publicar essas regras no Firebase atual ainda.** O cliente ainda executa transações de pontuação diretamente no Firestore. Aplicar as regras antes de migrar esse fluxo fará a sincronização de abates falhar.

## Publicação no servidor de teste

A rota publicada `/teste/` ainda aponta para a cópia antiga de `teste/index.html`. A página de integração está na raiz da branch de revisão e não foi implantada na rota de teste. Não copiar essa página para o site de teste até adaptar a persistência ao backend e confirmar um projeto Firebase de teste isolado: hoje o HTML aponta para o projeto Firebase existente, compartilhado pela versão pública.
