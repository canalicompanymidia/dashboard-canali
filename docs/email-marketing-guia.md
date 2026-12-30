# E-mail Marketing no Hub: guia de uso

Para quem já usa a ActiveCampaign. Os nomes dos menus e dos botões são os mesmos sempre que possível.

Entrada: `hubcanalicompany.app` → **E-mail**.

## Onde está cada coisa

| Na ActiveCampaign | No Hub |
|---|---|
| Contatos | E-mail → Contatos |
| Listas | E-mail → Listas |
| Segmentos | E-mail → Segmentos |
| Campanhas | E-mail → Campanhas |
| Automações | E-mail → Automações |
| Tags | E-mail → Tags |
| Campos | E-mail → Campos |
| Webhooks, API, Google Sheets, Hotmart | E-mail → Integrações |

## Situação de hoje (leia antes de usar)

1. **A ActiveCampaign ainda é a dona dos dados.** O Hub copia de lá, a cada minuto, o que mudou nos contatos (dados, tags, listas, descadastros).
2. **O que você altera no Hub não vai para a ActiveCampaign.** Se o mesmo contato for alterado lá depois, a versão de lá sobrescreve a do Hub.
3. **As 138 automações estão no Hub, todas inativas.** Para testar uma, use **Ensaio**. Não ligue como **Ativa** enquanto a mesma automação roda na ActiveCampaign: o contato receberia tudo duas vezes.
4. **O envio de e-mails pelo Hub depende do domínio no provedor.** Até isso ficar pronto, o envio de teste é recusado e a tela mostra o motivo.

## Contatos

- **Pesquisar e filtrar:** por nome, e-mail ou telefone; por tag, lista e status.
- **Adicionar um contato:** botão no canto superior direito.
- **Editar tudo:** aplica uma ação a todos os contatos do filtro, não só aos da página (inscrever, cancelar, adicionar ou remover tag, atualizar um campo).
- **Exportar:** baixa um CSV dos contatos do filtro, com tags, listas e campos.
- **Importar:** arquivo CSV ou Excel (.xlsx). O Hub sugere o campo de cada coluna pelo título; confira antes de importar. No fim aparece o relatório: novos, atualizados, bloqueados, inválidos.

Regras que valem em todo lugar:

- Quem cancelou a inscrição em uma lista **não é reinscrito** por importação, automação, API ou planilha.
- E-mail **bloqueado** (descadastrado ou devolvido) não entra em lista nem recebe e-mail.

## Segmentos

Um segmento guarda só as condições. Quem está nele é calculado na hora.

1. **Criar um segmento** → dê um nome.
2. Escolha a condição, o operador e o valor. **+ Adicionar outra condição** para mais uma.
3. Clique no **E** entre duas condições para trocar por **OU**.
4. **+ Adicionar grupo de condições** para combinar blocos.
5. **Atualizar contagem** mostra quantos contatos correspondem, sem salvar.

Condições que a ActiveCampaign não tinha: **Data de entrada na lista** e **Segmento** (está ou não está em outro segmento). Use a segunda para não repetir listas longas de tags: por exemplo, "Não está em → Mentorados".

## Campanhas

Uma página só, de cima para baixo:

1. **E-mail:** nome da campanha, linha de assunto, pré-cabeçalho e remetente.
2. **Destinatários:** uma ou mais listas e, se quiser, um segmento. A tela mostra quantos contatos recebem.
3. **Conteúdo:** editor de **Blocos** (texto, imagem, botão, espaçador, linha, HTML) ou **HTML** colado. A prévia fica ao lado.
4. **Enviar teste:** manda o e-mail só para o endereço que você informar.
5. **Cronograma:** enviar imediatamente ou agendar (horário de Brasília).
6. **Enviar agora** pede uma confirmação com a quantidade de contatos.

Personalização: `%FIRSTNAME%`, `%LASTNAME%`, `%EMAIL%`, `%UNSUBSCRIBELINK%` e a variável de cada campo personalizado (por exemplo `%CIDADE%`). Se o e-mail não tiver link de descadastro, o Hub coloca o rodapé sozinho.

Depois do envio, a mesma página vira o relatório: enviados, aberturas, cliques, cancelamentos, devolvidos e os links clicados. Clique em um número para ver os contatos.

**Limite diário:** existe um limite de e-mails por dia (Campanhas → Limites, só administradores). O que passar do limite sai no dia seguinte. É o controle do aquecimento do domínio.

## Automações

- **A automação começa quando:** tag é adicionada, inscreve-se em uma lista ou campo é alterado. "Executa: Uma vez" ou "Várias vezes".
- **+ Adicionar uma ação:** enviar um email, aguarde, ramificar (Se/Senão), tags, listas, atualizar contato, webhook, iniciar ou finalizar outra automação, vá para.
- O **Se/Senão** abre duas colunas: **Sim** e **Não**.
- Cada passo mostra quantos contatos passaram por ele e quantos estão parados ali.

Os três estados:

| Estado | O que faz |
|---|---|
| Inativa | Não reage a nada. |
| Ensaio | O contato percorre o fluxo, mas nada sai do Hub. Cada passo só é registrado. |
| Ativa | Envia e-mails, chama webhooks e altera contatos de verdade. Só administradores ativam. |

As automações trazidas da ActiveCampaign têm, no topo, a lista de **pendências** de conversão. Resolva as pendências, rode em Ensaio por alguns dias e só então ative (desligando a mesma automação na ActiveCampaign no mesmo momento).

## Integrações

- **Chaves de API:** para Make, Clint e outros sistemas criarem e atualizarem contatos. A chave aparece uma vez só; guarde-a.
- **Webhooks:** avisam um endereço quando o contato se inscreve ou cancela. Mesmos três estados das automações.
- **Hotmart:** regras "quando a Hotmart avisar tal evento → inscrever na lista e aplicar tags".
- **Google Sheets:** lê a planilha de hora em hora. A primeira linha precisa ter os títulos (Email, Nome, Telefone e o nome dos campos).

## Dúvidas comuns

- **"Alterei um contato e a mudança sumiu."** A ActiveCampaign ainda sobrescreve o Hub. Altere lá por enquanto.
- **"A contagem do segmento é diferente da ActiveCampaign."** O Hub só tem os contatos ativos; a ActiveCampaign conta também os inativos em "Total".
- **"A campanha ficou Pausada sozinha."** O provedor recusou o envio. O motivo aparece em vermelho no topo da campanha.
