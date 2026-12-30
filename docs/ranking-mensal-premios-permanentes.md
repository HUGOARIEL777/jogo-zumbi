# Ranking mensal e prêmios permanentes — implementação pendente de backend

## Comportamento esperado

- O mês é calculado com o fuso `America/Fortaleza` (UTC−3).
- Cada mês usa uma coleção própria: `ranking-mensal-AAAA-MM` (e `-teste` na rota de teste).
- O ranking do mês recebe somente deltas de abates de novas sessões; o total histórico `perfis/{uid}.kills` não deve ser copiado para o placar mensal.
- Rankings de meses anteriores permanecem armazenados.
- Prêmios não pertencem à coleção mensal: são itens permanentes vinculados ao UID.

## Alteração já preparada no cliente

A atualização de uma sessão de abates usa uma transação Firestore que:
1. Lê o perfil, o documento da sessão e o documento do ranking mensal.
2. Calcula `delta = max(total da sessão enviado, total já salvo) - total já salvo`.
3. Se `delta > 0`, atualiza a sessão e o total histórico, e incrementa o placar mensal pelo mesmo delta.
4. Se a sessão for repetida ou reenviada, `delta = 0` e não há nova recompensa/contagem.

O salvamento geral do perfil não deve escrever `perfil.kills` no ranking mensal, pois esse campo é histórico.

## Bloqueio de segurança antes da publicação

O jogo atualmente roda a simulação e contabiliza abates no navegador. Portanto, um cliente modificado pode falsificar os abates e gravar um placar maior. A transação evita duplicação acidental, mas **não prova que os zumbis foram derrotados**.

Para um ranking competitivo confiável, a validação de pontuação deve migrar para um backend confiável (Cloud Functions/servidor autoritativo). Uma Cloud Function agendada também deverá fechar o mês e conceder os prêmios. Não habilitar escrita pública irrestrita em `ranking-mensal-*`.

## Modelo sugerido para inventário permanente

`inventarios-premios/{uid}/itens/{premioId}`

Campos sugeridos:
- `tipo`: `icone` ou `skin`
- `codigo`: identificador imutável do item
- `origemMes`: `AAAA-MM`
- `posicao`: 1, 2 ou 3
- `concedidoEm`: timestamp do servidor

O jogador pode ler o próprio inventário. Somente backend privilegiado pode conceder itens. A remoção/expiração não deve ocorrer na virada mensal. A concessão deve ser idempotente por combinação de mês, UID e prêmio.

## Premiação

- TOP 1: ícone dourado LENDÁRIO + skin lendária de arma.
- TOP 2: ícone prata.
- TOP 3: ícone bronze.
- Todos os itens são permanentes e vinculados ao UID da conta, não ao aparelho.
