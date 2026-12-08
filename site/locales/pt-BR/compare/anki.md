---
title: Etude vs Anki — Alternativa Open Source ao Anki
description: Compare Etude e Anki lado a lado. Ambos são open source (AGPL-3.0) com repetição espaçada FSRS; veja como o Etude soma interface limpa, cards interativos, correção por IA, notas locais e importação .apkg.
kicker: Comparar
kicker-sub: etude vs anki
last-updated: 2026-12-08
---

# Etude vs Anki

> **Resumo direto:** Tanto o Etude quanto o Anki são apps grátis, open source (AGPL-3.0) e local-first de repetição espaçada com FSRS. Escolha o **Anki** pela biblioteca de 15 anos de baralhos prontos, add-ons antigos e apps nativos de celular com AnkiWeb grátis. Escolha o **Etude** pela interface moderna e intuitiva, cards programáveis com correção automática ou por IA, agendamento por data de prova, Notebook embutido e agentes de IA — mantendo seus baralhos do Anki.

O Anki provou que repetição espaçada vence reler resumo. O Etude preserva essa mesma base (`FSRS-6`, banco SQLite local, liberdade total de customização, licença AGPL-3.0) e atualiza o que um flashcard — e um ambiente de estudo — podem ser.

## Comparação de recursos

| Recurso | Etude | Anki |
|---|---|---|
| Algoritmo de revisão | FSRS-6 ativado por padrão, otimizador de pesos e algoritmos plugáveis (`drill`, `leitner`, JS próprio) | SM-2 padrão; FSRS embutido (opcional) com otimizador |
| Data de prova | Prazo nativo por baralho puxa revisões para antes da prova + gráfico de previsão | Não nativo (depende de add-ons ou baralhos filtrados) |
| Formato do card | Programas HTML/CSS/JS em sandbox com geradores (números novos a cada revisão) | Templates HTML/CSS/JS (conteúdo estático por padrão) |
| Correção | Autoavaliação, scripts (equivalência matemática, código, mapas, xadrez, acordes), IA ou híbrido | Autoavaliação (`De novo / Difícil / Bom / Fácil`) |
| Respostas abertas e provas | Veredito opcional por IA + feedback curto do que faltou (incluindo escrita à mão/kanji) | Não nativo (via add-ons) |
| Anotações embutidas | Notebook local-first completo (blocos, pastas Markdown, matemática, código, canvas, Kanban, PDFs) | Não tem |
| Onboarding e curva inicial | Primeiro acesso guiado com 5 presets (*Flashcards Simples* a *Estudo Completo*), 3 níveis de conforto, passos puláveis, teste web offline sem conta, 18 idiomas | Configuração inicial íngreme; iniciantes costumam precisar de tutoriais e add-ons |
| Interface e customização | UI limpa claro/escuro, 7 temas nativos, ocultar abas com botão direito, CSS ao vivo, plugins de interface (**Interface Studio** + Modo Seguro `Ctrl+Shift+Alt+0`), atalhos personalizáveis | Interface Qt clássica e utilitária; customização depende de add-ons de terceiros |
| Agentes e automação | 360+ comandos CLI (JSON), servidor MCP (`etude mcp`), ACP e painel Ask embutido | Add-ons em Python / plugin AnkiConnect |
| Compartilhar baralhos | Etude Market (1 clique), pacotes JSON, links e pastas compartilhadas | AnkiWeb (catálogo gigante) e arquivos `.apkg` |
| Importação do Anki | Importação nativa de `.apkg` e `.colpkg` (tipos, baralhos, tags, mídia e histórico) | Formato nativo |
| Sync na nuvem | Sync E2E opcional (a partir de US$ 5/mês) ou auto-hospedagem / pasta grátis | AnkiWeb grátis (não é criptografado ponta a ponta) |
| Computador e web | macOS, Windows, Linux e app web offline completo (`etude.study/app`) | macOS, Windows, Linux e AnkiWeb (só online) |
| Celular | App web offline instalável na tela inicial do iOS e Android | AnkiDroid nativo (grátis) e AnkiMobile iOS (US$ 24,99) |
| Licença | AGPL-3.0 | AGPL-3.0 (PC/AnkiDroid); AnkiMobile fechado |

## Onde o Etude se destaca

