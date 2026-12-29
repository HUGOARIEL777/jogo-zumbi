'use strict';
const fs = require('node:fs');

const publicHtml = fs.readFileSync('index.html', 'utf8');
const testHtml = fs.readFileSync('teste/index.html', 'utf8');

function projectId(html, label) {
  const match = html.match(/projectId\s*:\s*["']([^"']+)["']/);
  if (!match) throw new Error(label + ': configuração Firebase com projectId não encontrada.');
  return match[1];
}

const publicProject = projectId(publicHtml, 'Público');
const testProject = projectId(testHtml, 'Teste');

if (publicProject === testProject) {
  console.error('BLOQUEADO: público e teste usam o mesmo projeto Firebase (' + publicProject + ').');
  console.error('Crie/configure um projeto Firebase exclusivo para teste antes de publicar alterações em /teste/.');
  process.exit(1);
}

if (!/const\s+TESTE\s*=\s*location\.pathname\.includes\(['"]\/teste\/['"]\)/.test(testHtml)) {
  throw new Error('A página /teste/ não ativa o modo de teste explicitamente pelo caminho /teste/.');
}
if (!/const\s+SUF\s*=\s*TESTE\s*\?\s*'-teste'/.test(testHtml)) {
  throw new Error('A página /teste/ não está usando o sufixo de coleções -teste.');
}

console.log('Isolamento Firebase confirmado: público=' + publicProject + ', teste=' + testProject);
