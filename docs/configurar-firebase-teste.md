# Configurar e validar o Firebase exclusivo do servidor de teste

## Estado confirmado na branch de integração

A página `teste/index.html` já contém a configuração Web do projeto de teste:

- Projeto de teste: `noite-sombria-teste-2026`
- Projeto público: `noite-sombria-63714`
- O código da página de teste inicializa o projeto `noite-sombria-teste-2026` e interrompe a execução se detectar o ID público.
- O script `scripts/check-environment-isolation.js` compara os dois projectIds.

Isso confirma a separação configurada no código-fonte. **Não confirma que Authentication e Firestore já foram ativados no Console, nem que o site publicado já recebeu esta versão.**

## Configuração manual no Console Firebase

Abra https://console.firebase.google.com/ e selecione o projeto **noite-sombria-teste-2026**.

1. Em **Authentication > Sign-in method**, habilite o provedor **Google**.
2. Em **Authentication > Settings > Authorized domains**, confirme que `hugoariel777.github.io` está autorizado.
3. Em **Firestore Database**, crie o banco de dados em modo de produção, escolhendo a região adequada ao projeto.
4. Não cole regras abertas como `allow read, write: if true`.
5. Não altere nem exclua o projeto público `noite-sombria-63714`.

A configuração Web já foi inserida na página de teste. Não é necessário enviar novamente a apiKey. Não envie senha, chave privada nem arquivo JSON de service account.

## Incompatibilidades que precisam ser resolvidas antes de implantar as regras

A revisão do código atual encontrou dois bloqueios funcionais:

1. O cliente ainda salva o objeto completo do perfil, incluindo `kills`, e grava diretamente em `ranking-teste`. As regras preparadas bloqueiam escrita de abates pelo cliente e só liberam leitura em coleções com nome `ranking-mensal-AAAA-MM` (com sufixo opcional `-teste`). Portanto, o fluxo atual de perfil/ranking não é compatível com as regras novas.
2. A concessão segura de abates, moedas por marcos e prêmios permanentes exige backend confiável (Cloud Functions/Admin SDK) e validação de partidas. O pacote atual `functions/` ainda se descreve como núcleo de testes, não como servidor implantável.

**Não implante `firestore.rules` ainda**, nem no projeto novo, até corrigirmos e testarmos o fluxo do cliente e implementarmos a gravação autoritativa. Aplicar as regras agora pode fazer login/perfil/ranking falharem.

## Próximas etapas técnicas

1. Migrar o salvamento do perfil para campos não competitivos, sem enviar `kills` do navegador.
2. Migrar a leitura do ranking para a coleção mensal correta e remover a escrita direta pelo cliente.
3. Implementar a função backend que valida o resultado de partida, atualiza kills e concede cada marco de 100 abates uma única vez, com transação idempotente.
4. Implementar a concessão permanente de itens de TOP 1, TOP 2 e TOP 3 no inventário do jogador.
5. Testar regras e funções no Firebase Emulator.
6. Configurar segredos/credenciais de deploy somente no ambiente de teste e publicar exclusivamente a pasta `/teste/`.
7. Fazer teste manual de login Google, perfil, amizades, ranking mensal e inventário no site publicado.

## Segurança e publicação

- Nunca implantar regras ou funções no projeto `noite-sombria-63714` durante esta fase.
- Não mesclar a integração na branch que publica a raiz do GitHub Pages.
- O GitHub Pages não atualiza automaticamente com commits feitos apenas na branch de revisão.
- Considerar o servidor de teste pronto somente após CI, Emulator e testes manuais no endereço publicado.
