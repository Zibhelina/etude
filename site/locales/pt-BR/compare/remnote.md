---
title: Etude vs RemNote — Alternativa Open Source e Local-First
description: Comparação honesta entre Etude e RemNote para notas e flashcards: licença open source AGPL-3.0, arquivos locais, PDFs e oclusão de imagem grátis, cards programáveis, FSRS-6 e preços.
kicker: Comparar
kicker-sub: etude vs remnote
last-updated: 2026-12-08
---

# Etude vs RemNote

> **Resumo direto:** Etude e RemNote unem anotações e flashcards com repetição espaçada FSRS. Escolha o **RemNote** se você prefere escrever tudo em tópicos (outliner) onde cada linha vira card automaticamente e quer apps móveis nativos maduros. Escolha o **Etude** se você quer um app **grátis, open source e local-first**, com páginas limpas estilo Notion, PDFs e oclusão de imagem ilimitados de graça, cards programáveis e liberdade para usar sua própria IA.

Muita gente testa o RemNote para parar de alternar entre Notion e Anki, mas esbarra em dois pontos: nuvem fechada e paywalls em funções básicas de estudo (limite de PDFs, oclusão de imagem, modo prova e IA). O Etude resolve o mesmo problema deixando o aplicativo inteiro aberto, offline e gratuito.

## Comparação de recursos

| Recurso | Etude | RemNote |
|---|---|---|
| Plano grátis | US$ 0 para sempre — todos os recursos liberados | Plano grátis (limita PDFs a 3; trava oclusão e modo prova) |
| Planos pagos | Sync E2E + IA opcional: US$ 5 / 10 / 20 mês (ou US$ 40 / 80 / 160 ano) | Pro US$ 8–10/mês; Pro with AI US$ 18–20/mês (25% desconto estudante) |
| Licença | Open source (AGPL-3.0) | Proprietária |
| Armazenamento | SQLite local + pastas Markdown no seu disco | Base em nuvem com cache offline |
| Estilo do editor | Blocos limpos estilo Notion, canvas Excalidraw, Kanban e arquivos locais | Outliner de tópicos aninhados (`Rem`) com sintaxe de card |
| PDFs e oclusão de imagem | Ilimitados no plano grátis | Limitados no grátis; ilimitados no Pro |
| Repetição espaçada | FSRS-6 padrão + datas de prova grátis + algoritmos plugáveis | FSRS e SM-2; agendador de prova só no Pro |
| Tipos de card | 28+ tipos programáveis (matemática, código, mapas, xadrez, acordes, jogos) | Básico, descritor, lacuna, oclusão de imagem e conceito |
| IA | Use grátis sua chave/conta (ChatGPT Plus/Pro, OpenRouter, Claude, Gemini, Ollama) ou créditos | Créditos inclusos nos planos Pro / Pro with AI |
| CLI e agentes externos | 360+ comandos CLI (JSON), servidor MCP (`etude mcp`), ACP | Apenas SDK de plugins |
| Importação do Anki | `.apkg` e `.colpkg` nativos com histórico de revisões | Importa baralhos `.apkg` |
| Celular | App web offline (PWA instalável no iOS e Android) | Apps nativos iOS e Android |

## Onde o Etude se destaca

- **Sem paywall para estudar.** PDFs ilimitados, oclusão de imagem, otimização de pesos do FSRS-6, datas de prova, tipos de card personalizados e canvas são todos grátis para sempre.
- **Arquivos realmente seus.** Abra pastas direto do disco em Markdown e formatos nativos, sem conta obrigatória e sem prender anos de estudo em uma nuvem proprietária.
- **Páginas calmas em vez de árvores infinitas de tópicos.** Se a interface de bullets do RemNote cansa a vista, o Etude entrega páginas em blocos limpas estilo Notion com quadros, Kanban e PDFs.
- **Cards muito além de lacunas.** Gere problemas numéricos novos toda revisão, confira álgebra por equivalência, rode testes de código ou peça para a IA transformar um PDF em mini-game interativo.
- **Traga a IA que você já paga.** Conecte ChatGPT Plus/Pro, Claude, Gemini ou modelos locais no Ollama sem taxa extra.

## Onde o RemNote ainda ganha

- **Criar cards inline no outliner.** Digitar `>>` ou `::` dentro de um tópico e gerar o card no mesmo segundo é o ponto mais forte do RemNote, ótimo para matérias densas de leitura como biologia e medicina.
- **Fluxo maduro de PDF e gravador de aulas.** O RemNote já tem anos de polimento em grifar PDFs direto para tópicos e gravar aulas no plano com IA.
- **Apps nativos no celular.** O RemNote oferece aplicativos nativos consolidados no iOS e Android; o Etude roda no celular pelo app web offline.

## Perguntas frequentes

### O Etude é mais simples e intuitivo do que o RemNote?
Para estudantes que preferem páginas limpas no lugar de listas de tópicos aninhados, sim. Você escreve suas anotações naturalmente (como no Notion) e cria flashcards clicando e digitando — sem programar, sem precisar de sintaxe especial de tópicos e sem travas pagas em PDFs, oclusão de imagem ou datas de prova.

### Oclusão de imagem, PDFs e data de prova são grátis no Etude?
Sim. Todos os recursos de estudo — PDFs ilimitados, oclusão de imagem, FSRS-6, datas de prova e cards programáveis — fazem parte da versão gratuita e open source.

### Posso usar minha própria assinatura de IA sem pagar de novo?
Sim. Você pode entrar com sua conta ChatGPT Plus ou Pro, usar sua chave de API (OpenRouter, Anthropic, OpenAI, Gemini, DeepSeek, Groq) ou rodar um modelo local via Ollama/llama.cpp de graça.

### Se eu sair do Etude, perco meus dados?
Não. Pastas locais ficam como arquivos normais no computador, baralhos exportam em JSON aberto e toda a coleção fica em SQLite padrão com código AGPL-3.0.
