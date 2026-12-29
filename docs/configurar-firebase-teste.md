# Configurar o Firebase exclusivo do servidor de teste

## Estado atual confirmado

Na branch `integracao-publico-review`, tanto `index.html` quanto `teste/index.html` inicializam o projeto `noite-sombria-63714`. O sufixo `-teste` nas coleções não isola Authentication, regras, cotas nem o banco.

**Não publique regras nem funções no projeto atual.** A página pública e a de teste ainda compartilham o mesmo Firebase.

## Ação necessária no Console Firebase

Esta etapa exige acesso do proprietário ao Console Firebase; não pode ser concluída apenas por uma alteração no GitHub.

1. Abra https://console.firebase.google.com/ e crie um projeto separado, por exemplo `noite-sombria-teste`.
2. Nesse projeto novo, adicione um aplicativo Web chamado `Noite Sombria - Teste`.
3. Ative Authentication > Sign-in method > Google.
4. Crie o banco Firestore em modo de produção (não use regras abertas).
5. Em Authentication > Settings > Authorized domains, adicione `hugoariel777.github.io`.
6. Copie a configuração Web do aplicativo novo. Ela contém `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId` e `appId`.

A configuração Web é identificador público do aplicativo, não uma senha. Nunca envie credenciais de conta, chave privada de service account ou arquivo JSON de service account.

## O que falta para terminar a separação

Depois de criar o projeto, precisamos substituir **somente** o objeto passado a `firebase.initializeApp(...)` em `teste/index.html` pelos valores do aplicativo novo. Não altere a configuração de `index.html`.

Em seguida:
- executar `node scripts/check-environment-isolation.js` e confirmar dois projectIds diferentes;
- rodar os testes das regras com Firebase Emulator;
- aplicar `firestore.rules` apenas ao projeto novo;
- validar login Google, criação/leitura de perfil, pedidos de amizade, ranking e leitura do inventário no endereço de teste;
- manter a publicação do site de teste separada da publicação da raiz.

## Bloqueios que permanecem

- Não mesclar o PR para a branch que publica o site público.
- Não implantar regras nem Cloud Functions em `noite-sombria-63714`.
- Não afirmar que o site de teste está isolado até o script de isolamento passar e os fluxos acima serem testados.
- O GitHub Pages só exibirá a versão nova quando o método de publicação da pasta `/teste/` executar a partir da branch configurada para Pages. Uma alteração na branch de revisão não atualiza automaticamente o site publicado.

## Próximo passo objetivo

O proprietário cria o projeto Firebase separado e fornece **somente a configuração Web desse aplicativo de teste** (os seis campos listados acima). Com isso, podemos configurar `teste/index.html`, validar o isolamento e então publicar exclusivamente a pasta de teste.
