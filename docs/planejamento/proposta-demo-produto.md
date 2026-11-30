# Proposta de produto: demo do Crivo

**Status:** rascunho para discussão. Não aprova publicação nem altera o escopo técnico dos marcos.

## Objetivo

Apresentar o Crivo como uma ferramenta de auditoria de sites que permite escolher áreas de
análise, acompanhar uma execução e revisar evidências em um relatório. A demo deve mostrar o
produto funcionando sem prometer conformidade, nota geral ou cobertura que o motor não mediu.

## Público inicial

- Pessoas responsáveis por sites e lojas virtuais.
- Equipes de desenvolvimento, qualidade e acessibilidade.
- Profissionais que precisam localizar achados e encaminhar uma revisão técnica.

## Escopo recomendado para a demo

### 1. Landing pública

- Explicar em linguagem direta o que o Crivo observa e o que não consegue concluir.
- Mostrar acessibilidade como parte fixa de toda análise e listar separadamente os módulos
  opcionais já existentes: segurança, e-mail e domínio, privacidade, SEO técnico, tracking,
  e-commerce, desempenho e pacote Educação/eMAG.
- Identificar o painel visual do relatório como exemplo ilustrativo.
- Informar que o acesso às análises é por convite enquanto não houver cadastro público.
- Oferecer uma demonstração de relatório com dados controlados, sem expor dados de clientes.

### 2. Acesso controlado

- Manter contas criadas pelo administrador na primeira demo.
- Explicar como solicitar acesso sem criar um formulário ou integração de e-mail nesta etapa.
- Mostrar erros de autenticação sem revelar se uma conta existe.

### 3. Nova análise, em etapas claras

1. Informar a URL e o número de páginas.
2. Apresentar acessibilidade como incluída e os módulos opcionais agrupados por finalidade.
3. Explicar dependências e limites junto dos controles: por exemplo, inspeção de PDF depende do
   pacote Educação/eMAG.
4. Confirmar autorização antes de iniciar.

O formulário deve impedir envio inválido, evitar solicitações duplicadas e permitir revisão do
escopo antes da execução.

### 4. Acompanhamento e histórico

- Mostrar fila, execução, conclusão, falha e conclusão parcial com texto e ícone, sem depender
  somente de cor.
- Para cada análise, exibir domínio, data, módulos, número de páginas e ação disponível.
- Usar uma apresentação responsiva que substitua a tabela densa no celular.
- Incluir estado vazio, erro recuperável e instrução prática para o próximo passo.

### 5. Relatório e compartilhamento

- Dar acesso rápido ao HTML e ao PDF executivo disponíveis.
- Manter separados os resultados de acessibilidade, desempenho e diagnóstico ampliado.
- Mostrar cobertura, itens não verificados, revisão humana necessária, método e limitações.
- Permitir remover uma análise e seus arquivos.
- Manter relatórios privados por padrão; explicar que qualquer pessoa com um link compartilhado
  pode acessá-lo e oferecer expiração e revogação.

## Fluxo principal

Conhecer o Crivo → ver módulos e limites → acessar por convite → configurar a análise → confirmar
autorização → acompanhar a execução → revisar relatório e pendências → compartilhar, se necessário.

## Direção de interface

- Fundos de cada faixa ocupam toda a largura da janela.
- Conteúdo permanece alinhado a um grid central consistente, com largura máxima de 1200–1280 px
  e margens confortáveis em telas pequenas.
- Flat design com cores sólidas, tipografia, espaço em branco e divisórias para organizar as
  áreas. Evitar sombras decorativas e coleção de cartões independentes.
- Aplicar o mesmo grid à landing, cabeçalho, painel, formulários e páginas do relatório.
- Destacar visualmente o que está incluído, o que é opcional e o que exige revisão humana.

## Requisitos de qualidade da demo

- Fluxo inteiro operável por teclado, foco visível e link para pular ao conteúdo.
- Hierarquia semântica, rótulos associados, instruções ligadas aos campos e mensagens de estado
  anunciadas por tecnologia assistiva.
- Contraste de texto, controles e foco verificado; zoom e reflow sem rolagem horizontal.
- Estados de carregamento, vazio, sucesso, parcial e erro desenhados e verificados.
- Nenhuma nota geral inventada, selo de conformidade ou frase que trate ausência de achados como
  aprovação do site.
- A amostra do relatório deve ser identificada como demonstração e não conter dados pessoais.

## Hospedagem: decisão posterior

