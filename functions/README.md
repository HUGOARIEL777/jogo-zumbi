# Núcleo backend do Noite Sombria

Este diretório contém lógica pura e testes automatizados para o fechamento mensal e a preparação dos prêmios. **Ainda não contém uma Cloud Function implantável e não deve ser implantado.**

## Validar

Na pasta `functions/`:

```sh
npm test
```

## Limite de segurança obrigatório

O navegador atualmente simula a partida e contabiliza abates. Uma transação Firestore e um campo enviado pelo cliente não provam que os abates aconteceram. Portanto:

- Não passar o ranking atual do navegador para `buildMonthlyAwards`.
- O argumento `source: 'authoritative'` é uma trava de programação, não uma autenticação; só a camada de servidor pode decidir fornecê-lo após validar eventos de partida confiáveis.
- Antes de conceder itens, implementar ingestão de partidas validada no servidor, fechamento mensal agendado, gravação transacional e regras Firestore que impeçam o cliente de escrever ranking e inventário.
- Os IDs determinísticos dos prêmios permitem que a futura gravação use criação idempotente por mês/UID/item. A gravação real ainda não foi implementada.

O fuso mensal é `America/Fortaleza`. O desempate nesta primeira versão é por UID em ordem lexicográfica; essa regra precisa ser aceita antes de ser usada num ranking público competitivo.
