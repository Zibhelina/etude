# Revisão do português brasileiro

O catálogo tem uma primeira tradução completa. O português brasileiro permanece oculto até a revisão e a aprovação. Esta lista orienta a revisão; ela não substitui as pendências individuais em [`pt-BR.review.json`](../locales/pt-BR.review.json).

## Decisões já tomadas

- Manter **deck**, **card**, **note** e **item** em inglês. Para *leech*, usar **card problemático**.
- Seguir o glossário em [`glossary/pt-BR.json`](../glossary/pt-BR.json) e o guia de estilo em [`style/pt-BR.md`](../style/pt-BR.md). Identificadores, sintaxe de código e atalhos de teclado permanecem como no original.
- Usar **página** para *page*, **note** para *note* e manter **canvas**, conforme confirmado por Victor.
- Usar **etiqueta** para *tag* e **modelo** para *template* na interface, preservando a sintaxe literal em código. Para *bury*, a tradução indica que a ocultação é temporária quando o contexto não deixa isso claro.

## O que conferir

1. **Avisos de dados e privacidade:** compare exclusão de conta, recuperação, remoção de senha, consentimento de IA, sincronização e restauração de backups com os fluxos reais. Os prazos, o que é apagado e as consequências irreversíveis precisam estar claros.
2. **Texto de origem a esclarecer:** O original de `settings.page.introDataLocal` diz que cards, histórico e mídia ficam em um arquivo; a seção de dados apresenta separadamente banco e pasta de mídia. O original de `settings.page.introPrivacy` diz que o Etude nunca envia o que a pessoa estuda; os fluxos de IA informam que cards e respostas podem ser enviados ao provedor mediante consentimento. Estes pontos também estão marcados para revisão no catálogo; o inglês não foi alterado nesta tradução.
3. **Cards relacionados:** confira o menu para ocultar os cards de uma note até o próximo dia de estudo, os avisos de cards que restam após remover faces e os avisos irreversíveis ao excluir tipos e seus items.
4. **Números e agendamento:** confira singular e plural, dias e intervalos, cards a revisar, retenção e descrições do FSRS com valores reais. Alguns rótulos curtos dependem do contexto da tela.
5. **Espaço e interação:** confira os campos, menus e botões marcados no arquivo de pendências em desktop e celular. A revisão visual já encontrou e corrigiu cortes na galeria de tipos e na tabela de cards, além de contagens coladas nas estatísticas; outras telas e diálogos ainda precisam ser verificados.
6. **Conteúdo e integração:** confira o Caderno, as notas de etiquetas, nomes dinâmicos, mensagens do Minimi e o texto inserido em links. Conteúdo de exemplo fornecido pela pessoa não é traduzido automaticamente.

## Cobertura visual

Foram capturadas em coleção temporária, em inglês e português, as telas iniciais de biblioteca, exploração, tipos de card, estatísticas, configurações, Market e estudo, em desktop e na interface de celular. O Caderno e Agentes foram capturados no desktop. O Caderno ainda não está disponível no shell de celular; sua rota redireciona para a Biblioteca. O assistente no celular foi capturado em inglês e português pelo botão da barra inferior. A revisão também verificou a galeria corrigida e as tabelas em uma largura intermediária. As capturas não cobrem todos os diálogos, rolagens, fluxos de conta nem todos os tipos de card.

As entradas ainda marcadas em [`pt-BR.review.json`](../locales/pt-BR.review.json) preservam o motivo específico de cada dúvida e devem ser verificadas antes de considerar a revisão concluída.

## Verificação de configurações

As seções de dados, limpeza, privacidade e avaliação por IA foram capturadas em desktop e na interface própria de celular, nos dois idiomas. Os textos sobre mídia não utilizada, cards restantes, backup da pasta de mídia e janela de atividade foram comparados com a interface e o código; suas pendências foram retiradas. A conferência não executou exclusões nem cobre os diálogos de confirmação, conta ou assinatura. As ambiguidades do texto de origem descritas acima continuam pendentes.

O menu de ações de estudo foi verificado em desktop e na interface própria de celular. O rótulo da ocultação no celular usa uma forma curta, pois a dica ao lado já informa que dura até amanhã; ocultar ou suspender a note indica que a ação afeta seus cards.

A criação de quadros kanban usa o idioma da interface para os nomes iniciais de colunas; os nomes ficam salvos como conteúdo do usuário e não mudam ao trocar o idioma. A criação pelo cliente e a exibição no desktop foram verificadas em inglês e português com dados temporários. O aviso de que o Caderno não sincroniza continua sinalizado para revisão do original, pois o Sync inclui notes e pastas.

