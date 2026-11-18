// Arquivo gerado por scripts/gerar-tabela-nbr.mjs. Não editar manualmente.
// Fonte: ABNT NBR 17225:2025, Anexo C (checklist, informativo). Só número, título curto,
// classificação e critérios WCAG 2.2 indicados; nenhum texto dos requisitos.

export const NBR17225_SOURCE = {
  norma: 'ABNT NBR 17225:2025 — Acessibilidade em conteúdo e aplicações web — Requisitos',
  edicao: 'Primeira edição, 11.03.2025 (edição de lançamento)',
  url: 'https://www2.camara.leg.br/a-camara/estruturaadm/gestao-na-camara-dos-deputados/responsabilidade-social-e-ambiental/acessibilidade/pdfs/ABNTNBR17225AcessibilidadeDigitalparaWeb.pdf',
  extractedAt: '2026-11-18',
  sha256: 'ffe13e6b278ca172454ddb6da337332b4b7e6c0594497b0a70981b5a564bd69d',
  itens: 146,
} as const;

export type NbrClassificacao = 'requisito' | 'recomendacao';

export interface NbrItem {
  id: string;
  titulo: string;
  classificacao: NbrClassificacao;
  wcag: readonly { criterion: string; level: 'A' | 'AA' | 'AAA' }[];
  /** Correções de impressão do Anexo C, conferidas no sumário e no corpo. */
  correcoes: readonly string[];
}

export const NBR17225_SECOES: Readonly<Record<string, string>> = {
  '5.1': 'Interação por teclado',
  '5.2': 'Imagens',
  '5.3': 'Cabeçalhos',
  '5.4': 'Regiões',
  '5.5': 'Listas',
  '5.6': 'Tabelas',
  '5.7': 'Links e navegação',
  '5.8': 'Botões e controles',
  '5.9': 'Formulários e entrada de dados',
  '5.10': 'Apresentação',
  '5.11': 'Uso de cores',
  '5.12': 'Conteúdo textual',
  '5.13': 'Codificação e marcação semântica',
  '5.14': 'Áudio e vídeo',
  '5.15': 'Animação',
  '5.16': 'Tempo',
};

