const fs = require('node:fs');
const vm = require('node:vm');

function inlineScripts(file) {
  const html = fs.readFileSync(file, 'utf8');
  const scripts = [...html.matchAll(/<script(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)<\\/script>/gi)];
  if (!scripts.length) throw new Error(file + ': nenhum script inline encontrado');
  for (let i = 0; i < scripts.length; i++) {
    new vm.Script(scripts[i][1], { filename: file + ':inline-' + (i + 1) });
  }
  return scripts.map(match => match[1]).join('\n');
}

const publicJs = inlineScripts('index.html');
const testJs = inlineScripts('teste/index.html');

const checks = [
  ['página pública usa fuso de Fortaleza para o mês', /timeZone:\s*['"]America\\/Fortaleza['"]/.test(publicJs)],
  ['ranking público usa coleção mensal', /ranking-mensal-\$\\{chaveMes\\(\\)\\}/.test(publicJs)],
  ['ranking público grava delta dentro de transação', /runTransaction/.test(publicJs) && /delta\s*=\s*alvo\s*-\s*anterior/.test(publicJs)],
  ['sessão de abates é persistida separadamente', /sessoesAbates/.test(publicJs)],
  ['rota de teste é identificada explicitamente', /location\\.pathname\\.includes\\(['"]\\/teste\\//.test(testJs)],
  ['coleções de teste usam sufixo separado', /const SUF\s*=\s*TESTE\s*\?\s*['"]-teste['"]/.test(publicJs)]
];

let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? 'PASS' : 'FAIL') + ' - ' + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log('Validações estáticas concluídas. Elas não comprovam autenticidade dos abates: isso exige backend autoritativo.');