### Recomendação técnica

Quando chegar a hora de publicar, preferir **`crivo.cassiodourado.tech`**. O servidor usa hoje
caminhos absolutos (`/entrar`, `/painel`, `/estilo.css` e `/auditorias/...`). O caminho
`cassiodourado.tech/crivo` exigiria suporte explícito a prefixo em rotas, links, redirecionamentos,
cookies, CSP e publicação dos relatórios.

Não configurar DNS nem publicar nesta etapa. A escolha do subdomínio fica como recomendação,
pendente da decisão de hospedagem.

### Mudança de execução

No modo local, o processo de auditoria roda no ambiente que hospeda o Crivo. Em hospedagem
pública, o worker acessará os sites a partir do servidor remoto. A interface e os termos da demo
precisam informar isso; não se deve anunciar análise local na versão hospedada.

Antes de abrir a execução a pessoas externas, concluir e verificar os requisitos operacionais do
M7: HTTPS, worker sem privilégios, isolamento de rede e política de saída, firewall, dados e
relatórios em armazenamento restrito, monitoramento de fila/recursos e procedimento de resposta a
falhas. A documentação atual registra itens de produção não testados e aceites dos marcos
pendentes. Uma demo fechada por convite e um relatório de exemplo reduzem a exposição enquanto
essas pendências são resolvidas.

## Adiar

- Cadastro público, recuperação de senha por e-mail e automação de convites.
- Pagamento, planos comerciais, cotas pagas e CRM.
- Execuções de escala ou rastreamento amplo de sites.
- Promessas de conformidade WCAG/eMAG/LBI, pontuação global ou horas de correção.
- Publicação do serviço antes de cumprir os requisitos operacionais acima.

## Critério para considerar a demo pronta para avaliação

Uma pessoa convidada consegue compreender os limites na landing, entrar, configurar uma análise
autorizada, distinguir módulos incluídos e opcionais, acompanhar sucesso/falha, abrir um relatório
com evidências e remover ou compartilhar o resultado sem ajuda do desenvolvedor. A jornada passa
por teclado e celular, e os limites operacionais e a localização da execução estão explícitos.

## Ordem de execução proposta

### Lote 1 — Fechar a jornada visual principal

1. Landing: hero, módulos, limites e chamada para acesso controlado.
2. Painel: formulário de análise, estado vazio e lista de análises responsiva.
3. Login: instrução de acesso por convite, erros e foco.
4. Aplicar o grid central aos conteúdos com fundos full bleed; revisar desktop e mobile.

**Aceite:** uma pessoa consegue localizar módulos, entender o que está incluído e iniciar uma
análise sem instrução externa; nenhum conteúdo fica esticado de borda a borda; a largura não
transborda no celular.

### Lote 2 — Tornar o fluxo e os estados compreensíveis

1. Organizar a configuração em etapas ou grupos progressivos, sem esconder dependências.
2. Tornar fila, execução, sucesso, parcial e falha fáceis de identificar.
3. Revisar mensagens de autorização, limites, privacidade, expiração e remoção.
4. Testar navegação por teclado e leitor de tela nos controles e mensagens.

**Aceite:** cada estado tem texto explícito e próximo passo; seleção de módulos é operável sem
mouse; as mensagens não dependem de cor.

### Lote 3 — Conferir com evidência do próprio Crivo

1. Executar a auditoria da interface com o Crivo em desktop e viewport móvel.
2. Revisar cada achado real e cada `not-verified`; não converter ausência de achado em aprovação.
3. Corrigir problemas reproduzíveis e repetir a execução para confirmar a correção.
4. Registrar os resultados e limitações reais, sem criar nota percentual manual.

**Aceite:** evidência reproduzível da execução, achados triados e sem regressões conhecidas no
fluxo por teclado/mobile. A demo não é anunciada como validada enquanto houver achados sem
triagem.

### Lote 4 — Preparar publicação, depois da validação local

1. Fechar pendências e aceites técnicos do M7.
2. Escolher hospedagem, domínio e operação; configurar `crivo.cassiodourado.tech` só então.
3. Fazer implantação fechada, verificar HTTPS, isolamento, armazenamento, limites e recuperação.
4. Liberar demonstração por convite e acompanhar uma auditoria autorizada de ponta a ponta.

**Aceite:** configuração de produção documentada e testada, execução remota explicada ao usuário,
recuperação ensaiada e nenhuma publicação aberta antes das proteções de rede.
