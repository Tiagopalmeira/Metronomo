// Quedas, líder recarregando, links errados e músico tentando mandar.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { sobe, rede, gravador, ouvidos, engasgos, observador, compara, espera, ate } from './apoio.mjs';

const P = 8831; let para, nav, redes, L, A, obs, sala;
const abre = async (r, busca, lat = .02) => {
  const p = await (await nav.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await p.addInitScript(gravador, lat); await p.goto(r.url + busca); return p;
};
const estado = (p, s, ms) => ate(async () => await p.locator('body').getAttribute('data-estado').catch(() => '') === s, ms, 'estado ' + s);
const confere = async (nome, ps, a, b) => {
  await espera(Math.max(0, b - Date.now()));
  const l = {}; for (const [i, p] of ps.entries()) l[i] = await ouvidos(p);
  const r = compara(obs.linha, l, a, b, (await Promise.all(ps.map(engasgos))).flat().concat(obs.pausas)); console.log(nome, JSON.stringify(r));
  assert.ok(r.cliques >= 4 && r.ignorados <= r.cliques, 'cliques demais afetados por engasgo do PC ou do simulador; rode de novo'); assert.deepEqual([r.faltando, r.sobrando, r.acentos], [0, 0, 0]); assert.ok(r.entre <= 10, 'diferença ' + r.entre);
};
before(async () => {
  para = await sobe(P); redes = [1, 2].map(i => rede(P + i, P)); nav = await chromium.launch();
  L = await abre(redes[0], ''); await L.click('#criar'); await estado(L, 'aguardando');
  sala = new URL(await L.locator('#url').textContent()).searchParams.get('sala');
  obs = observador(P, sala); await obs.pronto;
  A = await abre(redes[1], '?sala=' + sala); await estado(A, 'aguardando'); await A.click('#fone');
  await L.click('#go'); await estado(A, 'tocando');
});
after(async () => { await nav?.close(); redes?.forEach(r => r.fecha()); obs?.ws.close(); para?.(); });

test('conexão do músico cai: o clique continua; na volta pega o andamento novo', async () => {
  const a = Date.now() + 1000; await espera(1000);
  redes[1].cai(); await estado(A, 'caiu');
  await confere('sem conexão', [L, A], a, Date.now() + 5000);
  await L.click('#more'); await L.click('#more'); await ate(() => obs.est.bpm === 102);
  redes[1].volta(); await estado(A, 'tocando', 15000);
  await ate(async () => await A.locator('#bpm').textContent() === '102');
  const b = Date.now() + 700; await confere('depois da volta', [L, A], b, b + 5000);
});
test('líder recarrega: a banda não para e ele volta ao comando da mesma sala', async () => {
  const a = Date.now(); await L.reload(); await estado(L, 'sem-fone');
  assert.ok((await L.locator('#url').textContent()).endsWith(sala));
  await L.click('#fone'); await estado(L, 'tocando');
  await confere('músico durante a recarga', [A], a, Date.now());
  const b = Date.now() + 700; await confere('líder de volta', [L, A], b, b + 4000);
  await L.click('#more'); await ate(() => obs.est.bpm === 103); await espera(1500);
});
test('líder sem conexão: músico segue; controles travam e voltam', async () => {
  const a = Date.now(); redes[0].cai(); await estado(L, 'caiu');
  assert.equal(await L.locator('#go').isDisabled(), true);
  await espera(2500); redes[0].volta(); await estado(L, 'tocando', 15000);
  await confere('queda do líder', [L, A], a, Date.now());
});
test('músico forçando comandos pela página é recusado', async () => {
  const r = obs.est.r;
  const resp = await A.evaluate(s => new Promise(ok => {
    const w = new WebSocket(`ws://${location.host}/api/salas/${s}/ws`), l = [];
    const ataca = () => { w.send('{"k":"cmd","a":"parar"}'); w.send('{"k":"cmd","a":"mudar","bpm":300}'); };
    w.onopen = () => { ataca(); w.send('{"k":"oi","nome":"x"}'); };          // antes de se identificar...
    w.onmessage = e => {
      l.push(e.data);
      if (e.data.includes('"papel"')) ataca();                                // ...e depois, como músico
      if (l.filter(x => x.includes('sem-permissao')).length === 4) { w.close(); ok(l); }
    };
    setTimeout(() => ok(l), 8000);
  }), sala);
  assert.equal(resp.filter(x => x.includes('sem-permissao')).length, 4);
  // Botão escondido, acionado à força.
  await A.evaluate(() => { document.getElementById('go').click(); document.getElementById('more').click(); }); await espera(500);
  assert.equal(obs.est.r, r); assert.ok(obs.est.segs.length);
});
test('endereço puro não cria sala sozinho; código errado avisa', async () => {
  const p = await abre(redes[1], ''); await p.waitForSelector('[data-tela=inicio]');
  assert.equal(await p.evaluate(() => localStorage.getItem('metro.lider')), null);
  await p.fill('#codigo', 'zzzzzz'); await p.click('#entrar button'); await estado(p, 'sala-nao-encontrada');
  await p.fill('#codigo', sala.toLowerCase()); await p.click('#entrar button'); await estado(p, 'sem-fone');
});
