'use strict';
const fs = require('node:fs');

const REQUIRED = ['apiKey','authDomain','projectId','storageBucket','messagingSenderId','appId'];
function projectIdFrom(html, label) {
  const match = html.match(/projectId\\s*:\\s*["']([^"']+)["']/);
  if (!match) throw new Error(label + ': projectId não encontrado.');
  return match[1];
}
function replaceTestFirebaseConfig(testHtml, publicHtml, config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new TypeError('A configuração Web precisa ser um objeto JSON.');
  for (const key of REQUIRED) {
    if (typeof config[key] !== 'string' || !config[key].trim()) throw new Error('Campo obrigatório ausente na configuração Firebase: ' + key);
  }
  if (config.projectId === projectIdFrom(publicHtml, 'Público')) throw new Error('O projeto Firebase de teste precisa ser diferente do projeto público.');
  const pattern = /firebase\\.initializeApp\\(\\s*\\{[\\s\\S]*?\\}\\s*\\);/g;
  const matches = [...testHtml.matchAll(pattern)];
  if (matches.length !== 1) throw new Error('Esperava exatamente uma chamada firebase.initializeApp(...) em teste/index.html; encontrei ' + matches.length + '.');
  const replacement = 'firebase.initializeApp(' + JSON.stringify(Object.fromEntries(REQUIRED.map(k => [k, config[k]])), null, 2) + ');';
  return testHtml.replace(pattern, replacement);
}
function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const configPath = args.find(x => !x.startsWith('--'));
  if (!apply || !configPath) {
    console.error('Uso: node scripts/configure-test-firebase.js ./firebase-test-config.json --apply');
    process.exit(2);
  }
  const publicPath = 'index.html';
  const testPath = 'teste/index.html';
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const publicHtml = fs.readFileSync(publicPath, 'utf8');
  const testHtml = fs.readFileSync(testPath, 'utf8');
  const updated = replaceTestFirebaseConfig(testHtml, publicHtml, config);
  fs.writeFileSync(testPath, updated);
  console.log('Configuração atualizada somente em teste/index.html. Projeto de teste: ' + config.projectId);
}
if (require.main === module) main();
module.exports = { REQUIRED, projectIdFrom, replaceTestFirebaseConfig };
