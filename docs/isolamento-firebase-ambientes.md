# Isolamento obrigatório do ambiente de teste

## Diagnóstico confirmado em 29/12/2026

As páginas `index.html` e `teste/index.html` inicializam o mesmo projeto Firebase:

- Projeto atual em ambas: `noite-sombria-63714`.
- A página de teste acrescenta `-teste` a parte dos nomes das coleções.
- O sufixo separa documentos por convenção, mas **não separa credenciais, regras, cotas, autenticação nem o banco**.
- Portanto, publicar novas regras no projeto atual pode afetar o jogo público mesmo que a página esteja em `/teste/`.

## Bloqueio automatizado

O script `scripts/check-environment-isolation.js` compara os `projectId` das duas páginas e encerra com erro se forem iguais. O workflow de CI executa esse bloqueio antes de considerar a integração pronta.

O CI ficará intencionalmente bloqueado até que exista um projeto Firebase exclusivo para teste. Não remover o bloqueio apenas para deixar o CI verde.

## Configuração necessária no Firebase

1. Criar um projeto Firebase separado, por exemplo `noite-sombria-teste`.
2. Nesse projeto, habilitar Authentication com Google e criar o Firestore.
3. Registrar um app Web nesse projeto e copiar a configuração Web fornecida pelo Firebase.
4. Atualizar **somente** a configuração Firebase de `teste/index.html` com os valores desse app de teste.
5. Em Authentication > Settings > Authorized domains, autorizar o domínio usado pelo GitHub Pages.
6. Implantar as regras de teste somente no projeto novo, depois de validar os fluxos de leitura e gravação no Emulator.
7. Confirmar que o projeto público continua `noite-sombria-63714` e que o projeto de teste tem outro `projectId`.

Não reutilizar a chave de configuração Web como se fosse segredo: a proteção real depende das regras Firestore, Authentication e isolamento de projeto.

## Publicação

- Não publicar as regras preparadas no projeto Firebase atual.
- Não alterar `index.html` público nem fazer merge do PR enquanto o isolamento não estiver confirmado.
- O GitHub Pages atual serve a pasta `/teste/` a partir da branch publicada; mudanças apenas na branch de revisão não aparecem automaticamente no endereço de teste.
- A implantação do site de teste deve ser feita somente depois de confirmar a configuração Firebase separada e o método de publicação que não substitui a página pública.

## Critério de liberação

O script de isolamento precisa passar, os testes do Firestore Emulator precisam passar e um teste manual de login, perfil, amizades e ranking deve confirmar que os dados de teste aparecem apenas no projeto de teste.
