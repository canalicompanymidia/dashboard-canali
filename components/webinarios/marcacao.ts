// Marcação estática do Painel de Webinários (sem dados de usuário).
export const MARCACAO = `<div class="pw-main">
  <header class="saudacao">
    <div class="rotulo">Acompanhamento semanal dos webinários</div>
    <h1 id="saudacao">Olá!</h1>
    <div class="linha2">
      <span id="hoje" class="num"></span>
      <span id="resumo-geral" class="num"></span>
    </div>
  </header>

  <div id="aviso-modo" class="aviso" hidden></div>

  <section class="bloco" aria-labelledby="semana-titulo">
    <div class="sec-cab">
      <div><h2 id="semana-titulo">Esta semana</h2><div class="legenda num sub" id="semana-datas"></div></div>
    </div>
    <div class="grid3" id="semana-grid"></div>
  </section>

  <section class="bloco" id="sec-pend" aria-labelledby="pend-titulo">
    <div class="sec-cab">
      <div><h2 id="pend-titulo">O que falta registrar</h2>
        <details class="ajuda-sec"><summary>Como funciona</summary><div class="legenda">Webinários das últimas 4 semanas com algum dado em aberto. As rotinas automáticas preenchem: YouTube e custo de mensagens na manhã seguinte (9h), grupo VIP na noite da live (20h30), vendas e aplicações todo dia às 17h.</div></details></div>
    </div>
    <div id="pend-lista" class="pend-lista"></div>
  </section>

  <div class="abas" role="tablist" id="abas"></div>

  <section id="painel"></section>

  <footer class="rodape">
    <div class="linha-r">
      <span id="atualizado" class="num"></span>
      <button class="btn secundario pequeno" id="btn-csv" hidden>Baixar planilha</button>
    </div>
    <details>
      <summary>Como os números são calculados</summary>
      <div class="formulas">
        <div><b>Presentes no grupo VIP</b> = destinatários do disparo do SendFlow mais próximo das 20h no dia da live (os grupos da campanha que receberam a mensagem). Nunca vem do YouTube.</div>
        <div><b>Show-up</b> = pico de audiência ÷ presentes no grupo VIP. Quando o pico é maior que o grupo VIP (a live teve público de outras listas), o show-up não é calculado e a linha recebe um aviso.</div>
        <div><b>Pitch</b> = espectadores simultâneos em 1:00:00 de live no YouTube Studio. <b>Retenção</b> = pitch ÷ pico.</div>
        <div><b>Conversão</b> = vendas ÷ pico. No High Ticket, <b>conversão em aplicações</b> = aplicações ÷ pico e <b>vendas ÷ aplicações</b>.</div>
        <div><b>Vendas e receita</b>: só vendas pagas e receita líquida. No High Ticket, "vendas fechadas (comercial)" é o número de contratos fechados informado pelo time comercial na semana, registrado à parte e sem entrar na conversão. "Vendas de outras origens" são vendas do produto do High Ticket pagas na semana por quem não aplicou em nenhuma semana de webinário (por exemplo leads da Sessão Estratégica do funil de anúncios); ficam fora da conversão. A semana de cada live de High Ticket vai da terça 00:00 até a segunda seguinte 23:59. SellerUp e Loja Pronta: compras na Hotmart do dia da live até 5 dias depois com origem de checkout do webinário (wpp, web, livesup, manychat). High Ticket: aplicações da live até a sexta da mesma semana e vendas de quem aplicou (TMB + OnProfit).</div>
        <div><b>Custo de mensagens</b>: até 01/10, entregas diárias do WABA do ManyChat × tarifa cobrada (marketing US$ 0,07; utilidade e serviço US$ 0,01). Desde 13/10, campanhas da Clint × tarifa cobrada pelo Meta no WABA Comercial Clint. Convertido a reais pelo câmbio do dia.</div>
        <div>As porcentagens são calculadas na hora a partir dos números absolutos.</div>
      </div>
    </details>
  </footer>
</div>

<dialog id="form">
  <form method="dialog" id="form-el" novalidate>
    <div class="form-cab">
      <h3 id="form-titulo">Registrar webinário</h3>
      <button type="button" class="btn discreto" id="form-fechar" aria-label="Fechar">Fechar</button>
    </div>
    <div class="form-corpo">
      <div class="linha-campos">
        <div class="campo-grupo">
          <label for="f-funil">Funil</label>
          <select class="campo" id="f-funil" required>
            <option value="loja-pronta">Loja Pronta</option>
            <option value="sellerup">SellerUp</option>
            <option value="high-ticket">High Ticket</option>
          </select>
        </div>
        <div class="campo-grupo">
          <label for="f-data">Data do webinário</label>
          <input class="campo" type="date" id="f-data" required>
        </div>
      </div>

      <div class="campo-grupo">
        <label>O que aconteceu</label>
        <div class="segmentos" role="radiogroup">
          <label><input type="radio" name="status" value="realizado" checked><span>Realizado</span></label>
          <label><input type="radio" name="status" value="nao-teve"><span>Não teve</span></label>
          <label><input type="radio" name="status" value="pendente"><span>Agendado</span></label>
        </div>
      </div>

      <div id="bloco-realizado" style="display:grid;gap:16px">
        <div class="form-sec">Audiência</div>
        <div class="linha-campos">
          <div class="campo-grupo">
            <label for="f-plataforma">Plataforma</label>
            <select class="campo" id="f-plataforma">
              <option value="">Não informada</option>
              <option value="YouTube">YouTube</option>
              <option value="HotWebinar">HotWebinar</option>
              <option value="Outra">Outra</option>
            </select>
          </div>
          <div class="campo-grupo">
            <label for="f-vip">Presentes no grupo VIP</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-vip" placeholder="destinatários do disparo">
          </div>
          <div class="campo-grupo">
            <label for="f-pico">Pico de audiência</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-pico" placeholder="YouTube Studio">
          </div>
          <div class="campo-grupo">
            <label for="f-pitch">Presentes no pitch (1h)</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-pitch" placeholder="simultâneos em 1:00:00">
          </div>
        </div>
        <div class="linha-campos">
          <div class="campo-grupo">
            <label for="f-ytmedia">Média ao vivo</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-ytmedia" placeholder="simultâneos médios">
          </div>
          <div class="campo-grupo">
            <label for="f-ytviews">Visualizações</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-ytviews" placeholder="opcional">
          </div>
          <div class="campo-grupo">
            <label for="f-ytid">Link do YouTube</label>
            <input class="campo" type="text" id="f-ytid" placeholder="https://youtu.be/...">
          </div>
        </div>
        <div class="form-sec">Resultado</div>
        <div class="linha-campos">
          <div class="campo-grupo" id="grupo-aplicacoes">
            <label for="f-aplicacoes">Aplicações</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-aplicacoes" placeholder="da live até sexta">
          </div>
          <div class="campo-grupo">
            <label for="f-vendas">Vendas pagas</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-vendas" placeholder="ex.: 5">
          </div>
          <div class="campo-grupo">
            <label for="f-vendasbrutas">Pedidos (com cancelados)</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-vendasbrutas" placeholder="opcional">
          </div>
          <div class="campo-grupo" id="grupo-entrada">
            <label for="f-vendasentrada">Vendas de alunos do ML Sem Estoque</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-vendasentrada" placeholder="funil de entrada">
          </div>
          <div class="campo-grupo" id="grupo-fechadas">
            <label for="f-vendasfechadas">Vendas fechadas (comercial)</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-vendasfechadas" placeholder="contratos fechados na semana">
          </div>
          <div class="campo-grupo" id="grupo-outras">
            <label for="f-vendasoutras">Vendas de outras origens</label>
            <input class="campo num" type="number" min="0" step="1" inputmode="numeric" id="f-vendasoutras" placeholder="pagas na semana, sem aplicação">
          </div>
          <div class="campo-grupo" id="grupo-outras-rec">
            <label for="f-receitaoutras">Receita de outras origens (R$)</label>
            <input class="campo num" type="number" min="0" step="0.01" inputmode="decimal" id="f-receitaoutras" placeholder="líquida">
          </div>
        </div>
        <div class="linha-campos">
          <div class="campo-grupo">
            <label for="f-receita">Receita líquida (R$)</label>
            <input class="campo num" type="number" min="0" step="0.01" inputmode="decimal" id="f-receita" placeholder="faturamento líquido">
          </div>
          <div class="campo-grupo">
            <label for="f-receitabruta">Receita bruta (R$)</label>
            <input class="campo num" type="number" min="0" step="0.01" inputmode="decimal" id="f-receitabruta" placeholder="preço de oferta">
          </div>
          <div class="campo-grupo">
            <label for="f-customsg">Custo de mensagens (R$)</label>
            <input class="campo num" type="number" min="0" step="0.01" inputmode="decimal" id="f-customsg" placeholder="WhatsApp">
          </div>
        </div>
        <div class="previa" id="previa"></div>
        <div class="alerta-msg" id="f-alerta" hidden></div>
        <div class="campo-grupo">
          <label for="f-obs">Observações</label>
          <textarea class="campo" id="f-obs" placeholder="O que foi diferente nesta live: convidados extras, problema nos disparos, troca de plataforma..."></textarea>
        </div>
      </div>

      <div id="bloco-nao" class="campo-grupo" hidden>
        <label for="f-motivo">Motivo</label>
        <textarea class="campo" id="f-motivo" placeholder="ex.: feriado, CTR baixíssimo, prioridade em outro funil"></textarea>
      </div>

      <div id="bloco-pend" class="legenda" hidden>
        A data fica reservada e aparece em "Esta semana" como agendada até os números chegarem.
      </div>

      <div class="erro-msg" id="f-erro" hidden></div>
    </div>
    <div class="form-pe">
      <div id="zona-excluir" hidden>
        <button type="button" class="btn perigo" id="btn-excluir">Excluir registro</button>
        <span class="confirmar" id="confirmar-excluir" hidden>
          Tem certeza?
          <button type="button" class="btn perigo pequeno" id="btn-excluir-sim">Sim, excluir</button>
          <button type="button" class="btn discreto pequeno" id="btn-excluir-nao">Cancelar</button>
        </span>
      </div>
      <div class="dir">
        <button type="button" class="btn secundario" id="btn-cancelar">Cancelar</button>
        <button type="submit" class="btn primario" id="btn-salvar">Salvar</button>
      </div>
    </div>
  </form>
</dialog>

<div id="dica" hidden></div>
<div id="toast" role="status"></div>`