- **Prática ativa de verdade, não só decoreba.** Frente e verso funciona bem para vocabulário, mas mal para cálculo, algoritmos, química, xadrez ou teoria musical. No Etude, os cards sorteiam novos números a cada revisão, aceitam qualquer expressão matemática equivalente (`x(x+1)` = `x^2+x`), rodam testes de código, tocam áudio de piano e corrigem kanji ou demonstrações com IA.
- **Foco em praticar, não em criar cards.** Jogue seus slides, capítulo ou PDF no Ask Etude (ou conecte Claude Code / Codex no `etude mcp`) para gerar pacotes validados, dividir cards difíceis e ver seus pontos fracos em `etude stats weak`.
- **Acessível desde o primeiro minuto, customizável sem limite.** Teste direto no navegador sem conta, escolha o preset *Flashcards Simples* no onboarding, esconda abas com o botão direito e use em 18 idiomas — sem instalar dez add-ons só para ter modo escuro, tipografia legível, mapa de constância, curva de esquecimento, previsão de prova ou oclusão de imagem. Quando quiser personalizar mais fundo, edite CSS ao vivo ou reestruture layouts no Interface Studio com Modo Seguro (`Ctrl+Shift+Alt+0`).
- **Seu espaço evolui sem te prender.** Seus baralhos e notas ficam em SQLite local e arquivos Markdown/`.etude` imunes a queda de serviço, e cada camada (barra lateral, temas, plugins de UI, cards, agendadores `schedule.js`, provedores de IA) é adaptável sob AGPL-3.0 — com 32 releases públicos em 6 semanas (`v2.0.0` → `v3.8.0`).
- **Notas e baralhos no mesmo lugar.** Mantenha resumos, diagramas, Kanban e PDFs ao lado dos flashcards correspondentes, tudo salvo localmente no seu computador.
- **Migração sem dor.** Importe `.apkg` e `.colpkg` mantendo tags, áudio, imagens, templates e todo o histórico de revisões.

## Onde o Anki ainda ganha

- **Ecossistema de decks prontos.** São mais de 15 anos de baralhos comunitários enormes (como AnKing para medicina e decks de idiomas). Você pode importar `.apkg` no Etude, mas decks muito antigos que dependem de add-ons específicos ainda rodam mais redondos no Anki.
- **Sync centralizado gratuito.** O AnkiWeb sincroniza de graça (financiado pelos US$ 24,99 do app de iOS). O Etude tem auto-hospedagem e sync por pasta grátis (como Syncthing), enquanto o Sync hospedado com criptografia E2E começa em US$ 5/mês.
- **Apps móveis nativos e add-ons legados.** AnkiDroid e AnkiMobile têm anos de estrada no celular, além de centenas de add-ons de nicho em Python.

## Perguntas frequentes

### O Etude é mais intuitivo do que o Anki — e preciso saber programar?
Para a maioria dos estudantes, sim, e **você nunca precisa saber programar**. O Etude abre na hora no navegador (`etude.study/app/`) sem conta nem instalação, traz onboarding pulável com 5 presets (incluindo *Flashcards Simples* sem abas extras) e 18 idiomas, além de estatísticas modernas, temas claro/escuro, oclusão de imagem grátis, datas de prova e FSRS-6 já ligados por padrão — sem precisar assistir tutoriais longos, instalar add-ons ou mexer em HTML. Quando quiser customizar mais, o botão direito esconde qualquer tela da barra lateral, 7 temas + CSS ao vivo + plugins declarativos (**Interface Studio**) moldam a interface com Modo Seguro (`Ctrl+Shift+Alt+0`), e cards e agendadores `schedule.js` permanecem abertos sob AGPL-3.0.

### Importar meu baralho do Anki mantém o histórico de revisões?
Sim. O Etude lê arquivos `.apkg` e `.colpkg` preservando baralhos, sub-baralhos, tags, tipos de nota, imagens, áudio e revisões anteriores para o FSRS-6 continuar de onde você parou.

### O Etude usa o algoritmo FSRS igual ao Anki?
Sim — o **FSRS-6** já vem ativado por padrão no Etude, com otimização de pesos baseada no seu histórico, herança de configurações na árvore de baralhos e ajuste automático para datas de prova.

### Sou obrigado a usar IA no Etude?
Não. A IA é 100% opcional e fica desligada até você ativar. A maioria dos cards interativos (matemática, cálculo numérico, testes de código, mapas, tabela periódica, xadrez, acordes) corrige offline com scripts determinísticos.

### O Etude funciona no iPhone sem pagar US$ 24,99?
Sim: o app web completo em [etude.study/app](app/) é grátis, funciona offline e pode ser adicionado à tela inicial do iOS e Android. Apps móveis nativos ainda não estão nas lojas públicas — se um cliente nativo maduro for prioridade hoje, AnkiDroid e AnkiMobile ainda estão à frente.