export const NBR17225_ITEMS: readonly NbrItem[] = [
  {
    id: '5.1.1',
    titulo: 'Indicador de foco visível',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.7',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.2',
    titulo: 'Elemento em foco totalmente visível',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.11',
        level: 'AA',
      },
      {
        criterion: '2.4.12',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.3',
    titulo: 'Elemento em foco parcialmente visível',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.11',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.4',
    titulo: 'Ordem de foco previsível',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.3',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.5',
    titulo: 'Uso de foco',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.1.1',
        level: 'A',
      },
      {
        criterion: '2.1.3',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.6',
    titulo: 'Armadilha de foco',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.1.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.7',
    titulo: 'Conteúdo adicional',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.4.13',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.8',
    titulo: 'Conteúdo adicional persistente',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.13',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.9',
    titulo: 'Conteúdo adicional dispensável',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.13',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.10',
    titulo: 'Atalhos de teclado',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.1.4',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.11',
    titulo: 'Atalhos de teclado sem tecla modificadora',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.1.4',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.12',
    titulo: 'Acessibilidade por teclado total',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.1.1',
        level: 'A',
      },
      {
        criterion: '2.1.3',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.13',
    titulo: 'Acessibilidade por teclado parcial',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.1.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.14',
    titulo: 'Mecanismos de entrada simultâneos',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.5.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.15',
    titulo: 'Comportamento de componentes customizados',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.1.1',
        level: 'A',
      },
      {
        criterion: '2.1.3',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.1.16',
    titulo: 'Instruções para componentes customizados',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.2.1',
    titulo: 'Texto alternativo para imagens de conteúdo',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.1.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.2.2',
    titulo: 'Texto alternativo para imagens funcionais',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.1.1',
        level: 'A',
      },
      {
        criterion: '2.4.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.2.3',
    titulo: 'Texto alternativo para imagens decorativas',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.1.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.2.4',
    titulo: 'Descrição para imagens complexas',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.1.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.2.5',
    titulo: 'Imagens de texto',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.1.1',
        level: 'A',
      },
      {
        criterion: '1.4.5',
        level: 'AA',
      },
      {
        criterion: '1.4.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.2.6',
    titulo: 'Texto alternativo para mapas de imagens',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.1.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.3.1',
    titulo: 'Semântica de cabeçalho',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.3.2',
    titulo: 'Uso de cabeçalhos',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '2.4.6',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.3.3',
    titulo: 'Cabeçalho principal',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.6',
        level: 'AA',
      },
      {
        criterion: '2.4.10',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.3.4',
    titulo: 'Seções com cabeçalhos',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.10',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.3.5',
    titulo: 'Estrutura de cabeçalhos',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '2.4.6',
        level: 'AA',
      },
      {
        criterion: '2.4.10',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.4.1',
    titulo: 'Semântica de região',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '1.3.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.4.2',
    titulo: 'Uso de regiões',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '1.3.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.4.3',
    titulo: 'Conteúdo em regiões',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.3.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.4.4',
    titulo: 'Regiões únicas',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '1.3.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.4.5',
    titulo: 'Regiões identificadas unicamente',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '4.1.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.5.1',
    titulo: 'Semântica de lista',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.5.2',
    titulo: 'Uso de listas',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.6.1',
    titulo: 'Semântica de tabela',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.6.2',
    titulo: 'Uso de Tabelas',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.6.3',
    titulo: 'Cabeçalhos de tabela',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.6.4',
    titulo: 'Título de tabela',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.6',
        level: 'AA',
      },
      {
        criterion: '2.4.10',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.6.5',
    titulo: 'Título de tabela associado',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.6.6',
    titulo: 'Descrição para tabelas complexas',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.1.5',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.1',
    titulo: 'Semântica de link',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.2',
    titulo: 'Uso de links',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.3',
    titulo: 'Propósito do link sem contexto',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.4',
        level: 'A',
      },
      {
        criterion: '2.4.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.4',
    titulo: 'Propósito do link no contexto',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.4',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.5',
    titulo: 'Links com identificação consistente',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.2.4',
        level: 'AA',
      },
      {
        criterion: '2.4.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.6',
    titulo: 'Links que abrem em uma nova guia ou janela',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.4',
        level: 'A',
      },
      {
        criterion: '2.4.9',
        level: 'AAA',
      },
      {
        criterion: '3.2.5',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.7',
    titulo: 'Links para arquivos (não HTML)',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.4',
        level: 'A',
      },
      {
        criterion: '2.4.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.8',
    titulo: 'Links para sites externos',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.4',
        level: 'A',
      },
      {
        criterion: '2.4.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.9',
    titulo: 'Texto complementar do link',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.4',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.10',
    titulo: 'Links adjacentes',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.4',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.11',
    titulo: 'Links para contornar blocos de conteúdo',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.12',
    titulo: 'Links para contornar blocos de conteúdo em conjunto de páginas',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.13',
    titulo: 'Alternativas para localização',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.5',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.14',
    titulo: 'Localização em conjunto de páginas',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.8',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.15',
    titulo: 'Navegação consistente',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.2.3',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.7.16',
    titulo: 'Ajuda consistente',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.2.6',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.1',
    titulo: 'Semântica de botão',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.2',
    titulo: 'Uso de botões',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.3',
    titulo: 'Propósito do botão',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '4.1.2',
        level: 'A',
      },
      {
        criterion: '2.4.6',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.4',
    titulo: 'Identificação consistente na página',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.2.4',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.5',
    titulo: 'Identificação consistente em conjunto de páginas',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.2.4',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.6',
    titulo: 'Área de acionamento (aprimorada)',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.5.8',
        level: 'AA',
      },
      {
        criterion: '2.5.5',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.7',
    titulo: 'Área de acionamento (mínima)',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.5.8',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.8',
    titulo: 'Mudança de contexto previsível',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.2.1',
        level: 'A',
      },
      {
        criterion: '3.2.2',
        level: 'A',
      },
      {
        criterion: '3.2.5',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.9',
    titulo: 'Mudança de contexto previsível no foco',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.2.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.10',
    titulo: 'Mudança de contexto previsível na entrada',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.2.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.11',
    titulo: 'Acionamento por ponteiro único',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.5.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.12',
    titulo: 'Operação por gestos de ponteiro',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.5.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.13',
    titulo: 'Operação por movimento de arrastar',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.5.7',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.14',
    titulo: 'Operação por movimento',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.5.4',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.8.15',
    titulo: 'Controles com retorno',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.3.3',
        level: 'A',
      },
      {
        criterion: '4.1.3',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.1',
    titulo: 'Rótulo de campo',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.2.2',
        level: 'A',
      },
      {
        criterion: '4.1.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.2',
    titulo: 'Rótulo de campo previsível',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '3.3.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.3',
    titulo: 'Rótulo de campo associado',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.4',
    titulo: 'Rótulo de campo descritivo',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.6',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.5',
    titulo: 'Textos de ajuda previsíveis',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.6',
    titulo: 'Campos relacionados',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.7',
    titulo: 'Campos obrigatórios',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.8',
    titulo: 'Tipo de dado determinado',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.5',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.9',
    titulo: 'Mensagem de erro descritiva',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.10',
    titulo: 'Sugestão de correção',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.3',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.11',
    titulo: 'Prevenção de erro',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.3.4',
        level: 'AA',
      },
      {
        criterion: '3.3.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.12',
    titulo: 'Prevenção de erro para formulários críticos',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.4',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.13',
    titulo: 'Ajuda contextual',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.3.5',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.14',
    titulo: 'Botão de submissão',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.2.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.15',
    titulo: 'Reentrada de dados',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.7',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.16',
    titulo: 'Validação sensorial ou por movimento',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.1.1',
        level: 'A',
      },
      {
        criterion: '2.5.4',
        level: 'A',
      },
      {
        criterion: '2.5.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.17',
    titulo: 'Autenticação acessível (aprimorado)',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.3.8',
        level: 'AA',
      },
      {
        criterion: '3.3.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.9.18',
    titulo: 'Autenticação acessível (mínima)',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.3.8',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.10.1',
    titulo: 'Características sensoriais',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.3',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.10.2',
    titulo: 'Ordem de apresentação',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.10.3',
    titulo: 'Orientação de exibição',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.4',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.10.4',
    titulo: 'Design responsivo',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.10',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.10.5',
    titulo: 'Área do indicador de foco visível',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.4.13',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.11.1',
    titulo: 'Uso de cores',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.11.2',
    titulo: 'Contraste para texto (aprimorado)',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.4.3',
        level: 'AA',
      },
      {
        criterion: '1.4.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.11.3',
    titulo: 'Contraste para texto (mínimo)',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.3',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.11.4',
    titulo: 'Contraste para componentes',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.11',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.11.5',
    titulo: 'Contraste para objetos gráficos',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.11',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.11.6',
    titulo: 'Contraste para indicador de foco visível',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.11',
        level: 'AA',
      },
      {
        criterion: '2.4.13',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.1',
    titulo: 'Espaçamento entre as linhas',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.12',
        level: 'AA',
      },
      {
        criterion: '1.4.8',
        level: 'AAA',
      },
    ],
    correcoes: ['Anexo C imprime 5.1.12; sumário e corpo: 5.12.1.'],
  },
  {
    id: '5.12.2',
    titulo: 'Espaçamento entre os parágrafos',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.12',
        level: 'AA',
      },
      {
        criterion: '1.4.8',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.3',
    titulo: 'Espaçamento entre as letras',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.12',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.4',
    titulo: 'Espaçamento entre as palavras',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.12',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.5',
    titulo: 'Alinhamento de blocos de texto',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.4.8',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.6',
    titulo: 'Largura de blocos de texto',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.10',
        level: 'AA',
      },
      {
        criterion: '1.4.8',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.7',
    titulo: 'Texto redimensionado',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.4',
        level: 'AA',
      },
      {
        criterion: '1.4.8',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.8',
    titulo: 'Semântica de texto especial',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.9',
    titulo: 'Uso de texto especial',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.10',
    titulo: 'Definições de significado',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.1.3',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.11',
    titulo: 'Siglas e abreviaturas',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.1.4',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.12',
    titulo: 'Nível de linguagem',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.1.5',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.12.13',
    titulo: 'Pronúncia identificada',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '3.1.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.1',
    titulo: 'Título da página',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.4.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.2',
    titulo: 'Idioma da página',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.1.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.3',
    titulo: 'Idioma das partes da página',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '3.1.2',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.4',
    titulo: 'Título do frame',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '4.1.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.5',
    titulo: 'Zoom não bloqueado',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.4',
        level: 'AA',
      },
      {
        criterion: '1.4.10',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.6',
    titulo: 'Ordem de leitura',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.7',
    titulo: 'Texto visível no nome acessível',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.5.3',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.8',
    titulo: 'Mensagens de status',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '4.1.3',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.9',
    titulo: 'Propósito identificável',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.3.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.10',
    titulo: 'Componentes com nome acessível',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '4.1.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.11',
    titulo: 'Elementos nativos',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.12',
    titulo: 'Semântica de componentes customizados',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.3.1',
        level: 'A',
      },
      {
        criterion: '4.1.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.13.13',
    titulo: 'Estados, propriedades e valores de componentes customizados',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '4.1.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.1',
    titulo: 'Alternativa em texto para áudio',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.2.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.2',
    titulo: 'Legendas descritivas para vídeo',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.2.2',
        level: 'A',
      },
    ],
    correcoes: ['Anexo C imprime "1.2 2"; lido como 1.2.2.'],
  },
  {
    id: '5.14.3',
    titulo: 'Transcrição para vídeo',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.2.1',
        level: 'A',
      },
      {
        criterion: '1.2.3',
        level: 'A',
      },
      {
        criterion: '1.2.8',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.4',
    titulo: 'Audiodescrição para vídeo',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.2.1',
        level: 'A',
      },
      {
        criterion: '1.2.3',
        level: 'A',
      },
      {
        criterion: '1.2.5',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.5',
    titulo: 'Audiodescrição estendida para vídeo',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.2.3',
        level: 'A',
      },
      {
        criterion: '1.2.5',
        level: 'AA',
      },
      {
        criterion: '1.2.7',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.6',
    titulo: 'Janela de Libras para conteúdo em áudio',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.2.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.7',
    titulo: 'Controle de áudio',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.4.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.8',
    titulo: 'Áudio sem ruído',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.4.7',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.9',
    titulo: 'Legendas para áudio e vídeo ao vivo',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '1.2.4',
        level: 'AA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.14.10',
    titulo: 'Transcrição para áudio ao vivo',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '1.2.9',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.15.1',
    titulo: 'Controle de animação',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.2.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.15.2',
    titulo: 'Animações acionadas por interação',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.3.3',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.15.3',
    titulo: 'Flash intermitente',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.3.1',
        level: 'A',
      },
      {
        criterion: '2.3.2',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.15.4',
    titulo: 'Flash intermitente limitado',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.3.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.16.1',
    titulo: 'Limite de tempo',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.2.1',
        level: 'A',
      },
      {
        criterion: '2.2.3',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.16.2',
    titulo: 'Limite de tempo ajustável',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.2.1',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.16.3',
    titulo: 'Controle de atualização',
    classificacao: 'requisito',
    wcag: [
      {
        criterion: '2.2.2',
        level: 'A',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.16.4',
    titulo: 'Interrupções',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.2.4',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.16.5',
    titulo: 'Reautenticação',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.2.1',
        level: 'A',
      },
      {
        criterion: '2.2.5',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
  {
    id: '5.16.6',
    titulo: 'Tempo de inatividade',
    classificacao: 'recomendacao',
    wcag: [
      {
        criterion: '2.2.1',
        level: 'A',
      },
      {
        criterion: '2.2.6',
        level: 'AAA',
      },
    ],
    correcoes: [],
  },
];
