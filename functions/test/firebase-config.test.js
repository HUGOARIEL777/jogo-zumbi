'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { replaceTestFirebaseConfig } = require('../../scripts/configure-test-firebase');
const publicHtml = 'firebase.initializeApp({projectId:"noite-sombria-publico"});';
const testHtml = '<script>firebase.initializeApp({apiKey:"old",projectId:"noite-sombria-publico"});</script>';
const config = {apiKey:'web-key',authDomain:'noite-sombria-teste.firebaseapp.com',projectId:'noite-sombria-teste',storageBucket:'noite-sombria-teste.appspot.com',messagingSenderId:'123456',appId:'1:123456:web:abcdef'};
test('substitui somente a configuração da página de teste', () => {
 const out = replaceTestFirebaseConfig(testHtml, publicHtml, config);
 assert.match(out,/noite-sombria-teste/);
 assert.match(out,/<script>/);
 assert.doesNotMatch(out,/projectId:"noite-sombria-publico"/);
 assert.match(publicHtml,/noite-sombria-publico/);
});
test('rejeita projectId igual ao público', () => assert.throws(()=>replaceTestFirebaseConfig(testHtml,publicHtml,{...config,projectId:'noite-sombria-publico'}),/diferente/));
test('rejeita configuração incompleta', () => {const bad={...config};delete bad.appId;assert.throws(()=>replaceTestFirebaseConfig(testHtml,publicHtml,bad),/appId/)});
test('rejeita HTML com inicialização ausente ou duplicada', () => {
 assert.throws(()=>replaceTestFirebaseConfig('<p>sem firebase</p>',publicHtml,config),/exatamente uma/);
 assert.throws(()=>replaceTestFirebaseConfig(testHtml+testHtml,publicHtml,config),/exatamente uma/);
});
