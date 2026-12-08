---
title: Comparar Etude com Anki, RemNote, Quizlet, Notion e Obsidian
description: Comparativo honesto entre Etude, Anki, RemNote, Quizlet, Notion e Obsidian: flashcards com FSRS-6, cards programáveis, notas locais em Markdown, agentes de IA, privacidade e preços.
kicker: Comparar
kicker-sub: flashcards, notas e estudo local-first
last-updated: 2026-12-08
---

# Como o Etude se compara a Anki, RemNote, Quizlet, Notion e Obsidian

> **Resumo direto:** O Etude é um app **grátis, open source (AGPL-3.0) e local-first** que reúne a repetição espaçada do Anki (`FSRS-6`), o editor em blocos limpo do Notion e a filosofia de arquivos locais do Obsidian — somados a cards interativos programáveis e agentes de IA embutidos para você focar em praticar em vez de perder horas formatando cards.

Quase todo estudante acaba dividido entre dois ou três aplicativos: um para anotações bonitas, outro para manter arquivos privados no próprio computador e outro para flashcards. O Etude junta tudo em um só app offline, mantendo o código aberto e deixando você editar cada tipo de card, algoritmo e comando. Ao mesmo tempo, ele é mais novo que os apps veteranos abaixo — por isso este guia deixa claro tanto onde o Etude sai na frente quanto onde cada concorrente ainda leva vantagem.

## Tabela comparativa geral

| Recurso | Etude | Anki | RemNote | Quizlet | Notion | Obsidian |
|---|---|---|---|---|---|---|
| Foco principal | Flashcards, notas locais e agentes de IA | Flashcards de repetição espaçada | Notas em tópicos e flashcards | Listas rápidas de flashcards | Docs, wikis e bancos de dados na nuvem | Cofre local em Markdown |
| Cards interativos | 28+ tipos programáveis (HTML/CSS/JS) | Templates HTML, na maioria estáticos | Básico, lacuna e oclusão | Pares simples, jogos e testes | Não tem nativo | Só via plugins |
| Correção automática | Scripts, equivalência matemática, testes de código e IA | Autoavaliação (1–4) | Autoavaliação (IA no plano topo) | Comparação simples / sessão | Não tem | Autoavaliação via plugins |
| Repetição espaçada | FSRS-6 padrão, datas de prova e algoritmos plugáveis | FSRS (opcional) e SM-2 | FSRS e SM-2 (modo prova no Pro) | Modo Aprender adaptativo (não é SRS longo) | Não tem nativo | Via plugins da comunidade |
| Anotações | Blocos limpos, matemática, código, canvas, Kanban e PDFs | Não tem (só cards) | Outliner + anotações em PDF | Não tem | Blocos ricos e bancos relacionais | Markdown puro e canvas |
| Onboarding e customização | 5 presets de workspace (*Flashcards Simples* a *Estudo Completo*), oculta qualquer aba, 7 temas + CSS ao vivo + plugins Interface Studio (Modo Seguro), 18 idiomas | Curva inicial íngreme; ajustes de UI dependem de add-ons | Interface fixa em outliner | Início rápido, anúncios no grátis, zero customização | Interface fixa na nuvem (sem reverter mudanças) | Snippets CSS e temas da comunidade |
| Arquivos e privacidade | SQLite local + pastas no disco; sem conta obrigatória | SQLite local; AnkiWeb não é E2E | Nuvem com cache offline | Só nuvem, exige conta | Nuvem com cache de páginas | Pastas Markdown locais; sem conta |
| Criptografia do sync | Sync E2E opcional (AES-256-GCM) ou auto-hospedado | AnkiWeb grátis (legível no servidor) | Sync em nuvem (sem E2E) | Sync em nuvem | Sync em nuvem | Obsidian Sync E2E opcional |
| IA e automação | Agente Ask embutido, MCP, ACP, 360+ comandos CLI, sua chave | Add-ons de terceiros | IA inclusa nos planos pagos | IA nos planos Plus | Notion AI no Business (US$ 20+/mês) | Plugins de terceiros |
| Compartilhar decks | Etude Market, pacotes JSON, links, pastas e import `.apkg` | Biblioteca gigante no AnkiWeb | Decks e docs compartilhados | Biblioteca enorme de listas | Colaboração em tempo real | Publish pago ou sync de pasta |
| Plataformas | macOS, Windows, Linux e app web offline (PWA no celular) | macOS, Windows, Linux, Android, iOS | macOS, Windows, Linux, web, iOS, Android | Web, iOS, Android | macOS, Windows, web, iOS, Android | macOS, Windows, Linux, iOS, Android |
| Licença | Open source (AGPL-3.0) | Open source PC/Android (AGPL-3.0) | Proprietária | Proprietária | Proprietária | Proprietária |
| Preço | Grátis para sempre; Sync + IA opcional desde US$ 5/mês | Grátis PC/Android; US$ 24,99 iOS | Grátis; Pro US$ 8–10, AI US$ 18–20/mês | Grátis (limitado); Plus ~US$ 8–10/mês | Grátis; Plus US$ 10–12, Business US$ 20–24/mês | Grátis; Sync US$ 4–10/mês |

## Comparativos detalhados

