# Aplicar com segurança a configuração Firebase de teste

O script `scripts/configure-test-firebase.js` automatiza a troca do projeto **somente** em `teste/index.html`. Ele recusa configuração incompleta, projeto igual ao público e páginas com inicialização ausente/duplicada.

## Quando o proprietário criar o projeto Firebase de teste

1. Baixe a configuração Web do aplicativo registrado no projeto novo.
2. Crie localmente `firebase-test-config.json` (não precisa enviar credenciais privadas; esta é a configuração Web pública do app):
```json
{
  "apiKey": "SUA_API_KEY_WEB",
  "authDomain": "SEU_PROJETO.firebaseapp.com",
  "projectId": "ID_DO_PROJETO_DE_TESTE",
  "storageBucket": "SEU_PROJETO.firebasestorage.app",
  "messagingSenderId": "SEU_SENDER_ID",
  "appId": "SEU_APP_ID"
}
```
3. Na raiz do repositório, execute:
```sh
node scripts/configure-test-firebase.js ./firebase-test-config.json --apply
node scripts/check-environment-isolation.js
npm test --prefix functions
```
4. Confira o diff: a única página alterada pela configuração deve ser `teste/index.html`. Não altere `index.html` público.
5. Só depois de os testes passarem, preparar a publicação isolada da rota de teste.

O script não cria o projeto no Console Firebase, não ativa Authentication/Firestore e não faz deploy. Essas ações exigem o proprietário no Console. Não envie senha, chave privada ou JSON de service account.
