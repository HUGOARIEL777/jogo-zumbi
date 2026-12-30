# Lease distribuído para workers de partidas

O módulo `src/firestore-match-lease.js` implementa uma concessão temporária por partida,
armazenada em `partidas-autoritativas-leases/{matchId}`.

## Protocolo

1. Um worker gera um `ownerId` aleatório e chama `acquire(matchId, ownerId)`.
2. Se outro worker possuir uma concessão ainda válida, a aquisição retorna
   `acquired: false`.
3. O proprietário renova periodicamente com `renew(matchId, ownerId, fencingToken)`.
4. Se a concessão expirar e outro worker assumir, o `fencingToken` aumenta.
5. O worker antigo não consegue renovar nem liberar a concessão nova.

## Regras obrigatórias de integração

- O worker só processa ticks enquanto possui lease válida.
- O worker deve parar imediatamente ao falhar uma renovação.
- Toda mutação do estado deve continuar usando a versão esperada do
  `firestore-match-store`; a lease não substitui controle otimista de versão.
- Antes de gravar estado, o adaptador de persistência deve verificar que o
  fencing token ainda corresponde ao proprietário atual. Não aceite gravações
  atrasadas de um worker cujo lease foi substituído.
- Use um `ownerId` imprevisível por processo; não use UID de jogador.
- A concessão não restaura estado nem torna o motor multi-instância pronto por si só.

## Limitações atuais

Este módulo é uma primitiva de coordenação. Ele ainda não está conectado ao
agendador, ao WebSocket nem ao ciclo de vida do motor. A recuperação de estado
continua dependendo da integração do codec com o store e da implementação do
host persistente. Não implante como sistema de partidas pronto sem essa etapa e
testes de integração contra Firestore Emulator.
