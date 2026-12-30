# Próxima etapa do backend autoritativo

## Estado verificado em 2026-12-29

A branch `integracao-publico-review` contém:
- Fechamento mensal agendado em `functions/src/index.js`.
- Cálculo de mês e ordenação por abates em `functions/src/monthly-close.js`.
- Catálogo de prêmios e IDs determinísticos em `functions/src/monthly-rewards.js`.
- Regras que impedem o cliente de escrever `kills`, estatísticas mensais, ranking e inventário.
- Validação do envelope de mensagens do cliente em `functions/src/protocol.js`.

O workflow de validação de páginas associado ao commit atual terminou com sucesso. Isso não equivale a teste de integração do Firebase nem a implantação de Cloud Functions.

## Bloqueio funcional

A coleção `estatisticas-mensais/{AAAA-MM}/jogadores/{uid}` é lida pelo fechamento mensal, mas não existe ainda um motor de jogo servidor que produza esses documentos a partir de partidas verificadas. O validador de protocolo apenas rejeita campos privilegiados enviados pelo navegador; ele não simula o jogo, não valida colisões/dano e não confirma abates.

**Não criar uma callable que aceite `kills` ou totais enviados pelo navegador.** Isso permitiria fraude no ranking e distribuição indevida de prêmios.

## Implementação necessária antes da premiação real

1. Hospedar um processo de partida autoritativo (servidor dedicado ou arquitetura equivalente) que controle estado, posição, vida dos zumbis, dano e morte.
2. Autenticar cada jogador e vincular a conexão ao UID verificado.
3. Validar entradas, limites físicos, cadência, alcance e sequência no servidor.
4. Ao confirmar a morte de um zumbi, incrementar a estatística mensal do UID no Firestore usando transação/contador protegido pelo backend.
5. Garantir idempotência por identificador único de morte/evento, para reconexões e reenvios não duplicarem abates.
6. Executar testes de integração com o Firebase Emulator: evento válido, evento repetido, UID não autenticado, mensagem adulterada, reconexão e concorrência.
7. Só então habilitar o agendador de fechamento mensal e testar a concessão permanente dos itens.

## Critérios de aceite

- O navegador nunca escreve abates, ranking ou inventário.
- Uma morte confirmada conta exatamente uma vez.
- Trocar de aparelho ou reconectar não zera o total mensal.
- O fechamento só premia estatísticas gravadas pelo servidor.
- Reexecutar o fechamento não duplica itens permanentes.
- O ambiente de teste usa exclusivamente o projeto Firebase `noite-sombria-teste-2026`.

## Segurança operacional

Não implantar regras ou funções no projeto público durante a validação. A implantação de teste deve usar explicitamente o project ID `noite-sombria-teste-2026` e credenciais restritas a esse projeto.