Os testes de sincronização de pastas confirmam que o aparelho de origem mantém o nome do arquivo em conflitos e que os arquivos permanecem ao interromper a sincronização. Os diálogos de ativação e interrupção foram conferidos em inglês e português com pastas e coleção temporárias; os botões distinguem parar neste computador de encerrar em todos os aparelhos.

Os avisos de perda de acesso, saída e interrupção de compartilhamento foram conferidos na interface com dados simulados e comparados aos testes de compartilhamento e criptografia. Não foi executada nenhuma confirmação de compartilhamento real.

Nas estatísticas com dados de exemplo, o gráfico de intervalos foi conferido no desktop e no shell de celular: seus rótulos agora quebram em linhas para mostrar semanas e meses sem cortes. Também foram conferidos o filtro de etiquetas e as contagens por agendador.

O resumo acessível do calendário de atividade foi verificado no DOM em desktop e celular, com números de semanas, respostas e dias; a conferência com leitor de tela permanece pendente. Os tempos relativos foram verificados no navegador com exemplos de dias, meses e anos.

Os botões de avaliação e a conclusão de uma sessão foram conferidos em desktop e no shell de celular, em inglês e português, com intervalos de meses e anos simulados. Os mesmos valores foram conferidos na lista de cards do deck no desktop e no estudo incorporado em desktop e celular.

Os avisos de exclusão de tipos de card foram conferidos em inglês e português com contagens simuladas para items ativos, arquivados e combinações dos dois; nenhuma exclusão foi confirmada. Os testes do projeto verificam a remoção dos items, cards e histórico associados.

O indicador semanal mantém as letras curtas na tela, mas expõe os nomes completos dos dias na árvore de acessibilidade, junto do estado estudado e de hoje. A árvore foi conferida em inglês e português com dados simulados; ainda falta uma conferência com leitor de tela.

Na apresentação dos planos da loja, `sync.plan.storeEntryDescription` e `sync.plans.tier.basic.feature1` afirmam que a coleção usa criptografia de ponta a ponta sem mencionar a senha. Porém, o fluxo pode iniciar sem senha, com a chave mantida pelo servidor; a senha torna a coleção protegida de ponta a ponta. O comportamento é descrito em `settings-sync.tsx` e exercitado por `test/sync-without-password.test.ts`. Os dois textos permanecem marcados para revisão do original e da tradução antes da liberação.

Na tela de conclusão da apresentação, “Essa foi a apresentação” substitui “Esse foi o tour”. As telas de desktop e celular foram conferidas com um card em coleção temporária; o botão de assistir novamente foi alargado para conter o texto.

A confirmação de exclusão no editor age sobre o item inteiro, incluindo todos os cards gerados e seu histórico. O texto em português explicita essa consequência e foi conferido no diálogo em desktop e celular, sem confirmar a exclusão; `editor.item.deleteTitle` e `editor.item.deleteDesc` continuam marcados porque o original pergunta sobre um único card e precisa ser revisto.

A exclusão de uma pasta de tipos remove também suas subpastas; os tipos dentro delas são movidos para a pasta superior ou ficam sem pasta. Os avisos em português foram corrigidos, inclusive quando não há tipos, e conferidos em desktop e celular com pastas temporárias, sem confirmar exclusões. O original que diz que nada mais muda nesse caso permanece marcado para revisão, pois subpastas vazias também são excluídas.

Os avisos de cards que deixaram de ser gerados foram conferidos em desktop e no shell de celular com um e dois cards, com e sem histórico, ao salvar tipos em coleção temporária. Nenhuma exclusão foi confirmada. A concordância da contagem de revisões foi corrigida; os testes de limpeza verificam a preservação ao salvar e a remoção do histórico ao excluir.

O aviso de exclusão de página compartilhada foi ajustado para funcionar com uma ou várias páginas. O diálogo com uma página interna foi conferido no desktop com compartilhamento simulado, sem confirmar a exclusão; a consequência no fluxo real permanece para revisão.

No Market, o botão de atualização, o avaliador “script + IA”, o aviso de autores ocultos e o resumo de items e tipos foram conferidos em desktop e celular com catálogo e instalação simulados, incluindo contagens de um e dois. A descrição da área de plugins e o acesso à opção de denúncia no menu da página foram conferidos no desktop; nenhuma denúncia ou instalação real foi enviada.

As descrições dos tipos de omissão, matemática e oclusão e a ajuda de associação foram conferidas em desktop e celular com cards de exemplo. Os literais de sintaxe e LaTeX foram preservados; os testes de oclusão confirmam a autoavaliação de áreas sem rótulo. A tela de detalhes ainda diz “um card por item” quando `facesWhen` gera vários e apresenta apenas avaliação por script no tipo de oclusão, embora áreas sem rótulo usem autoavaliação. Essas duas mensagens de origem e a lógica de exibição ficaram marcadas para revisão.

