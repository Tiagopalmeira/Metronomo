import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { sobe, observador, espera, ate } from './apoio.mjs';

const P = 8811; let para, s, lider, musico;
before(async () => {
  para = await sobe(P);
  s = await (await fetch(`http://127.0.0.1:${P}/api/salas`, { method: 'POST' })).json();
  lider = observador(P, s.sala, s.token); musico = observador(P, s.sala);
  await lider.pronto; await musico.pronto;
  assert.equal((await lider.acha(m => m.k === 'sala')).papel, 'lider');
  assert.equal((await musico.acha(m => m.k === 'sala')).papel, 'musico');
});
after(() => { lider.ws.close(); musico.ws.close(); para(); });

test('músico e token errado são recusados e nada muda na sala', async () => {
  const falso = observador(P, s.sala, 'A'.repeat(32)); await falso.pronto;
  assert.equal((await falso.acha(m => m.k === 'sala')).papel, 'musico');
  for (const x of [musico, falso]) {
    for (const c of [{ a: 'iniciar' }, { a: 'parar' }, { a: 'mudar', bpm: 222 }, { a: 'iniciar', token: 'x', lider: true, papel: 'lider' }]) x.manda({ k: 'cmd', ...c });
    await ate(() => x.msgs.filter(m => m.m === 'sem-permissao').length === 4, 8000, '4 recusas');
  }
  assert.deepEqual([lider.est.r, lider.est.bpm, lider.est.segs.length], [0, 100, 0]);
  falso.ws.close();
});
test('o token e o resumo dele nunca são enviados', () => {
  assert.ok(!JSON.stringify([...lider.msgs, ...musico.msgs]).match(/token|chave/));
});
test('líder comanda e o músico recebe o mesmo estado', async () => {
  lider.manda({ k: 'cmd', a: 'iniciar' }); lider.manda({ k: 'cmd', a: 'mudar', bpm: 140, num: 5 });
  await musico.acha(m => m.est?.bpm === 140);
  assert.deepEqual(musico.est, lider.est); assert.equal(musico.est.segs[0].bpm, 140);
  lider.manda({ k: 'cmd', a: 'parar' }); await espera(200);
  assert.equal(musico.est.segs.length, 0);
});
test('mensagens inválidas não derrubam a sala', async () => {
  for (const x of ['', 'x', '[]', 'null', '{"k":"cmd"}', '{"k":5}', 'y'.repeat(5000)]) lider.ws.send(x);
  lider.manda({ k: 'cmd', a: 'mudar', bpm: null, num: {}, sub: 1e999 }); await espera(200);
  assert.equal(lider.est.bpm, 140); assert.equal(lider.ws.readyState, 1);
});
test('sala que não existe responde com aviso claro', async () => {
  const o = observador(P, 'ZZZZZZ'); await o.acha(m => m.m === 'sala-nao-encontrada'); await espera(200);
  assert.equal(o.fechou, 4404);
});
test('relógio do servidor é lido na chegada de cada mensagem', async () => {
  const difs = [];
  for (let i = 0; i < 60; i++) {
    const t0 = performance.timeOrigin + performance.now();
    musico.manda({ k: 'p', t0 });
    const q = await new Promise(r => musico.ws.addEventListener('message', function f(e) {
      const m = JSON.parse(e.data); if (m.t0 === t0) { musico.ws.removeEventListener('message', f); r({ ...m, t3: performance.timeOrigin + performance.now() }); }
    }));
    assert.ok(q.t2 - q.t1 <= 1); difs.push((q.t1 - q.t0 + q.t2 - q.t3) / 2);
    await espera(5 + i % 13);
  }
  difs.sort((a, b) => a - b);
  console.log('servidor local x relógio do PC (ms): menor', difs[0].toFixed(2), 'mediana', difs[30].toFixed(2), 'maior', difs[59].toFixed(2));
  assert.ok(difs[54] - difs[5] < 5);
});
