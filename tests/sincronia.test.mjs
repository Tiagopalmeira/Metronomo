// 1 líder e 2 músicos em navegadores reais, com rede de 20 a 80 ms variável em cada sentido.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { sobe, rede, gravador, ouvidos, engasgos, observador, compara, espera, ate } from './apoio.mjs';

const P = 8821; let para, nav, redes, L, A, B, obs, sala, relato = [];
const abre = async (r, busca, lat) => {
  const c = await nav.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage();
  p.on('pageerror', e => { throw e; });
  await p.addInitScript(gravador, lat); await p.goto(r.url + busca); return p;
};
const estado = (p, s, ms) => ate(async () => await p.evaluate(() => document.body.dataset.estado) === s, ms, 'estado ' + s);
const confere = async (nome, ps, a, b) => {
  await espera(Math.max(0, b - Date.now()));
  const l = {}; for (const [i, p] of ps.entries()) l[i] = await ouvidos(p);
  const r = compara(obs.linha, l, a, b, (await Promise.all(ps.map(engasgos))).flat().concat(obs.pausas)); console.log(nome, JSON.stringify(r));
  assert.ok(r.cliques >= 4 && r.ignorados <= r.cliques, 'cliques demais afetados por engasgo do PC ou do simulador; rode de novo'); assert.equal(r.faltando, 0, 'faltando'); assert.equal(r.sobrando, 0, 'sobrando'); assert.equal(r.acentos, 0, 'acentos');
  assert.ok(r.entre <= 10, 'diferença ' + r.entre);
};
before(async () => {
  para = await sobe(P); redes = [1, 2, 3].map(i => rede(P + i, P));
  nav = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] });
});
after(async () => { await nav?.close(); redes?.forEach(r => r.fecha()); obs?.ws.close(); para?.(); });

test('líder cria a sala; o link só tem o código', async () => {
  L = await abre(redes[0], '', .010);
  await L.click('#criar'); await estado(L, 'aguardando');
  const url = new URL(await L.locator('#url').textContent()); sala = url.searchParams.get('sala');
  assert.match(url.search, /^\?sala=[A-Z0-9]{6}$/);
  const salvo = JSON.parse(await L.evaluate(() => localStorage.getItem('metro.lider')));
  assert.ok(salvo.token.length === 32 && !(await L.content()).includes(salvo.token));
  obs = observador(P, sala); await obs.pronto; await obs.acha(m => m.k === 'sala');
});
test('músico: espera, liga o fone com bipe e não vê controles', async () => {
  A = await abre(redes[1], '?sala=' + sala, .045);
  await estado(A, 'aguardando');
  assert.equal(await A.locator('#go').isVisible(), false); assert.equal(await A.locator('#speed').isVisible(), false);
  await A.click('#fone'); await ate(() => A.evaluate(() => window.__ctx?.state === 'running'));
  await L.fill('#name', 'Bateria'); await L.press('#name', 'Tab');
});
test('líder e músico juntos do começo', async () => {
  await L.click('#go'); await estado(A, 'tocando'); await estado(L, 'tocando');
  const e = obs.linha[0].e; await confere('início', [L, A], e, e + 5500);
});
test('segundo músico entra no meio: vê o fone desligado, liga e cai no tempo certo', async () => {
  B = await abre(redes[2], '?sala=' + sala, .025);
  await estado(B, 'sem-fone'); await B.click('#fone'); await estado(B, 'tocando');
  const a = Date.now() + 700; await confere('entrada no meio', [L, A, B], a, a + 6000);
});
test('mudança de BPM', async () => {
  const a = Date.now() - 500;
  await L.evaluate(() => { const s = document.getElementById('speed'); s.value = 137; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); });
  await espera(1500); await L.click('#more'); await L.click('#more'); await L.click('#more');
  await ate(() => obs.est.bpm === 140); await ate(async () => await B.locator('#bpm').textContent() === '140');
  await confere('BPM 100 > 137 > 140', [L, A, B], a, Date.now() + 5000);
});
test('mudança de compasso e subdivisão', async () => {
  const a = Date.now() - 500;
  await L.selectOption('#num', '7'); await espera(2500); await L.selectOption('#sub', '3');
  await ate(async () => await A.locator('#bars i').count() === 7);
  await confere('compasso 7, tercinas', [L, A, B], a, Date.now() + 5000);
});
test('parar silencia todos', async () => {
  await L.click('#go'); await estado(A, 'aguardando'); await estado(B, 'aguardando'); await espera(300);
  for (const p of [L, A, B]) assert.ok((await ouvidos(p)).every(c => c.t < Date.now() + 5));
});
