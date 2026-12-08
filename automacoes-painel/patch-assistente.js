// Aplica no build a aba "Assistente" (Assistente de Direct) sobre o app.js já montado.
// Idempotente: se já estiver aplicado, não faz nada; se o trecho esperado sumir, falha o build.
const fs = require('fs');
let s = fs.readFileSync('app.js', 'utf8');
if (s.includes('carregarAssistente')) process.exit(0);
const modulo = fs.readFileSync('assistente-painel.js', 'utf8');
const trocas = [
  ['    for (const p of ["regras", "leads", "registro"]) $("t-" + p).hidden = p !== t.dataset.tab;',
   '    for (const p of ["regras", "leads", "assistente", "registro"]) $("t-" + p).hidden = p !== t.dataset.tab;\n    if (t.dataset.tab === "assistente") carregarAssistente();'],
  ['  // ---------- início ----------', modulo + '  // ---------- início ----------'],
];
for (const [de, para] of trocas) {
  if (!s.includes(de)) { console.error('patch-assistente: trecho não encontrado: ' + de); process.exit(1); }
  s = s.replace(de, para);
}
fs.writeFileSync('app.js', s);