As opções de variação aleatória, limites por face, ocultação de cards irmãos, sequência de acertos e meta de acertos foram conferidas em desktop e celular com um tipo de duas faces. A confirmação de salvar uma predefinição compartilhada também foi conferida com dois decks temporários, sem confirmar o salvamento. A explicação da meta agora identifica a pontuação usada quando o tipo de card não define uma própria.

Nas estatísticas, a comparação das primeiras e últimas rodadas foi escrita por extenso e pode quebrar em linhas; a dica por horário distingue respostas de avaliações. Foram conferidos em desktop e celular a duração de 2 h 06 min, a comparação, os rótulos de atividade e a dica nas duas extremidades do gráfico com valores simulados. As dicas agora se mantêm dentro da área do gráfico.

O selo de agendador de exercício usa “exercício” para acompanhar os textos longos e foi conferido em desktop e celular com dados simulados; a coluna se ajusta ao texto. O botão da tela sem estudos foi conferido com um e 15 cards em coleção temporária. Ele abre a sessão do deck sem limite explícito de dez, portanto a indicação de quantidade inicial continua marcada para revisão no original e em português.

A criação opcional de senha do Sync e a confirmação para removê-la foram conferidas em desktop e celular com status de conta simulados, sem ativar Sync nem remover senha. Os testes com servidor temporário verificam que a chave passa a ficar no servidor ao remover a senha e que uma nova senha cria uma nova chave de recuperação, invalidando a anterior.

Os avisos de armazenamento foram corrigidos: o primeiro começa em 80% inclusive; ao atingir a cota, novas mídias param e revisões e texto só podem continuar enquanto houver margem adicional. No código do servidor, essa margem é limitada e depende da configuração de cobrança; os dois textos originais permanecem sinalizados. Os testes do servidor cobrem tanto a margem quanto sua ausência.

A confirmação de exclusão de conta distingue a assinatura web das assinaturas das lojas: a exclusão solicita o cancelamento da assinatura web, enquanto assinaturas Apple e Google podem continuar sendo renovadas até serem canceladas na loja. O aviso em português também esclarece que os aparelhos são desconectados. Os diálogos foram conferidos com contas e assinaturas simuladas, sem confirmar exclusão; os testes do servidor cobrem o cancelamento web e a preservação de pedidos para registros fiscais. O aviso original da assinatura web permanece sinalizado para revisão.

A introdução de privacidade em português agora informa que a IA pode enviar conteúdo ao provedor escolhido; o original ainda afirma que o Etude nunca envia o conteúdo estudado e permanece sinalizado. Em simulação do diálogo de consentimento do iOS, foram conferidos um e dois provedores diretos, Etude AI e a combinação dos dois; nenhum consentimento foi concedido. Na combinação, o texto detalha apenas o caminho do Etude AI, e essa explicação conjunta continua pendente de revisão no original e no app nativo.

A descrição de privacidade diferencia contagens de uso de relatórios de erros: o filtro remove alguns dados, mas pode deixar nomes de arquivo ou texto sem aspas. A atividade também guarda referências aos locais usados, além de contagens; Sync não a transfere e backups incluem a coleção. Os textos originais que garantem anonimato ou descrevem apenas contagens permanecem sinalizados. A interface foi conferida em desktop e celular; testes com exemplos sintéticos verificaram os filtros e o armazenamento local.

A introdução de dados em português distingue o banco de dados da pasta de mídia. O aviso de autores ocultos usa “publicações” para incluir também cursos e plugins, mantendo explícito que o conteúdo instalado permanece. Ambos foram conferidos em desktop e celular com coleção temporária e autores simulados; as limitações dos textos originais seguem marcadas.

O aviso de exclusão de mídia em português esclarece que outro aparelho sincronizado mantém arquivos que ainda utiliza e pode reenviá-los. O teste de Sync cobre essa exceção e a espera quando uma pasta aberta está indisponível; o aviso original permanece sinalizado. Backups do banco de dados não incluem mídia, enquanto o backup do navegador inclui a pasta de mídia. A restauração do navegador substitui os dados e limpa o estado de Sync, conforme o código; o fluxo completo continua pendente de conferência na interface.

Os avisos de dados e backup agora servem tanto ao navegador quanto aos apps móveis, que usam o mesmo fluxo. A restauração substitui o banco e a mídia e limpa o estado de Sync, mas não todos os dados do navegador; as chaves de API ficam fora do arquivo. A interface e o diálogo foram conferidos em navegador e com plataforma iOS simulada, usando arquivo de teste e cancelando a restauração. A execução real no app nativo e os textos originais continuam pendentes de revisão.

