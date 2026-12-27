import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoNovo, iniciar, parar, mudar, cliques, tempoEm, Relogio, PRAZO } from '../public/nucleo.js';

const T = 1.79e12;
test('andamento novo entra num tempo, com a contagem mantida', () => {
  let e = iniciar(estadoNovo(), T);
  e = mudar(e, { bpm: 173 }, T + 4321);
  const [a, b] = e.segs, n = (b.e - a.e) / 600;
  assert.ok(Math.abs(n - Math.round(n)) < 1e-6);
  assert.ok(b.e >= T + 4321 + PRAZO && b.e < T + 4321 + PRAZO + 600);
  assert.equal(b.s, Math.round(n) % 4);
});
test('compasso novo começa no tempo 1', () => {
  const e = mudar(iniciar(estadoNovo(), T), { num: 3 }, T + 5000);
  assert.equal(tempoEm(e.segs, e.segs[1].e), 0);
  assert.equal(cliques(e.segs, e.segs[1].e, e.segs[1].e + 1)[0].k, 0);
});
test('muitas mudanças seguidas não criam buraco nem clique repetido', () => {
  let e = iniciar(estadoNovo(), T); const tocados = [];
  let t = T;
  for (let i = 0; i < 400; i++) {
    const p = t; t += 110;
    tocados.push(...cliques(e.segs, p, t));
    e = mudar(e, { bpm: 60 + ((i * 37) % 240), num: 1 + (i % 12), sub: 1 + (i % 4) }, t);
    assert.ok(e.segs.length < 60);
  }
  for (let i = 1; i < tocados.length; i++) {
    const d = tocados[i].t - tocados[i - 1].t;
    assert.ok(d > 48 && d < 1001, 'intervalo ' + d);
  }
});
test('parar zera; mudar parado só guarda; valores absurdos são contidos', () => {
  assert.equal(parar(iniciar(estadoNovo(), T)).segs.length, 0);
  const e = mudar(estadoNovo(), { bpm: 9999, num: -4, sub: 'x' }, T);
  assert.deepEqual([e.bpm, e.num, e.sub, e.segs.length], [300, 1, 1, 0]);
});
test('relógio: 3000 pares de aparelhos com 20 a 80 ms de atraso variável', () => {
  const entra = () => {
    const r = new Relogio(), real = Math.random() * 1e6; let t = 0;
    r.refazer(0);
    while (!r.pronto) {
      const a = 20 + Math.random() * 60, b = 20 + Math.random() * 60, s = Math.floor(t + a + real);
      r.medir(t, s, s, t + a + b); t += 80;
    }
    return r.off - real;
  };
  const d = Array.from({ length: 3000 }, () => Math.abs(entra() - entra())).sort((a, b) => a - b);
  const p = q => d[Math.floor(q * d.length)].toFixed(1);
  console.log(`diferença logo ao entrar: mediana ${p(.5)} ms, 95% ${p(.95)} ms, 99% ${p(.99)} ms`);
  assert.ok(p(.95) < 10);
});
