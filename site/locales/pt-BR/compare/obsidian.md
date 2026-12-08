---
title: Etude vs Obsidian — Notas Locais Open Source + Flashcards
description: Compare Etude e Obsidian: ambos são local-first com arquivos Markdown no disco; veja como o Etude soma código open source (AGPL-3.0), editor visual estilo Notion, flashcards FSRS-6 nativos e agentes de IA.
kicker: Comparar
kicker-sub: etude vs obsidian
last-updated: 2026-12-08
---

# Etude vs Obsidian

> **Resumo direto:** Etude e Obsidian compartilham a filosofia local-first: seus arquivos ficam no seu próprio computador, funcionam offline e não exigem conta. Escolha o **Obsidian** pelo minimalismo em Markdown puro, pelo grafo interativo de links e pelos mais de 2.000 plugins da comunidade. Escolha o **Etude** se você quer código **open source (AGPL-3.0)**, um editor visual em blocos estilo Notion sobre as mesmas pastas Markdown, flashcards **FSRS-6** nativos e agentes de IA embutidos sem montar gambiarra de plugins.

Na prática você nem precisa migrar tudo para testar: o Etude abre pastas locais de arquivos `.md` direto no disco, então dá para abrir o mesmo cofre do Obsidian sem quebrar seus arquivos.

## Comparação de recursos

| Recurso | Etude | Obsidian |
|---|---|---|
| Filosofia de arquivos | Local-first: SQLite + pastas Markdown e arquivos nativos no disco | Local-first: arquivos Markdown puros no disco |
| Abre a mesma pasta? | Sim — edita cofres `.md` direto no lugar | Sim |
| Licença | **Open source (AGPL-3.0)** | Proprietária (código fechado) |
| Experiência do editor | Editor visual em blocos estilo Notion (colunas, callouts, toggles, tabelas, KaTeX, código) | Editor live preview focado em sintaxe Markdown |
| Quadros e lousas | Canvas Excalidraw, Kanban e PDFs embutidos | Canvas e PDFs nativos (Excalidraw/Kanban via plugins) |
| Repetição espaçada | Motor **FSRS-6** nativo, datas de prova, estatísticas e 28+ cards interativos | Apenas via plugins (cards simples, sem motor de provas) |
| Cards programáveis | Cards HTML/CSS/JS em sandbox com correção por script e IA | Não nativo |
| IA e agentes | Painel Ask nativo, ACP (Claude Code, Codex, Gemini CLI), MCP e 360+ comandos CLI | Via plugins de terceiros |
| Customização da interface | 5 presets de workspace, ocultar abas com botão direito, 7 temas + CSS ao vivo + plugins declarativos (**Interface Studio** + Modo Seguro), 18 idiomas | Snippets CSS, temas e plugins da comunidade |
| Plugins da comunidade | Sistema de plugins inicial + Market de decks, cards, cursos e temas | Catálogo maduro com 2.000+ plugins |
| Visualização em grafo | Não tem | Grafo interativo clássico de backlinks |
| Sync criptografado | Sync E2E opcional: US$ 5 (2 GB) · US$ 10 (20 GB) · US$ 20 (100 GB) + IA, ou auto-hospedado grátis | Obsidian Sync: US$ 4–5 (1 GB) · US$ 8–10 (10 GB), servidor fechado |
| Preço base | Grátis para sempre (pessoal e comercial) | Grátis para sempre (licença comercial opcional de apoio) |
| Celular | App web offline (PWA instalável no iOS e Android) | Apps nativos iOS e Android |

## Onde o Etude se destaca

- **Realmente open source e feito para ampliar seu controle.** O Obsidian é local-first, mas tanto o app quanto o servidor de Sync têm código fechado. No Etude, tanto o aplicativo quanto o servidor de Sync são open source (AGPL-3.0), e cada camada — presets de workspace, barra lateral, temas, plugins declarativos de layout (Interface Studio + Modo Seguro `Ctrl+Shift+Alt+0`), tipos de card e agendadores — evolui para ampliar a flexibilidade do usuário em vez de prendê-lo.
- **Estudo completo sem caçar plugin.** Transformar o Obsidian em um substituto do Anki costuma exigir costurar vários plugins (ou sincronizar para fora). O Etude já traz FSRS-6, curva de esquecimento, previsão de prova, importação `.apkg` e 28+ cards interativos prontos de fábrica.
- **Visual limpo estilo Notion em cima de arquivos locais.** Colunas, callouts, toggles, tabelas, matemática KaTeX, pseudocódigo numerado, Kanban e Excalidraw funcionam bem sem editar snippets de CSS.
- **Feito para agentes de IA desde a base.** Toda ação da interface existe na CLI (JSON) e no servidor MCP (`etude mcp`), permitindo que agentes leiam notas, criem baralhos validados e façam revisões no chat com segurança.
- **Mais espaço no Sync e opção auto-hospedada.** O Sync começa em 2 GB (Basic), 20 GB (Plus) ou 100 GB (Max) com criptografia E2E e créditos de IA — ou rode seu próprio servidor de graça.

## Onde o Obsidian ainda ganha

- **Ecossistema de plugins.** Com mais de 2.000 plugins (Dataview, Templater, Omnisearch, Zotero e outros), o Obsidian se adapta a quase qualquer fluxo de notas imaginável.
- **Disciplina em Markdown puro e grafo.** Tudo fica estritamente em texto plano, com um grafo rápido para explorar conexões entre milhares de notas.
- **Apps móveis nativos maduros.** Os apps de iOS e Android do Obsidian são nativos e muito bem polidos.

## Perguntas frequentes

### O Etude é mais intuitivo do que o Obsidian se eu não quiser mexer com Markdown ou plugins?
Sim. Você não precisa decorar sintaxe de Markdown, instalar plugins da comunidade nem editar CSS para ter notas bonitas, tabelas, callouts, quadros Kanban, canvas Excalidraw e flashcards de repetição espaçada. Tudo funciona de forma visual pronta de fábrica, sem programar — mantendo seus arquivos `.md` normais no seu próprio computador.

### Posso abrir meu cofre atual do Obsidian no Etude?
Sim. O Etude abre pastas locais direto no disco e edita arquivos `.md` padrão no próprio lugar, mantendo suas pastas intactas. Páginas com blocos exclusivos ficam em arquivos `.etude` ao lado do Markdown.

### Existe opção gratuita de sincronização auto-hospedada?
Sim. Além de sincronizar pastas com Syncthing, git, Dropbox ou Tailscale, o servidor oficial do Etude Sync (com criptografia de ponta a ponta) é open source e gratuito para rodar no seu PC ou VPS.

### O Etude é só para anotações ou para revisão ativa?
Para os dois, com foco em **lembrar e praticar**. Se o seu objetivo principal é arquivar referências, o Obsidian brilha. Se você quer anotar *e* dominar o conteúdo até a prova (matemática, código, idiomas, música), o Etude fecha o ciclo inteiro em um só app.
