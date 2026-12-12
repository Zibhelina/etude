---
title: Etude vs Anki: flashcards, FSRS e importação
description: Compare Etude e Anki lado a lado: flashcards offline com FSRS-6, datas de prova, exercícios interativos, notas locais e importação .apkg/.colpkg vs complementos do Anki.
kicker: Comparar
kicker-sub: etude vs anki
last-updated: 2026-12-12
---

# Etude vs Anki: flashcards, FSRS e importação

> Os dois apps permitem estudar offline com FSRS. Escolha o Etude para programar revisões antes da prova e resolver problemas interativos junto das notas. Fique no Anki se depende de complementos, do AnkiWeb grátis ou de atualizações de baralhos. Importar cartões não transfere todo o fluxo de estudo.

## Lado a lado

| Recurso | Etude | Anki |
|---|---|---|
| Algoritmo de revisão | FSRS-6 ativado por padrão, otimizador de pesos e algoritmos plugáveis (`drill`, `leitner`, JS próprio) | SM-2 padrão; FSRS embutido (opcional) com otimizador |
| Data de prova | Prazo nativo por baralho puxa revisões para antes da prova + gráfico de previsão | Não nativo (depende de add-ons ou baralhos filtrados) |
| Formato do card | Programas HTML/CSS/JS em sandbox com geradores (números novos a cada revisão) | Templates HTML/CSS/JS (conteúdo estático por padrão) |
| Correção | Autoavaliação, scripts (equivalência matemática, código, mapas, xadrez, acordes), IA ou híbrido | Autoavaliação (`De novo / Difícil / Bom / Fácil`) |
| Respostas abertas e provas | Veredito opcional por IA + feedback curto do que faltou (incluindo escrita à mão/kanji) | Não nativo (via add-ons) |
| Anotações embutidas | Notebook local-first completo (blocos, pastas Markdown, matemática, código, canvas, Kanban, PDFs) | Não tem |
| Compartilhar baralhos | Etude Market (1 clique), pacotes JSON, links e pastas compartilhadas | AnkiWeb (catálogo gigante) e arquivos `.apkg` |
| Importação do Anki | Importação nativa de `.apkg` e `.colpkg` (tipos, baralhos, tags, mídia e histórico) | Formato nativo |
| Computador e web | macOS, Windows, Linux e app web offline completo (`etude.study/app`) | macOS, Windows, Linux e AnkiWeb (só online) |
| Licença | AGPL-3.0 | AGPL-3.0 (PC/AnkiDroid); AnkiMobile fechado |

## Um teste antes de trocar

Exporte um baralho `.apkg` pequeno ou uma coleção `.colpkg`. Siga o [guia de migração](docs/anki-migration) e confira um cartão com áudio, uma lacuna e um modelo personalizado. Compare o histórico antes de abandonar a coleção original.

## Perguntas frequentes

### A importação recebe atualizações?

Não. É uma cópia daquele momento. Scripts de complementos e modelos personalizados podem funcionar de outra forma.

### Preciso pagar ou usar IA para estudar no Etude?

Não. Crie um cartão no [navegador](app/) e revise localmente sem conta. A IA começa desligada. O [Sync](sync) hospedado é opcional e custa US$ 5, 10 ou 20 por mês. Você também pode hospedar o servidor.
