# Revisão do piloto pt-BR (Fase 5)

Catálogo completo com **5.470 / 5.470** chaves traduzidas em [`pt-BR.json`](../locales/pt-BR.json) (0 pendentes) e atualizado com a `main` (`d07a9613`, incluindo exportação `.ics` da Agenda e diálogo de país de cobrança do Market). O português brasileiro permanece oculto (`approved: false` em `src/i18n/locales.ts`) até a sua aprovação.

## Decisões já aprovadas

- Manter **deck**, **card**, **note** e **item** em inglês; usar **card problemático** para *leech*.
- No Caderno, usar **página** para *page*, **note** para *note* e manter **canvas**.
- Usar **etiqueta** para *tag*, **modelo** para *template* na UI (mantendo sintaxe de código literal) e **a revisar** para *due*.
- Seguir o glossário em [`glossary/pt-BR.json`](../glossary/pt-BR.json) e o guia em [`style/pt-BR.md`](../style/pt-BR.md).

## Escolhas abertas para o seu "ok"

Os 157 itens em [`pt-BR.review.json`](../locales/pt-BR.review.json) foram agrupados abaixo: só estas ~11 escolhas de terminologia precisam de decisão sua agora.

| Original (en) | Tradução atual (pt-BR) | Onde aparece / dúvida |
|---|---|---|
| Browse | Explorar | Navegação principal (`shell.nav.browse`) |
| Ask Etude | Perguntar ao Etude | Nome do painel/recurso ou manter "Ask Etude"? |
| View graph | Ver grafo | Barra lateral do Caderno (`shell.sidebar.notes.viewGraph`) |
| Open releases | Abrir versões | Barra de atualização (`shell.update.openReleases`) |
| Top level | Nível principal | Raiz da biblioteca ao mover decks (`decks.move.topLevelOption`) |
| Harness | Ambiente de execução | Configurações de agentes no desktop (`settings.agents.harness.*`) |
| Callout: Note | Observação | Tipo de bloco de destaque no Caderno, para diferenciar de *note* |
| Portal card | card | Contêiner visual de portal no Caderno (`notes.editor.portal.showInCardTitle`) |
| Paste and Match Style | Colar e adaptar estilo | Menu nativo do desktop (`desktop.menu.role.pasteAndMatchStyle`) |
| `[Etude] Finished {n} cards...` | Traduzido em pt-BR | Resumo enviado ao chat (`study.embed.summaryFinished`): acompanhar idioma da UI ou manter em inglês? |
| `checkout` (`npm link`) | Em um checkout | Nota de instalação da CLI via código-fonte (`desktop.command.noteCheckout`) |

## Layout e cobertura visual

- **Galeria lado a lado (`en` × `pt-BR`):** 12 telas no desktop e 11 no shell de celular em `artifacts/i18n-pt-br-review/index.html` (além de diálogos de ações em lote em `artifacts/i18n-pt-br-bulk-review/`). O Caderno ainda redireciona para a Biblioteca no celular.
- **Já corrigido durante a revisão:** quebra de linha na galeria de tipos, cabeçalhos e sobreposição nas estatísticas/histogramas, abas do seletor de ícones com rolagem horizontal, quebra de rótulos na folha de ações de estudo no celular e botão de chave de acesso no celular.
- **Ainda depende de conferência manual/dispositivo real:** fluxos nativos de compra e consentimento de IA no iOS/Android, leitura com leitor de tela (carrosséis, calendário e streak) e as duas novas telas trazidas da `main` (botão Exportar da Agenda e diálogo de país de cobrança no Market).

## Notas sobre o texto original em inglês (não bloqueiam o pt-BR)

Cerca de 65 das 157 marcações em [`pt-BR.review.json`](../locales/pt-BR.review.json) não são dúvidas de tradução, mas divergências encontradas entre o texto original em inglês e o comportamento atual do código. O inglês foi mantido intacto conforme a Fase 2; vale revisar em um PR separado de copy:

- **Privacidade e IA:** `settings.page.introPrivacy` afirma que o Etude nunca envia conteúdo estudado, enquanto os fluxos de IA enviam cards/respostas mediante consentimento; o diálogo misto de consentimento (Etude AI + provedor direto) detalha apenas o caminho hospedado; relatórios de erro e atividade podem guardar nomes de arquivo/referências locais.
- **Dados e backup:** `settings.page.introDataLocal` descreve banco e mídia como "um arquivo", mas a seção de dados os separa; o backup do navegador inclui mídia mas exclui chaves de API; limpeza de mídia sincronizada mantém arquivos em uso em outros aparelhos.
- **Sync e conta:** textos dos planos citam criptografia de ponta a ponta sem mencionar que depende da senha do Sync; aviso de cota começa em 80% inclusive e a margem pós-cota depende da cobrança; exclusão de conta distingue assinatura web de assinaturas Apple/Google.
- **Ações em lote e exclusões:** confirmações e toasts de ações em lote (`editor.browse.*`) e exclusão no editor (`editor.item.delete*`) dizem "card(s)" no inglês, mas contam/afetam items inteiros; exclusão de pasta de tipos também remove subpastas vazias.
- **Estudo e Caderno:** aviso inicial do Caderno diz que não há sincronização, mas o Sync já sincroniza notes e pastas; textos de *bury* falam "amanhã" mesmo quando o próximo dia de estudo começa no mesmo dia civil; botão inicial de estatísticas sugere 10 cards embora abra o deck sem esse limite.

## Próximos passos após aprovação

1. Aplicar os ajustes das escolhas acima e ativar `approved: true` para `pt-BR` em `src/i18n/locales.ts`.
2. Seguir para a **Fase 6**: site (`etude/site/`), fichas das lojas e localização nativa (`etude-mobile/`).
3. Só depois disso abrir o próximo idioma (`es`), aproveitando as pesquisas/glossários preliminares já salvos nas branches `feat/i18n-glossary-*`.
