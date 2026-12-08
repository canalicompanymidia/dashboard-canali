// Aplica no build a aba "Assistente" (Assistente de Direct) sobre o app.js e o index.html.
// Idempotente: se já estiver aplicado, não faz nada; se o trecho esperado sumir, falha o build.
const fs = require('fs');
function aplicar(arquivo, marca, trocas) {
  let s = fs.readFileSync(arquivo, 'utf8');
  if (s.includes(marca)) return;
  for (const [de, para] of trocas) {
    if (!s.includes(de)) { console.error('patch-assistente: trecho não encontrado em ' + arquivo + ': ' + de); process.exit(1); }
    s = s.replace(de, () => para); // função: evita que "$" no texto vire padrão de substituição
  }
  fs.writeFileSync(arquivo, s);
}
aplicar('app.js', 'carregarAssistente', [
  ['    for (const p of ["regras", "leads", "registro"]) $("t-" + p).hidden = p !== t.dataset.tab;',
   '    for (const p of ["regras", "leads", "assistente", "registro"]) $("t-" + p).hidden = p !== t.dataset.tab;\n    if (t.dataset.tab === "assistente") carregarAssistente();'],
  ['  // ---------- início ----------', fs.readFileSync('assistente-painel.js', 'utf8') + '  // ---------- início ----------'],
]);
aplicar('index.html', 'id="t-assistente"', [
  ['      <button class="tab" data-tab="registro" role="tab">Registro</button>',
   '      <button class="tab" data-tab="assistente" role="tab">Assistente</button>\n      <button class="tab" data-tab="registro" role="tab">Registro</button>'],
  ['    <div id="t-registro" class="tabpane" hidden>', fs.readFileSync('assistente-aba.html', 'utf8') + '    <div id="t-registro" class="tabpane" hidden>'],
]);
