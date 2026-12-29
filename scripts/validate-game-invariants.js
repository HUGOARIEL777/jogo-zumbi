const fs = require('node:fs');
const vm = require('node:vm');

function inlineScripts(file) {
  const html = fs.readFileSync(file, 'utf8');
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!scripts.length) throw new Error(file + ': nenhum script inline encontrado');
  for (let i = 0; i < scripts.length; i++) {
    new vm.Script(scripts[i][1], { filename: file + ':inline-' + (i + 1) });
  }
  return scripts.map(match => match[1]).join('\n');
}

const publicJs = inlineScripts('index.html');
const testJs = inlineScripts('teste/index.html');

const checks = [
  ['página pública usa fuso de Fortaleza para o mês', publicJs.includes("timeZone:'America/Fortaleza'")],
  ['ranking público usa coleção mensal', publicJs.includes('ranking-mensal-${chaveMes()}')],
  ['ranking público grava delta dentro de transação', publicJs.includes('runTransaction') && publicJs.includes('delta=alvo-anterior')],
  ['sessão de abates é persistida separadamente', publicJs.includes('sessoesAbates')],
  ['rota de teste é identificada explicitamente', testJs.includes("location.pathname.includes('/teste/')")],
  ['coleções de teste usam sufixo separado', publicJs.includes("const SUF=TESTE?'-teste':'" )]
];

let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? 'PASS' : 'FAIL') + ' - ' + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log('Validações estáticas concluídas. Elas não comprovam autenticidade dos abates: isso exige backend autoritativo.');
