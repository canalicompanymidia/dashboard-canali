// Aplica no build a opção "Lives" (comentários durante a transmissão) sobre o app.js já montado.
// Idempotente: se já estiver aplicado, não faz nada; se o trecho esperado sumir, falha o build.
const fs = require('fs');
let s = fs.readFileSync('app.js', 'utf8');
if (s.includes('r.destino.tipo === "live"')) process.exit(0);
const trocas = [
  ['    if (r.destino.tipo === "post") return "Post específico";',
   '    if (r.destino.tipo === "post") return "Post específico";\n    if (r.destino.tipo === "live") return "Lives";'],
  ['    box.hidden = ed.destino !== "post";',
   '    box.hidden = ed.destino !== "post";\n    const avisoLive = $("ed-live-aviso");\n    if (avisoLive) avisoLive.hidden = ed.destino !== "live";'],
];
for (const [de, para] of trocas) {
  if (!s.includes(de)) { console.error('patch-live: trecho não encontrado: ' + de); process.exit(1); }
  s = s.replace(de, para);
}
fs.writeFileSync('app.js', s);
