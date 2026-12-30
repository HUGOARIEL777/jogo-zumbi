# Agendador de partidas com lease

O módulo `src/match-lease-scheduler.js` coordena ticks entre workers usando
`createFirestoreMatchLease`.

Para cada sala ativa, o agendador:
1. tenta adquirir a lease da sala;
2. ignora a sala se outro worker ainda detém a lease;
3. executa um único `engine.step` enquanto detém a lease;
4. tenta liberar a lease em `finally`, inclusive quando o tick falha.

A lease é curta e por tick. Isso reduz a possibilidade de dois workers
avançarem a mesma sala simultaneamente, mas não substitui persistência
autoritativa nem recuperação de estado.

**Limitação importante:** `firestore-match-store` ainda protege mutações por
`expectedVersion`, mas não recebe nem valida `fencingToken`. Portanto este
agendador não deve ser tratado como garantia contra um worker antigo que
continue executando após perder a lease. Antes de habilitar múltiplos workers
em produção, a camada de escrita precisa validar atomicamente o fencing token
junto com a versão do estado. O módulo também não faz deploy nem altera o
Firebase público.
