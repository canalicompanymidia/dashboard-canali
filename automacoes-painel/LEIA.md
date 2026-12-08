# Painel de Automações (automacoes.hubcanalicompany.app)

Projeto Vercel `canali-automacoes`. Esta pasta é a fonte completa do site publicado:
`index.html`, `app.js`, `styles.css`, `img/`, `vercel.json` (cabeçalhos de segurança/CSP) e `build.sh`.

Build na Vercel: comando `sh build.sh`, saída `dist`, instalação `true`. O build só copia os
arquivos e baixa a fonte General Sans. Não há mais patches: edite `app.js` direto.

Publicação: envie os arquivos para a API da Vercel (`/v2/files`) e crie o deployment
(`/v13/deployments`) com `projectSettings` acima. Faça primeiro uma prévia e confira `app.js` com 200.

As funções do Supabase ficam em `supabase/functions/ig` (motor: webhook, consulta, agendados,
Assistente de Direct) e `supabase/functions/ig-admin` (API do painel).
Regra com `media_id = 'LIVE'` vale só para comentários de live.
