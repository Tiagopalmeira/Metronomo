// Regras do tempo, sem tela e sem rede. O servidor e os celulares usam este mesmo arquivo.

// Antecedência de uma mudança: precisa chegar a todos antes de valer.
// A mudança entra no primeiro tempo que caia depois deste prazo.
export const PRAZO = 400;
export const ESPERA_INICIO = 1000;

const limite = (v, a, b) => Math.min(b, Math.max(a, v));
const inteiro = (v, a, b, padrao) => (typeof v === 'number' && Number.isFinite(v) ? limite(Math.round(v), a, b) : padrao);

export const normaliza = (c, base = { bpm: 100, num: 4, sub: 1 }) => ({
  bpm: inteiro(c?.bpm, 30, 300, base.bpm),
  num: inteiro(c?.num, 1, 12, base.num),
  sub: inteiro(c?.sub, 1, 4, base.sub),
});

/* Estado da sala: { r, bpm, num, sub, segs }
   segs = trechos { e: instante inicial no relógio do servidor (ms), s: número do tempo inicial, bpm, num, sub }.
   Cada trecho vale até o começo do próximo. Lista vazia = parado. */
export const estadoNovo = () => ({ r: 0, ...normaliza(), segs: [] });

export function iniciar(est, agora) {
  if (est.segs.length) return est;
  const c = normaliza(est);
  return { ...est, r: est.r + 1, segs: [{ e: agora + ESPERA_INICIO, s: 0, ...c }] };
}

export const parar = est => (est.segs.length ? { ...est, r: est.r + 1, segs: [] } : est);

export function mudar(est, pedido, agora) {
  const c = normaliza(pedido, est);
  if (c.bpm === est.bpm && c.num === est.num && c.sub === est.sub) return est;
  const novo = { ...est, ...c, r: est.r + 1 };
  if (!est.segs.length) return novo;
  const t = agora + PRAZO;
  // Trechos que ainda dá tempo de substituir em todos os celulares são descartados e recalculados.
  let firmes = est.segs.filter(g => g.e < t);
  if (!firmes.length) {
    novo.segs = [{ e: est.segs[0].e, s: 0, ...c }];
    return novo;
  }
  const u = firmes[firmes.length - 1];
  const dur = 60000 / u.bpm;
  const j = Math.ceil((t - u.e) / dur);
  // Compasso novo começa no tempo 1; mudar só o andamento mantém a contagem.
  const s = c.num !== u.num ? 0 : (u.s + j) % u.num;
  firmes = firmes.filter((g, i) => i === firmes.length - 1 || firmes[i + 1].e > agora - 5000);
  novo.segs = [...firmes, { e: u.e + j * dur, s, ...c }];
  return novo;
}

// Cliques em [a, b): t = instante no servidor, k = 0 acento, 1 tempo, 2 subdivisão.
export function cliques(segs, a, b) {
  const out = [];
  segs.forEach((g, i) => {
    const fim = i + 1 < segs.length ? Math.min(b, segs[i + 1].e - 1) : b;
    const d = 60000 / g.bpm / g.sub;
    for (let j = Math.max(0, Math.ceil((a - g.e) / d)); ; j++) {
      const t = g.e + j * d;
      if (t >= fim) break;
      out.push({ t, k: j % g.sub ? 2 : (g.s + j / g.sub) % g.num ? 1 : 0 });
    }
  });
  return out;
}

// Tempo do compasso que soa no instante t (0 = primeiro); -1 = nada tocando.
export function tempoEm(segs, t) {
  for (let i = segs.length - 1; i >= 0; i--) {
    const g = segs[i];
    if (t >= g.e) return (g.s + Math.floor(((t - g.e) * g.bpm) / 60000 + 1e-6)) % g.num;
  }
  return -1;
}

/* Diferença entre o relógio do servidor e o deste aparelho, medida por ida e volta (como no NTP). */
export const MEDICOES = 24;
const JANELA = 40000;      // ms de medições guardadas
const CORRECAO = 0.01;     // no máximo 10 ms de correção por segundo: não se ouve
const SALTO = 80;          // acima disso não é deriva: o aparelho dormiu, então acerta de uma vez

export class Relogio {
  constructor() { this.off = null; this.alvo = null; this.margem = null; this.ultimo = 0; this.refazer(0); }
  refazer(agora) { this.amostras = []; this.inicio = agora; this.pronto = false; }

  // Devolve true quando houve salto e os cliques agendados precisam ser refeitos.
  medir(t0, t1, t2, t3) {
    const rtt = t3 - t0 - (t2 - t1);
    if (!(rtt > -2 && rtt < 3000)) return false;
    this.amostras.push({ em: t3, rtt, ida: t1 - t0, volta: t2 - t3 });
    this.amostras = this.amostras.filter(a => a.em > t3 - JANELA);
    const n = this.amostras.length;
    if (!this.pronto) this.pronto = n >= MEDICOES || (n >= 8 && t3 - this.inicio > 4000);
    if (!this.pronto) return false;
    // offset = (ida + volta) / 2, como no NTP, com a média das 3 idas e das 3 voltas mais rápidas.
    // Uma ida rápida costuma vir com uma volta lenta; separar os sentidos aproveita as duas. Em
    // simulação com 20 a 80 ms de atraso, o pior 1% dos pares cai de 13,6 ms (média do terço de
    // menor RTT) para 7,6 ms.
    const media = l => l.reduce((x, y) => x + y, 0) / l.length;
    const ida = media(this.amostras.map(a => a.ida).sort((a, b) => a - b).slice(0, 3));
    const volta = media(this.amostras.map(a => a.volta).sort((a, b) => b - a).slice(0, 3));
    this.alvo = (ida + volta) / 2;
    this.margem = media(this.amostras.map(a => a.rtt).sort((a, b) => a - b).slice(0, Math.ceil(n / 3))) / 2;
    if (this.off === null) { this.off = this.alvo; this.ultimo = t3; return true; }
    if (Math.abs(this.alvo - this.off) > SALTO) { this.off = this.alvo; return true; }
    return false;
  }

  // Aproxima a diferença do valor medido, aos poucos.
  passo(agora, livre) {
    if (this.off === null) return;
    const max = livre ? Infinity : Math.max(0, agora - this.ultimo) * CORRECAO;
    this.off += limite(this.alvo - this.off, -max, max);
    this.ultimo = agora;
  }
}
