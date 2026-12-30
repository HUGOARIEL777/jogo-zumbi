# Persistência segura de partidas com fencing tokens

## Objetivo

Impedir que um worker antigo grave snapshots depois de perder a lease de uma partida. A lease isoladamente não basta: toda gravação de estado precisa validar o proprietário e o fencing token dentro da mesma transação Firestore.

## Documento de controle

Use um documento por partida em `matchLeases/{matchId}`:

- `ownerId`: identificador único da instância que adquiriu a lease.
- `fencingToken`: inteiro monotônico, incrementado em cada nova aquisição após expiração.
- `expiresAt`: timestamp de expiração.
- `updatedAt`: timestamp do servidor.

O estado persistido fica em `matches/{matchId}` e inclui `fencingToken`, `version` e `snapshot`.

## Regras obrigatórias para aquisição

1. Executar transação Firestore.
2. Ler a lease atual.
3. Se estiver válida e pertencer a outro owner, recusar.
4. Se estiver expirada, incrementar o token anterior (iniciar em 1).
5. Gravar owner, token e nova expiração na mesma transação.
6. Retornar o token concedido; nunca aceitar token informado pelo cliente.

## Regras obrigatórias para renovação

A renovação só pode ocorrer se, dentro da transação, ownerId e fencingToken coincidirem com os valores mantidos pelo worker e a lease ainda não tiver expirado. Caso contrário, o worker perde imediatamente o direito de avançar ou persistir a partida.

## Gravação protegida de snapshot

Toda gravação deve ser uma única transação:

1. Ler `matchLeases/{matchId}` e `matches/{matchId}`.
2. Confirmar `ownerId`, `fencingToken` e `expiresAt > now`.
3. Confirmar que o token do snapshot é o token atual.
4. Confirmar `expectedVersion === storedVersion`.
5. Gravar snapshot com `version = storedVersion + 1` e o token atual.

Se qualquer condição falhar, abortar sem alterar o documento. Um worker antigo nunca pode sobrescrever o estado de um worker novo, mesmo que ainda esteja executando um tick em memória.

## Liberação

A liberação deve usar transação e só limpar a lease quando ownerId e fencingToken ainda coincidirem. Nunca apagar/incrementar o documento da lease na liberação: manter o último fencingToken para que ele continue monotônico.

## Recuperação

Na inicialização, o worker deve adquirir a lease antes de carregar e avançar a partida. Deve ler o snapshot persistido, validar schema e versão, restaurar o estado e só então iniciar o scheduler. Se não conseguir adquirir a lease, não deve iniciar ticks para aquela partida.

## Idempotência de abates e recompensas

O evento de abate deve ser persistido numa transação junto com a atualização do contador mensal e dos marcos de moedas. Use ID determinístico por partida e zumbi; se o evento já existir, retornar resultado idempotente sem incrementar kills nem moedas. Nunca confiar em kills, dano ou recompensa enviados pelo cliente.

## Falhas e testes de aceitação

- Worker A obtém token 7; lease expira; worker B obtém token 8; gravação de A com token 7 deve falhar.
- Duas gravações com a mesma expectedVersion: apenas uma pode vencer.
- Liberação de A após B obter token 8 não pode limpar a lease de B.
- Renovação com token antigo deve falhar.
- Reinício do processo deve recuperar snapshot e versão antes de iniciar ticks.
- Repetir o mesmo evento de abate não pode duplicar ranking nem moedas.
- Falha de validação deve deixar lease, snapshot, kills e moedas inalterados.

## Estado da integração

Este documento especifica o contrato de segurança. Não significa que o backend, o scheduler ou o Firestore já estejam conectados. Antes de habilitar partidas competitivas, implementar o contrato em transações reais e executar os testes de concorrência no emulador Firebase.
