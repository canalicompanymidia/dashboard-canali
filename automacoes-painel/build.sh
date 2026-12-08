#!/bin/sh
# Monta o site estático em dist/ e baixa a General Sans (Fontshare, licença ITF Free Font) na hora do build.
set -eu
rm -rf dist && mkdir -p dist/fonts dist/img
[ -f app.orig.js ] && node patch-app.js
node patch-live.js
node patch-imagem.js
node patch-video.js
node patch-assistente.js
cp index.html app.js styles.css dist/
cp img/*.png dist/img/
CSS=$(curl -fsSL --retry 4 --retry-all-errors "https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap")
i=0
for w in 400 500 600; do
  i=$((i+1))
  URL=$(printf '%s' "$CSS" | grep -o "cdn.fontshare.com/wf/[A-Z0-9/]*\.woff2" | sed -n "${i}p")
  curl -fsSL --retry 4 --retry-all-errors "https://$URL" -o "dist/fonts/GeneralSans-$w.woff2"
  [ "$(head -c 4 "dist/fonts/GeneralSans-$w.woff2")" = "wOF2" ] || { echo "fonte $w inválida"; exit 1; }
done
ls -la dist dist/fonts dist/img