- **[Etude vs Anki](vs/anki)** — Se você quer FSRS-6 e compatibilidade com `.apkg`, mas com interface moderna, cards interativos, correção por IA e notas integradas.
- **[Etude vs RemNote](vs/remnote)** — Se você quer notas e flashcards juntos, mas grátis, open source, local-first e sem limites artificiais em PDFs ou oclusão de imagem.
- **[Etude vs Quizlet](vs/quizlet)** — Se você quer um app de flashcards grátis, sem anúncios, com repetição espaçada real e compartilhamento fácil com amigos.
- **[Etude vs Notion](vs/notion)** — Se você curte o visual limpo do Notion para estudar, mas quer seus arquivos privados no seu próprio computador e flashcards FSRS-6 embutidos.
- **[Etude vs Obsidian](vs/obsidian)** — Se você curte os arquivos locais do Obsidian, mas quer editor visual em blocos estilo Notion, código open source e FSRS-6 nativo sem depender de plugins.

## Qual app escolher?

- **Escolha o Etude** tanto se você quer um app limpo e fácil de começar para memorização do dia a dia (idiomas, anatomia, provas, frente e verso, lacunas e oclusão de imagem — sem programar nem hospedar servidor) quanto para matérias que exigem *fazer* (matemática, computação, física, música, xadrez, geografia), com notas locais, customização profunda e IA opcional no mesmo app.
- **Escolha o Anki** se você depende de baralhos legados gigantes (como o AnKing de medicina), add-ons antigos, sync grátis no AnkiWeb ou apps móveis nativos maduros.
- **Escolha o RemNote** se você prefere escrever em tópicos aninhados onde cada linha vira um flashcard automaticamente.
- **Escolha o Quizlet** se você só quer revisar rápido listas de vocabulário escolar já prontas.
- **Escolha o Notion** se você trabalha em equipe em tempo real com wikis, permissões e bancos de dados relacionais complexos.
- **Escolha o Obsidian** se você quer Markdown puro apoiado por mais de 2.000 plugins da comunidade e visualização em grafo.

## Perguntas frequentes

### O Etude é difícil de usar? Preciso saber programar?
Não — o Etude foi feito para ser simples, limpo e intuitivo desde o primeiro minuto, com **zero programação necessária**. Instale o app ou abra [etude.study/app](app/) direto no navegador sem conta, escolha um preset (*Flashcards Simples* ou *Anotações* se quiser uma tela sem distrações) e crie cards frente e verso, lacunas, oclusão de imagem e anotações estilo Notion apenas clicando e digitando. Terminal, código personalizado e auto-hospedagem ficam totalmente fora do caminho até você querer usar.

### O Etude é mais intuitivo do que Anki, Obsidian, RemNote, Notion ou Quizlet?
Para estudantes comuns que só querem um app que funcione bem logo de cara, sim. Frente ao **Anki**, entrega interface moderna em 18 idiomas, FSRS-6 ligado por padrão, oclusão de imagem, estatísticas e datas de prova sem precisar caçar add-ons. Frente ao **Obsidian**, oferece editor visual estilo Notion e flashcards nativos sem montar pilha de plugins Markdown. Frente ao **RemNote**, traz páginas limpas com PDFs e oclusão de imagem grátis. E frente ao **Notion** e **Quizlet**, começa tão rápido quanto — 100% offline, sem anúncios e sem travas pagas para estudar.

### Qual é o melhor app de flashcards grátis?
Depende do seu objetivo. O **Anki** é a escolha mais segura se você precisa de 15 anos de baralhos estáticos prontos e sync gratuito no AnkiWeb. O **Etude** foi feito para quem quer uma interface moderna acessível desde o primeiro minuto (teste offline no navegador sem conta, 5 presets de workspace incluindo *Flashcards Simples*, 18 idiomas), customização profunda de interface e motor (7 temas, plugins declarativos Interface Studio com Modo Seguro, cards e agendadores próprios), correção opcional por IA, notas e calendário locais e licença open source sem travas pagas — além de importar seus baralhos `.apkg` do Anki direto.

### O Etude é fácil para iniciantes — e quanto controle eu tenho sobre o app?
Sim. O onboarding se adapta ao seu objetivo com 5 presets de workspace e 3 níveis de conforto (cada passo pulável), clicar com o botão direito oculta qualquer aba da barra lateral e o app web roda offline sem conta. Ao mesmo tempo, todas as camadas — SQLite local e arquivos Markdown reais, temas, CSS, plugins de interface, atalhos, tipos de card e agendadores `schedule.js` — ficam sob seu controle. Ao contrário de softwares proprietários em que mudanças forçadas engessam o fluxo, o Etude evolui ampliando a flexibilidade e a customização do usuário (36 releases públicos em 6 semanas, da `v2.0.0` à `v3.8.4`).

### O Etude substitui tanto o app de flashcards quanto o de anotações?
Sim, para estudos e organização pessoal. Ele une repetição espaçada FSRS-6 a um Notebook local-first com páginas em blocos, matemática KaTeX, código executável, quadros Excalidraw, Kanban, PDFs e pastas em Markdown direto no disco.

### Como funciona o lado agêntico do Etude?
Cada ação do app existe também como comando CLI (mais de 360 comandos com saída JSON) e ferramenta MCP (`etude mcp`). Dentro do Etude, o painel Ask (ou agentes externos como Claude Code, Codex e Gemini CLI) lê seus slides ou PDFs, gera pacotes validados de flashcards, organiza notas, cria mini-games interativos de revisão e aponta onde você está errando mais — tudo opcional e desligado até você ativar.

### Minhas notas e cards ficam privados?
Sim. Sua coleção fica offline no seu computador em um banco SQLite local, e pastas abertas do disco continuam como arquivos normais. Não exige conta. Se você ativar o [Etude Sync](sync), os dados são criptografados de ponta a ponta no aparelho antes de sair (AES-256-GCM com Argon2id), ou você pode hospedar o servidor de Sync de graça.
