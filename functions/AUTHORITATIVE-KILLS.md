# Contagem autoritativa de abates — plano de implementação

## Estado atual (não habilitar premiação competitiva)

O jogo em `teste/index.html` usa PeerJS/WebRTC com um jogador atuando como host. O host executa `damage()`, remove zumbis e atualiza os contadores locais. Clientes convidados enviam mensagens `hit` com identificador do zumbi e dano calculado no navegador; o host aplica esse dano. Posições e estado dos jogadores também chegam por mensagens do cliente.

Isso não é uma autoridade confiável para ranking: o host é um navegador controlado por um jogador, e um cliente convidado pode falsificar mensagens de acerto. Validar somente o formato, limitar o dano ou exigir sequência não prova que um tiro realmente atingiu um zumbi. Não usar esses eventos para alimentar `estatisticas-mensais`, moedas por marcos ou prêmios permanentes.

As regras Firestore já negam escrita direta do cliente em `estatisticas-mensais`, `ranking-mensal-*`, `inventarios-premios` e `perfis/*/sessoesAbates`. Manter essas restrições.

## Arquitetura necessária antes de ativar kills competitivos

1. Substituir a autoridade PeerJS do host por um processo de jogo executado em infraestrutura controlada pelo servidor (por exemplo, serviço WebSocket no Cloud Run).
2. Autenticar cada conexão com Firebase Auth; o servidor deve derivar UID do token verificado, nunca aceitar UID enviado no payload.
3. O servidor deve criar e encerrar partidas, atribuir IDs de sessão imprevisíveis, manter estado de jogadores/zumbis, mapa, ondas, vida, munição, cadência, colisões e linha de visão.
4. Clientes enviam somente comandos de entrada (movimento, mira e disparo). Nunca enviam dano, kills, posição final, saldo, XP, resultado ou recompensa.
5. O servidor simula disparos e colisões, calcula dano e atribui o abate. Aplicar limites de velocidade, cadência, alcance, número de entidades, tamanho de mensagem, frequência de comandos e duração da partida.
6. Persistir eventos de abate com ID idempotente e UID autenticado em transações no Firestore. Atualizar estatística mensal e marcos de moedas na mesma transação ou por uma fila idempotente.
7. Fechar partidas no servidor; somente sessões finalizadas e verificadas podem contribuir para o ranking mensal. O fechamento mensal deve continuar bloqueado quando não houver estatísticas.
8. Cobrir autenticação, replay, duplicidade, desconexão, reconexão, partidas simultâneas, limites físicos e tentativas de forjar eventos com testes automatizados e testes de integração no emulador.

## Critério de liberação

Não ativar ranking competitivo, recompensas por kills ou premiações mensais no jogo público enquanto os passos acima não estiverem implementados, implantados e testados. A infraestrutura de teste deve usar exclusivamente o projeto Firebase `noite-sombria-teste-2026`; não copiar sua configuração para o jogo público.

## Por que não aceitar um callable simples

Uma Cloud Function que receba `{ kills: 100 }` ou mesmo uma lista de supostos acertos apenas transfere a falsificação para uma chamada HTTPS. Sem simulação do estado da partida no servidor, nonce, sequência ou assinatura não tornam o resultado verdadeiro. A implementação deve começar pela autoridade de jogo, não por um endpoint que aceite pontuação declarada pelo cliente.