Os textos dos planos e da privacidade do Etude AI agora dizem que a criptografia de ponta a ponta do Sync depende da senha do Sync. A entrada dos planos e o cartão Basic foram conferidos em celular com loja iOS simulada, sem efetuar compra; o teste de Sync cobre os modos com e sem senha. Os originais permanecem sinalizados, assim como a conferência da retenção de dados no serviço de IA.

A descrição de exportação informa que items de decks pagos do Market não entram no pacote; a implementação e os testes também confirmam que histórico e agendamento ficam de fora. As versões local e de navegador foram conferidas no celular sem executar exportação. A ajuda de CSS esclarece que todo @import é removido, e o caminho das chaves é apresentado como padrão, pois ETUDE_HOME pode alterá-lo; os originais seguem sinalizados. Foram revisadas as instruções do cabeçalho Authorization, do MCP em modo somente leitura e do atalho para ocultar os cards da note.

A notificação de perda de acesso ao deck não presume reembolso nem recomenda comprá-lo novamente: o servidor também informa disputa e revogação sem reembolso. A lista distingue disputa e usa um rótulo neutro para os demais casos; os três cenários foram conferidos no celular com respostas simuladas. Os originais e a seleção de rótulos permanecem sinalizados. A ordem de uso de créditos foi conferida no código do servidor e explicitada em português; o fluxo de compra nativo ainda precisa de revisão. Os valores e regiões do Market são configuráveis no servidor, embora os textos os apresentem como fixos; uma falha no envio do e-mail de confirmação também não impede a entrega. Essas diferenças permanecem sinalizadas.

Na página de gerenciamento do deck, o botão de ação agora usa “Arquivar”, enquanto “Arquivados” permanece como nome da seção. O aviso de exportação do deck informa que items de decks pagos do Market ficam de fora. Ambos foram conferidos em desktop e celular com uma coleção temporária, sem arquivar ou baixar; o original da exportação segue sinalizado.

No estudo personalizado, “Cards para estudar hoje” cobre revisões previstas para o dia e cards em aprendizado ou reaprendizado já prontos, conforme o filtro is:due. Nas estatísticas, o botão não sugere que a sessão termine após dez cards; a contagem indica quantos cards novos há no mínimo. As duas telas foram conferidas em desktop e celular com dados temporários; o botão de estatísticas abriu a sessão do deck correto. Os originais permanecem sinalizados.

A mensagem inicial do Caderno em português informa que o Sync pode sincronizar notes e pastas, em vez de afirmar que não há sincronização. Foi conferida no desktop com dados temporários; a rota não abriu no shell de celular usado na simulação. Os testes cobrem sincronização de notes e pastas. As mensagens de conflito de página e arquivo foram comparadas ao algoritmo e aos testes que mantêm ambos os trechos; o original da mensagem inicial permanece sinalizado.

Os avisos de ocultação agora mencionam o próximo dia de estudo, que pode começar no mesmo dia civil. As opções foram conferidas em desktop e celular; a folha de ações do celular passou a quebrar rótulos longos em vez de cortá-los. Os textos originais com “amanhã” continuam sinalizados. A descrição de Permitir tudo explicita que se trata de aprovações; a dica de orientação não promete um momento específico para agentes externos. As auditorias de espanhol, francês e alemão estão registradas em `i18n/review/glossary-proposals.md`.

O consentimento de IA em português esclarece o caminho direto de outros provedores quando aparecem junto ao Etude AI. O diálogo foi conferido em simulação de iOS com provedores direto, hospedado e misto, sem conceder consentimento; a revisão no app nativo, a retenção no serviço e o original seguem pendentes. As propostas de japonês, coreano e chinês foram auditadas e registradas para revisão nativa em `i18n/review/glossary-proposals.md`.

No resumo da sessão do assistente, o rótulo em português identifica chamadas de ferramentas, e a linha permite quebra sem cortar os números. Foi conferido com contagens simuladas em larguras de 320, 390 e 1440 pixels. A contagem exclui chamadas marcadas como consulta; a abrangência do rótulo original e da tradução permanece sinalizada.

O convite para registrar atividade nas estatísticas agora informa que os dados incluem referências aos locais usados e podem aparecer em backups; o texto original permanece sinalizado. Os testes de atividade verificam o armazenamento e a ausência desses registros no Sync.

