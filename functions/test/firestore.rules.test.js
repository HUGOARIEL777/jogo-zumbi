'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, collection, getDocs, serverTimestamp } = require('firebase/firestore');

const projectId = 'demo-noite-sombria-rules';
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: fs.readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8') }
  });
});
beforeEach(async () => env.clearFirestore());
after(async () => { if (env) await env.cleanup(); });

test('ranking mensal é público para leitura, mas cliente não pode gravar', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'ranking-mensal-2026-12', 'jogador1'), { kills: 120 });
  });
  const anon = env.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(anon, 'ranking-mensal-2026-12', 'jogador1')));
  const user = env.authenticatedContext('jogador1').firestore();
  await assertFails(setDoc(doc(user, 'ranking-mensal-2026-12', 'jogador1'), { kills: 999999 }));
});

test('perfil não permite criar ou alterar kills pelo cliente', async () => {
  const db = env.authenticatedContext('jogador1').firestore();
  await assertFails(setDoc(doc(db, 'perfis', 'jogador1'), { nome: 'Teste', kills: 500 }));
  await assertSucceeds(setDoc(doc(db, 'perfis', 'jogador1'), { nome: 'Teste', moedas: 20 }));
  await assertFails(updateDoc(doc(db, 'perfis', 'jogador1'), { kills: 501 }));
});

test('sessões de abates e inventário permanente só podem ser escritos pelo backend', async () => {
  const db = env.authenticatedContext('jogador1').firestore();
  await assertFails(setDoc(doc(db, 'perfis/jogador1/sessoesAbates/sessao1'), { total: 100, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(db, 'inventarios-premios/jogador1/itens/skin-lendaria'), { concedido: true }));
  await assertFails(setDoc(doc(db, 'inventarios-premios-teste/jogador1/itens/icone-campeao'), { concedido: true }));
});

test('coleções públicas e de teste não permitem escrita de ranking pelo cliente', async () => {
  const db = env.authenticatedContext('jogador1').firestore();
  await assertFails(setDoc(doc(db, 'ranking-mensal-2026-12-teste', 'jogador1'), { kills: 1 }));
});

test('estatísticas mensais verificadas não podem ser gravadas pelo cliente', async () => {
  const db = env.authenticatedContext('jogador1').firestore();
  await assertFails(setDoc(
    doc(db, 'estatisticas-mensais/2026-12/jogadores/jogador1'),
    { kills: 999999 }
  ));
});
