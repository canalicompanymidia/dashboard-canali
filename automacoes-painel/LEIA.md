# Painel de Automações (automacoes.hubcanalicompany.app)

Projeto Vercel `canali-automacoes`, publicado direto (sem Git). Estes são os
arquivos alterados para a opção "Lives"; os demais (app.orig.js, patch-app.js,
styles.css, vercel.json, img/) seguem os da publicação anterior.

Build: `sh build.sh`, saída `dist`, sem install. O build aplica patch-app.js
e depois patch-live.js sobre o app.js.

As funções do Supabase ficam em `supabase/functions/ig` (motor: webhook,
consulta, agendados) e `supabase/functions/ig-admin` (API do painel).
Regra com `media_id = 'LIVE'` vale só para comentários de live
(campo `live_comments` do webhook da Meta).
