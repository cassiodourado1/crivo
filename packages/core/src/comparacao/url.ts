/**
 * Normalização de URL pelo parser WHATWG (o mesmo da plataforma). Aceita apenas HTTP(S) sem
 * credenciais. O resultado serializa esquema e host em minúsculas, porta padrão omitida e caminho
 * vazio como `/`. Ordem, repetição e caixa dos parâmetros, o fragmento e escapes como `%2F` são
 * preservados: nada é removido sem equivalência explícita. Devolve null quando a URL é recusada.
 */
export function normalizarUrlHttp(texto: string): string | null {
  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  return url.href;
}

/** Origem normalizada (esquema://host[:porta]) de uma URL HTTP(S), ou null se for recusada. */
export function origemHttp(texto: string): string | null {
  const normalizada = normalizarUrlHttp(texto);
  return normalizada === null ? null : new URL(normalizada).origin;
}

/*
 * Redação para o comparison.json compartilhável. Remove query, fragmento e credenciais, e troca
 * segmentos de caminho com forma de dado sensível por um marcador URL-seguro. Os padrões seguem a
 * família do HTML (e-mail, CPF, telefone, número longo, JWT e segredo), mas aqui valem para o
 * segmento inteiro: o segredo precisa ser um segmento só, sem hífen, para que slugs legíveis
 * (ex.: camiseta-azul-42-algodao) não sejam tratados como segredo.
 */

/*
 * Telefone: só dígitos e separadores comuns (espaço, hífen, ponto e parênteses), com `+` de país
 * no início. Conta dígitos, não formato: cobre o número corrido, o formatado e o internacional.
 * Sem `+` nem `00`, aceita 10 ou 11 dígitos (DDD mais número) e 12 ou 13 quando começam por 55
 * (país) ou 0 (tronco). Onze dígitos corridos têm forma de CPF e saem como CPF, porque o padrão de
 * CPF é checado antes. Número de 10 ou 11 dígitos sozinho no segmento também sai como telefone:
 * é um falso positivo conhecido e aceito, porque o artefato é compartilhável.
 */
const CARACTERES_TELEFONE = /^\+?[\d\s().-]+$/;

function pareceTelefone(texto: string): boolean {
  if (!CARACTERES_TELEFONE.test(texto)) return false;
  const digitos = texto.replace(/\D/g, '');
  const n = digitos.length;
  if (texto.startsWith('+')) return n >= 8 && n <= 15;
  if (digitos.startsWith('00')) return n >= 10 && n <= 17;
  if (n === 10 || n === 11) return true;
  return (n === 12 || n === 13) && (digitos.startsWith('55') || digitos.startsWith('0'));
}

interface PadraoSegmento {
  teste: (segmento: string) => boolean;
  marca: string;
}

const PADROES_DE_SEGMENTO: readonly PadraoSegmento[] = [
  { teste: (s) => /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(s), marca: 'redigido-email' },
  { teste: (s) => /^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(s), marca: 'redigido-cpf' },
  { teste: pareceTelefone, marca: 'redigido-telefone' },
  { teste: (s) => /^\d{13,19}$/.test(s), marca: 'redigido-numero' },
  { teste: (s) => /^eyJ[\w-]{5,}\.[\w-]+\.[\w-]+$/.test(s), marca: 'redigido-segredo' },
  {
    teste: (s) => /^(?=[A-Za-z0-9_]*\d)(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]{20,}$/.test(s),
    marca: 'redigido-segredo',
  },
];

/**
 * Decodifica percent-escapes até estabilizar (limite de três rodadas), porque um dado pode chegar
 * codificado duas ou três vezes (%252B). Escape inválido interrompe a decodificação: vale o que já
 * foi decodificado.
 */
function decodificarSegmento(segmento: string): string {
  let atual = segmento;
  for (let rodada = 0; rodada < 3; rodada += 1) {
    if (!atual.includes('%')) break;
    try {
      const proximo = decodeURIComponent(atual);
      if (proximo === atual) break;
      atual = proximo;
    } catch {
      break;
    }
  }
  return atual;
}

function segmentoRedigido(segmento: string): string {
  const decodificado = decodificarSegmento(segmento);
  // Forma bruta, decodificada e normalizada (NFKC converte dígitos de largura total em ASCII).
  const candidatos = new Set([
    segmento,
    decodificado,
    segmento.normalize('NFKC'),
    decodificado.normalize('NFKC'),
  ]);
  for (const candidato of candidatos) {
    const achado = PADROES_DE_SEGMENTO.find((p) => p.teste(candidato));
    if (achado) return achado.marca;
  }
  return segmento;
}

/**
 * URL de página para o comparison.json compartilhável. Recebe uma URL já normalizada (HTTP(S),
 * sem credenciais) e devolve outra URL válida, sem query nem fragmento. Idempotente: redigir o
 * resultado não o altera. Lança erro para esquema que não é HTTP(S).
 */
export function redigirUrlCompartilhavel(texto: string): string {
  const url = new URL(texto);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('URL fora de HTTP(S) não pode ser redigida para o comparison.json');
  }
  url.search = '';
  url.hash = '';
  url.username = '';
  url.password = '';
  url.pathname = url.pathname.split('/').map(segmentoRedigido).join('/');
  return url.href;
}
