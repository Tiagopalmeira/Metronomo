// O mini-curso abre em qualquer tela, navega, mede BPM e não interrompe o clique.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { sobe, gravador, espera } from './apoio.mjs';

const P = 8841, U = `http://localhost:${P}/`; let para;
before(async () => { para = await sobe(P); });
after(() => para());

for (const [nome, motor] of [['chromium', chromium], ['webkit', webkit]]) test('navegação no ' + nome, async () => {
  const nav = await motor.launch(), p = await (await nav.newContext({ viewport: { width: 320, height: 640 } })).newPage(), erros = [];
  p.on('pageerror', e => erros.push(e.message));
  try {
    await p.goto(U); await p.click('#abre-curso');
    assert.equal(await p.locator('#licoes button').count(), 8);
    await p.locator('#licoes button').nth(1).click();
    for (let i = 0; i < 9; i++) { await p.locator('#bate').click(); await espera(400); }
    const bpm = parseInt(await p.locator('#achado').textContent());
    assert.ok(bpm > 100 && bpm <= 151, 'BPM ' + bpm);
    for (let i = 1; i < 8; i++) {
      assert.equal(await p.locator('article:visible').count(), 1);
      assert.ok(await p.evaluate(() => document.getElementById('curso').scrollWidth <= innerWidth), 'rolagem lateral na lição ' + (i + 1));
      await p.click('#proxima-licao');
    }
    assert.equal(await p.locator('#licoes small', { hasText: 'Lida' }).count(), 7);
    if (process.env.FOTOS) {
      await p.setViewportSize({ width: 390, height: 844 }); await espera(300); await p.screenshot({ path: `${process.env.FOTOS}/${nome}-indice.png` });
      await p.locator('#licoes button').nth(1).click(); await p.screenshot({ path: `${process.env.FOTOS}/${nome}-licao.png` });
      await p.setViewportSize({ width: 1100, height: 760 }); await espera(300); await p.screenshot({ path: `${process.env.FOTOS}/${nome}-pc.png` });
    }
    await p.keyboard.press('Escape'); assert.equal(await p.locator('#curso').isVisible(), false);
    assert.deepEqual(erros, []);
  } finally { await nav.close(); }
});
test('o clique continua com o curso aberto', async () => {
  const nav = await chromium.launch(), p = await nav.newPage();
  try {
    await p.addInitScript(gravador, .02); await p.goto(U); await p.click('#criar'); await p.waitForSelector('[data-estado=aguardando]');
    await p.click('#go'); await p.waitForSelector('[data-estado=tocando]'); await p.click('#abre-curso');
    const n = () => p.evaluate(() => window.__cl.filter(c => !c.fora).length), antes = await n();
    await p.locator('#licoes button').nth(3).click(); await espera(4000);
    assert.ok(await n() - antes >= 5); assert.equal(await p.locator('body').getAttribute('data-estado'), 'tocando');
  } finally { await nav.close(); }
});
