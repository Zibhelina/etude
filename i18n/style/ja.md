# Guia de estilo ja — proposta para revisão nativa

Este guia e `i18n/glossary/ja.json` são propostas não aprovadas. Um revisor nativo de japonês deve revisar o glossário, o guia, as traduções e as telas antes de o idioma ser habilitado ou publicado. Os termos ainda sem proposta aparecem como `null` no glossário.

- Propor um tom claro, direto e respeitoso. Avaliar com o revisor nativo o uso consistente de **です／ます** nas explicações e de comandos curtos e naturais nos botões; não traduzir o inglês palavra por palavra.
- Usar os termos do glossário com consistência e respeitar o sentido em cada tela. O Anki usa **ノート** para um conceito próximo do item do Etude; o nome da nota ou página do Etude Notes deve ser escolhido em conjunto com o revisor para evitar ambiguidade. Os termos para *due* e *overdue* também dependem do contexto.
- **定着しにくいカード** é a terminologia registrada do Anki para *leech*: confirmar se ela descreve o comportamento do Etude e não confundir com **難しい**, a nota de resposta *Hard*. Diferenciar a exclusão temporária de hoje da suspensão até reativação.
- Manter Etude, Etude Sync, Etude Notes, Market, FSRS e nomes de serviços. Não traduzir atalhos, comandos, variáveis, endereços, caminhos, sintaxe de código nem conteúdo criado por pessoas.
- Preservar `{name}`, tags e variáveis do catálogo. O japonês usa a categoria plural `other` do `Intl.PluralRules`; reorganizar a frase inteira conforme a gramática, sem depender da ordem inglesa ou de concatenação de fragmentos.
- Usar os formatadores do idioma para datas, horas, números e moeda; não montar datas por partes. Revisar pontuação, glifos, fontes, quebras de linha e legibilidade de textos CJK em telas estreitas com o revisor nativo.
- Quando houver espaço restrito, testar a interface antes de encurtar. Registrar dúvidas, ambiguidades e textos truncados para revisão; não sacrificar o significado para cumprir uma estimativa de caracteres.
- Na revisão de cada lote, comparar o contexto e a função do texto com o original, especialmente em mensagens de exclusão, privacidade, sincronização e ações irreversíveis.

As fontes indicadas no glossário são entradas verificadas do Anki. Termos sem equivalente direto verificado não devem ser inferidos como uso do Anki; a escolha exige revisão nativa.