Os rótulos de chave de acesso para entrar e adicionar uma chave foram conferidos em desktop e celular com contas simuladas, sem iniciar autenticação. No celular, o botão de adicionar fica abaixo da descrição para dar espaço ao texto. A introdução dos planos do Sync também foi conferida nesses formatos; os valores coincidiam com o catálogo consultado em 3 de dezembro de 2026. O texto de preços é fixo e permanece sinalizado para revisão, pois o catálogo pode mudar.

Nas confirmações do assistente, a lista agora diz “Items afetados”, pois também aparece para arquivamento, movimentação e etiquetas. O aviso de desfazer esclarece que depende da cópia anterior e que a restauração da coleção reverte alterações posteriores. O diálogo foi conferido em larguras de celular e desktop com dados simulados, sem executar a ação; os textos originais permanecem sinalizados.

As mensagens de movimentação entre Caderno e pastas usam termos neutros para páginas, pastas e outros conteúdos, identificam “Arquivados” e a lixeira, e não afirmam que uma pasta vazia gerou arquivos. Ao sair de um compartilhamento, a cópia é descrita sem presumir que seja uma única note. As mensagens foram conferidas em notificações simuladas no celular; testes com coleções temporárias verificam arquivamento, lixeira, sincronização de pastas e compartilhamento. No desktop, o fluxo real foi conferido com uma página e uma pasta vazia em coleção e pasta temporárias: a página original foi arquivada, o arquivo retornado foi para a lixeira e a pasta vazia foi criada sem arquivo. A movimentação de duas páginas também foi conferida nos dois sentidos, com as duas notes originais arquivadas e os dois arquivos enviados para a lixeira.

No seletor de ícone do deck, a ilustração de um caderno usa “Anotações e tarefas de casa”, e a de um violão usa “Violão”; “Flashcards” foi mantido. A prévia com contagens grandes e a orientação para imagens foram conferidas em três larguras. As abas agora rolam horizontalmente quando não há espaço, evitando que os nomes se sobreponham.

As setas dos carrosséis usam “Voltar” e “Avançar”, que funcionam com rótulos de diferentes gêneros. Setas indisponíveis nas extremidades ficam ocultas da árvore de acessibilidade. Os nomes dinâmicos e a navegação por teclado foram conferidos no navegador com três rótulos; a conferência com leitor de tela continua pendente.

Nos detalhes de tipos, o português não promete uma quantidade fixa de cards quando as faces podem ser dinâmicas; a contagem de faces padrão não é apresentada como quantidade gerada por item. A descrição de avaliação por script menciona que alguns tipos podem usar autoavaliação, e a de exercício informa que o agendador do deck pode prevalecer. Oclusão, um tipo com faces dinâmicas e um tipo de exercício foram conferidos em desktop e celular com dados temporários. Os originais e a lógica de seleção das descrições continuam sinalizados.

A ajuda de avaliação por IA agora descreve etapas opcionais e custos variáveis. A explicação da prioridade distingue a ordem enviada ao modelo de uma garantia de que ele a seguirá; a ajuda do gerador menciona rng, learner quando disponível e a possibilidade de repetição. As três áreas foram conferidas em desktop e celular com dados temporários. O fluxo de sugestão mantém a alteração no editor até o salvamento, e o avaliador híbrido recorre à IA quando o script não decide, conforme o código e os testes. Os originais com afirmações mais fortes continuam sinalizados.

Na seleção em lote, a contagem é de items; excluir remove cada item, seus cards e o histórico, enquanto arquivar preserva o histórico. O português explicita essas consequências e os textos originais permanecem sinalizados. Reiniciar apaga o agendamento dos cards selecionados, mas mantém suas revisões no Histórico, conforme a implementação.

Os diálogos de recomeçar e excluir foram conferidos em desktop e celular com coleção temporária. As mensagens de ações em lote usam a contagem de items selecionados, inclusive quando a ação afeta cards; o português distingue essas unidades e os originais permanecem sinalizados.

As notificações ao mover e alterar etiquetas também contam items, não cards. Ações com uma coleção temporária confirmaram as mensagens em desktop e celular; os originais permanecem sinalizados.

Na tela inicial do assistente, o deck destacado tem a maior contagem de cards para estudar, mas pode empatar ou ter menos da metade do total. O português não presume maioria; o cenário de 3, 2 e 2 cards foi conferido no celular com dados temporários. O original permanece sinalizado.

Na configuração inicial, a opção sem correção por IA não promete que dados nunca saem do aparelho, pois Sync continua disponível. A explicação dos provedores inclui OpenAI, e a instrução de créditos do OpenRouter contempla solicitações do assistente. Os textos originais, os termos atuais do provedor e o fluxo nativo continuam sinalizados.
