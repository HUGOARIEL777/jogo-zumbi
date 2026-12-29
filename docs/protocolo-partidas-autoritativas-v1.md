# Protocolo de partidas autoritativas — versão 1 (proposta)

Este documento especifica a próxima camada de rede. É um contrato de implementação, não um servidor já implantado. Nenhuma mensagem do navegador pode definir pontuação, moedas, mortes, inventário ou resultado final.

## 1. Transporte e identidade

- Transporte: WebSocket seguro (WSS) em serviço separado do site estático.
- Antes de abrir uma sala, o cliente envia um Firebase ID token no handshake ou em uma mensagem inicial limitada.
- O servidor valida assinatura, emissor, audiência, expiração e UID com Firebase Admin SDK. Nunca aceitar UID informado no corpo como identidade.
- Cada conexão recebe um `connectionId` aleatório gerado no servidor e vinculada a um único UID e a uma sessão de partida.
- Uma conta não pode assumir a sessão de outro UID. Política de múltiplas conexões por conta deve ser aplicada no servidor.

## 2. Mensagens cliente → servidor

Todas as mensagens incluem `protocol: 1`, `matchId`, `seq` (inteiro crescente por conexão) e `type`. O servidor rejeita payloads acima do limite, tipos desconhecidos, sequência repetida/antiga e mensagens fora do estado atual.

- `join`: solicita entrada; não escolhe UID, kills ou recompensas.
- `input`: comandos de intenção como direção, mira e botão de disparo; não contém posição final, dano, morte, munição restante ou pontuação.
- `ping`: apenas medição de latência.
- `leave`: encerra voluntariamente a participação.

O servidor valida esquema, valores finitos, limites de velocidade/aceleração, frequência de disparo, munição, cooldown, linha de visão, alcance e estado da partida. Inputs são limitados por taxa e processados em ticks do servidor.

## 3. Mensagens servidor → cliente

- `welcome`: versão do protocolo, connectionId, matchId e tick inicial.
- `snapshot`: estado replicado calculado pelo servidor (jogadores, zumbis, ondas e estado público).
- `event`: eventos confirmados pelo servidor, como zumbi eliminado ou jogador incapacitado.
- `matchEnded`: resultado final e identificador opaco da sessão persistida.

Snapshots e eventos incluem `serverTick`; o cliente pode interpolar visualmente, mas não pode transformar previsão local em resultado persistido.

## 4. Máquina de estados da partida

`waiting → running → ending → completed` (ou `aborted`).

- Só o servidor inicia, pausa, encerra ou aborta a partida.
- Cada zumbi recebe ID gerado pelo servidor; dano e morte são calculados no servidor.
- Um zumbi só pode gerar um evento de morte e uma contribuição de pontuação.
- Reconexão só reassocia a sessão autenticada ao estado existente; nunca cria novamente recompensas já confirmadas.
- Em timeout/desconexão, aplicar período de reconexão definido no servidor; depois, marcar saída/abandono conforme política da partida.

## 5. Persistência e idempotência

Ao concluir, o servidor gera `sessionId` aleatório e grava, usando Admin SDK e transação:
- resultado imutável da sessão, UID, versão do servidor, horários, kills calculados e estado de conclusão;
- incremento mensal do jogador no documento `ranking-mensal-AAAA-MM/{uid}`;
- incremento do total de abates, se a economia do jogo exigir.

A transação verifica que `sessionId` ainda não foi processado. Repetir a mesma finalização retorna o resultado anterior sem incrementar novamente. Clientes não têm permissão para criar/alterar esses documentos.

## 6. Segurança operacional

- Segredos e credenciais só no ambiente de servidor; nunca no HTML ou repositório.
- Limites por IP, UID, sala e conexão; validação estrita de schema e tamanho.
- Logs estruturados sem tokens, dados pessoais desnecessários ou conteúdo de autenticação.
- Métricas para desconexões, inputs rejeitados, latência, sessões abortadas e falhas de persistência.
- Não conceder moedas ou prêmios a partir de sessões abortadas ou sem resultado confirmado.
- Usar projeto Firebase de teste separado, conta de serviço de menor privilégio e dados fictícios nos testes.

## 7. Critérios mínimos de aceite

1. Mensagem contendo `kills`, `coins`, `damage`, `position` ou `reward` enviada pelo cliente é rejeitada.
2. Repetir um `seq`, evento de morte ou finalização não duplica abates.
3. Um zumbi morto não pode ser contado por dois jogadores ou em dois ticks.
4. Cadência, munição, alcance e movimento fora dos limites são rejeitados pelo servidor.
5. Reconectar ou trocar de aparelho preserva somente o resultado já persistido para o UID autenticado.
6. Uma partida abortada não entra no ranking.
7. A virada do mês usa `America/Fortaleza`; a sessão é atribuída ao mês de conclusão confirmado pelo servidor, com política de encerramento documentada.
8. Testes de integração executam contra emulador/projeto de teste; nenhum deploy no projeto público faz parte desta etapa.

## 8. Decisões pendentes antes do desenvolvimento

- Limites numéricos de velocidade, cadência, alcance e frequência de mensagens devem ser extraídos das regras reais do jogo e calibrados em teste; não inventar valores aqui.
- Definir se partidas casuais PeerJS continuam sem ranking e recompensas competitivas.
- Definir política de desempate mensal e tratamento de partidas iniciadas antes e concluídas depois da meia-noite local.
- Confirmar o runtime e região do serviço após medir latência dos jogadores.

