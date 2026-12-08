  // ---------- Assistente de Direct (inserido no build por patch-assistente.js) ----------
  // Usa api, h, $, clear, fmt e msg do painel. Todo texto vai por textContent.
  let assistPage = 0;
  const brl = (v) => "R$ " + Number(v || 0).toFixed(2).replace(".", ",");
  const SITUACAO = { ia: "IA respondendo", humano: "Com o time", pausada: "IA pausada" };

  async function carregarAssistente() {
    msg("ai-msg", "");
    try {
      const r = await api({ action: "ai_get" });
      const c = r.config || {};
      $("ai-ativo").checked = !!c.ativo;
      $("ai-teto").value = String(c.teto_diario_brl ?? 5);
      $("ai-oferta").value = c.oferta_momento || "";
      $("ai-extras").value = c.instrucoes_extras || "";
      const box = $("ai-resumo"); clear(box);
      box.append(
        h("span", { class: "pill " + (c.ativo ? "on" : "off"), text: c.ativo ? "Ligado" : "Desligado" }),
        h("span", { text: `Gasto hoje: ${brl(r.gasto_hoje)} de ${brl(c.teto_diario_brl)} (${r.chamadas_hoje} chamadas)` }),
        h("span", { text: `Na fila: ${r.na_fila}` }),
        h("span", { class: r.precisa_humano ? "warn" : "", text: `Precisa de humano: ${r.precisa_humano}` }),
        r.chave_configurada ? null : h("span", { class: "warn", text: "Falta a chave da IA (ANTHROPIC_API_KEY) nos segredos do Supabase" }),
      );
      $("ai-regras").textContent = `Regras fixas: espera ${c.espera_segundos}s antes de responder, até ${c.max_respostas} respostas por conversa, ` +
        `sai da conversa por ${c.pausa_humano_horas}h quando alguém do time responde. IA econômica: ${c.modelo_economico}; IA forte (interesse de compra): ${c.modelo_forte}.`;
    } catch (e) { msg("ai-msg", e.message); }
    await carregarConversas(assistPage);
  }

  $("ai-salvar").addEventListener("click", async () => {
    const btn = $("ai-salvar"); btn.disabled = true;
    try {
      const teto = Number(String($("ai-teto").value).replace(",", "."));
      if (!Number.isFinite(teto) || teto < 0 || teto > 500) throw new Error("Teto diário inválido (de 0 a 500).");
      await api({
        action: "ai_save", ativo: $("ai-ativo").checked, teto_diario_brl: teto,
        oferta_momento: $("ai-oferta").value, instrucoes_extras: $("ai-extras").value,
      });
      await carregarAssistente();
      msg("ai-msg", "Salvo.", "ok");
    } catch (e) {
      msg("ai-msg", e.issues ? e.message + " " + e.issues.map((i) => `${i.campo}: ${i.problema}`).join("; ") : e.message);
    } finally { btn.disabled = false; }
  });

  $("ai-filtro").addEventListener("change", () => carregarConversas(0));
  $("ai-prev").addEventListener("click", () => carregarConversas(Math.max(0, assistPage - 1)));
  $("ai-next").addEventListener("click", () => carregarConversas(assistPage + 1));

  async function acaoConversa(igsid, op) {
    try { await api({ action: "ai_set", igsid, op }); await carregarAssistente(); }
    catch (e) { alert(e.message); }
  }

  async function verConversa(conv) {
    const box = $("ai-detalhe"); clear(box); box.hidden = false;
    const titulo = conv.username ? "@" + conv.username : (conv.nome || "Conversa");
    box.append(h("div", { class: "row between" },
      h("h3", { text: titulo }),
      h("button", { class: "btn small ghost", text: "Fechar", onclick: () => { box.hidden = true; } })));
    try {
      const r = await api({ action: "ai_get_conv", igsid: conv.igsid });
      const QUEM = { usuario: titulo, ia: "Assistente (IA)", humano: "Time" };
      for (const m of r.mensagens) {
        box.append(h("p", { class: "small" },
          h("b", { text: `${QUEM[m.papel] || m.papel} · ${fmt(m.at)}` }), h("br"),
          String(m.texto).split("\n").flatMap((l, i) => (i ? [h("br"), l] : [l]))));
      }
      if (!r.mensagens.length) box.append(h("p", { class: "muted", text: "Sem mensagens." }));
    } catch (e) { box.append(h("p", { class: "msg err", text: e.message })); }
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function carregarConversas(page) {
    const tb = $("tb-ai").tBodies[0]; clear(tb);
    try {
      const r = await api({ action: "ai_list", filtro: $("ai-filtro").value, page });
      assistPage = r.page;
      for (const c of r.conversas) {
        const quem = c.username ? "@" + c.username : (c.nome || c.igsid);
        const link = c.username && /^[A-Za-z0-9._]{1,30}$/.test(c.username) ? "https://ig.me/m/" + c.username : null;
        const ultima = c.ultima ? `${c.ultima.papel === "usuario" ? "Pessoa" : c.ultima.papel === "ia" ? "IA" : "Time"}: ${c.ultima.texto}` : "";
        tb.append(h("tr", {},
          h("td", { text: fmt(c.atualizado) }),
          h("td", {}, link ? h("a", { href: link, target: "_blank", rel: "noopener noreferrer", text: quem }) : quem),
          h("td", { text: (SITUACAO[c.status] || c.status) + (c.quente ? " · quente" : "") + ` · ${c.respostas_ia} resp.` }),
          h("td", { class: c.precisa_humano ? "warn" : "", text: c.motivo }),
          h("td", { text: ultima }),
          h("td", {},
            h("div", { class: "row gap wrap" },
              h("button", { class: "btn small", text: "Ver", onclick: () => verConversa(c) }),
              c.precisa_humano ? h("button", { class: "btn small", text: "Resolvido", onclick: () => acaoConversa(c.igsid, "resolver") }) : null,
              c.status !== "ia" ? h("button", { class: "btn small", text: "Devolver p/ IA", onclick: () => acaoConversa(c.igsid, "devolver_ia") }) : null,
              c.status !== "pausada" ? h("button", { class: "btn small ghost", text: "Pausar IA", onclick: () => acaoConversa(c.igsid, "pausar") }) : null)),
        ));
      }
      if (!r.conversas.length) tb.append(h("tr", {}, h("td", { colspan: "6", class: "muted", text: "Nenhuma conversa aqui." })));
      const ini = r.total ? page * r.page_size + 1 : 0, fim = Math.min(r.total, (page + 1) * r.page_size);
      $("ai-info").textContent = `${ini}–${fim} de ${r.total}`;
      $("ai-prev").disabled = page === 0;
      $("ai-next").disabled = fim >= r.total;
    } catch (e) { tb.append(h("tr", {}, h("td", { colspan: "6", class: "msg err", text: e.message }))); }
  }

