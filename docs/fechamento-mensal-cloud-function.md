# Fechamento mensal e prêmios permanentes

## Implementado nesta etapa

- Cloud Function agendada para 00:05 do dia 1, no fuso `America/Fortaleza`.
- A função fecha o mês anterior e lê exclusivamente `estatisticas-mensais/{AAAA-MM}/jogadores`.
- Publica a classificação mensal completa em `ranking-mensal-AAAA-MM`.
- Concede ao TOP 1 o ícone dourado, a skin lendária e a skin de arma lendária; TOP 2 recebe o ícone prata; TOP 3 recebe o ícone bronze.
- Os itens são gravados em `inventarios-premios/{uid}/itens/{codigo}`, com IDs determinísticos e transação que não sobrescreve um item já existente. Assim, os prêmios permanecem entre meses, saídas e trocas de aparelho.
- O fechamento pode ser reexecutado: a classificação é determinística e os itens já concedidos não são duplicados.

## Bloqueio de segurança que permanece

A função **não** lê `kills` do perfil do navegador. A fonte `estatisticas-mensais` deve ser escrita somente por um backend confiável. As regras Firestore não concedem escrita dessa coleção ao cliente (negação padrão).

O jogo atual ainda simula zumbis e contabiliza abates no navegador/host PeerJS. Portanto, esta etapa não cria abates verificados nem habilita premiações competitivas reais. Falta implementar e validar o motor autoritativo de partidas, que autentique jogadores, processe entradas e grave estatísticas nessa coleção por Admin SDK.

## Implantação

Esta branch configura o código de Cloud Functions, mas não executa deploy. Antes de implantar:
1. Criar/confirmar o projeto Firebase de teste separado.
2. Ativar faturamento/plano compatível com Cloud Functions e configurar região/permissões.
3. Implementar o produtor autoritativo de `estatisticas-mensais`.
4. Rodar testes unitários e Emulator, revisar regras e executar testes de integração.
5. Implantar primeiro somente no projeto de teste.

Não implantar no projeto público nesta etapa.
