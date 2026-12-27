// Apoio dos testes: servidor local, rede ruim simulada e gravação dos cliques agendados.
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cliques } from '../public/nucleo.js';

export const espera = ms => new Promise(r => setTimeout(r, ms));
export async function ate(f, ms = 10000, oque = 'condição') {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > fim) throw new Error('tempo esgotado: ' + oque);
    await espera(50);
  }
}

export async function sobe(porta) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metro-'));
  const p = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', porta, '--inspector-port', porta + 1000, '--persist-to', dir],
    { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  let log = ''; p.stdout.on('data', d => { log += d; }); p.stderr.on('data', d => { log += d; });
  await ate(() => fetch(`http://127.0.0.1:${porta}/api/x`).then(r => r.status === 404, () => false), 60000, 'servidor local\n' + log)
    .catch(e => { throw new Error(e.message + log); });
  return () => {
    if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', p.pid, '/T', '/F'], { stdio: 'ignore' }); } catch { /* já saiu */ }
    else p.kill();
  };
}

// O setTimeout do Windows erra até 15 ms: dorme até perto da hora e confere o resto a cada volta.
function naHora(t, f) {
  const falta = t - performance.now();
  if (falta <= 0) f(); else if (falta > 18) setTimeout(naHora, falta - 17, t, f); else setImmediate(naHora, t, f);
}
// Cada aparelho passa por uma rede própria: 20 a 80 ms em cada sentido, variando a cada pacote.
export function rede(porta, destino, min = 20, max = 80) {
  const abertas = new Set(); let fora = false;
  const s = net.createServer(a => {
    if (fora) return a.destroy();
    const b = net.connect(destino, '127.0.0.1');
    for (const [x, y] of [[a, b], [b, a]]) {
      abertas.add(x); x.setNoDelay(true);
      let ultimo = 0; const fila = [];
      x.on('data', d => {
        ultimo = Math.max(ultimo, performance.now() + min + Math.random() * (max - min));
        fila.push(d);   // a fila garante a ordem dos bytes, como no TCP
        naHora(ultimo, () => { const f = fila.shift(); if (!y.destroyed) y.write(f); });
      });
      x.on('close', () => { abertas.delete(x); setTimeout(() => y.destroy(), max); });
      x.on('error', () => {});
    }
  }).listen(porta);
  return { url: `http://localhost:${porta}/`, cai() { fora = true; for (const x of abertas) x.destroy(); }, volta() { fora = false; }, fecha() { this.cai(); s.close(); } };
}

// Roda antes da página: grava cada oscilador agendado e o que foi cancelado.
export const gravador = latencia => {
  const A = window.AudioContext, cl = window.__cl = [], env = window.__env = [];
  Object.defineProperty(A.prototype, 'outputLatency', { get: () => latencia });
  window.AudioContext = class extends A {
    constructor(o) {
      super(o); window.__ctx = this;
      setInterval(() => {
        if (this.state !== 'running') return;
        env.push([performance.now(), this.currentTime * 1000]);
      }, 4);
    }
  };
  const S = OscillatorNode.prototype.start, T = OscillatorNode.prototype.stop;
  OscillatorNode.prototype.start = function (at) {
    if (this.type === 'square') cl.push(this.__r = { at: at * 1000, f: this.frequency.value, fora: false });
    return S.call(this, at);
  };
  OscillatorNode.prototype.stop = function (...a) { if (!a.length && this.__r) this.__r.fora = true; return T.apply(this, a); };
};
// Instantes em que cada clique chega ao ouvido, em horário absoluto (ms).
export const ouvidos = p => p.evaluate(() => {
  // Relação entre os dois relógios no momento em que cada clique tocou (ou agora, se ainda vai tocar).
  const e = window.__env, lat = window.__ctx.outputLatency * 1000, fim = e[e.length - 1][1];
  return window.__cl.filter(c => !c.fora).map(c => {
    const at = Math.min(c.at, fim), perto = e.filter(x => Math.abs(x[1] - at) < 200);
    const m = Math.max(...(perto.length ? perto : e.slice(-50)).map(x => x[1] - x[0]));
    return { t: performance.timeOrigin + c.at - m + lat, k: [1760, 1175, 880].indexOf(c.f) };
  }).sort((a, b) => a.t - b.t);
});

// Engasgos do áudio do próprio PC: o relógio do AudioContext para e volta atrasado (independe do app).
export const engasgos = p => p.evaluate(() => {
  const e = window.__env, j = [], r = [];
  for (const [p, c] of e) { const i = Math.floor(p / 100); j[i] = Math.max(j[i] ?? -Infinity, c - p); }
  const v = Object.entries(j).filter(x => Number.isFinite(x[1]));
  for (let i = 1; i < v.length; i++) if (v[i - 1][1] - v[i][1] > 8) r.push({ t: performance.timeOrigin + v[i][0] * 100, ms: Math.round(v[i - 1][1] - v[i][1]) });
  return r;
});

// Músico sem tela, ligado direto: anota a linha do tempo oficial da sala.
export function observador(porta, sala, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${porta}/api/salas/${sala}/ws`), msgs = [];
  const o = { ws, msgs, est: null, linha: [], pausas: [], manda: m => ws.send(JSON.stringify(m)) };
  o.acha = (f, ms = 5000) => ate(() => msgs.find(f), ms, 'mensagem do servidor');
  ws.onmessage = e => {
    const m = JSON.parse(e.data); msgs.push(m);
    if (m.est) {
      // Pausa do simulador local da Cloudflare: a mudança saiu tarde demais para chegar antes de valer.
      const g = m.est.segs[m.est.segs.length - 1];
      if (m.k === 'est' && g && m.est.r !== o.est?.r && g.e - Date.now() < 150) o.pausas.push({ t: g.e, ms: 'servidor' });
      o.est = m.est;
      if (m.est.segs.length) o.linha = [...o.linha.filter(g => g.e < m.est.segs[0].e), ...m.est.segs];
    }
  };
  ws.onclose = e => { o.fechou = e.code; };
  o.pronto = new Promise(r => { ws.onopen = () => { o.manda({ k: 'oi', nome: 'obs', ...(token && { token }) }); r(); }; });
  return o;
}

// Confere cada aparelho contra a linha oficial e os aparelhos entre si, no trecho [a, b].
// Só ficam fora da conta os cliques até 0,7 s depois de um engasgo do PC; o app tem de se recuperar nesse prazo.
export function compara(linha, aparelhos, a, b, eng = []) {
  const afetado = t => eng.some(x => t > x.t - 200 && t < x.t + 700);
  const todos = cliques(linha, a, b), certos = todos.filter(c => !afetado(c.t));
  const r = { engasgos: eng.filter(x => x.t > a - 700 && x.t < b).map(x => x.ms).join(','), ignorados: todos.length - certos.length, cliques: certos.length, faltando: 0, sobrando: 0, acentos: 0, entre: 0, servidor: 0 };
  const nota = (...x) => console.log('   divergência:', ...x);
  const erros = Object.entries(aparelhos).map(([nome, l]) => {
    const usados = new Set();
    const e = certos.map(c => {
      const i = l.findIndex((x, j) => !usados.has(j) && Math.abs(x.t - c.t) < 22);
      if (i < 0) {
        const p = l.reduce((x, y) => (Math.abs(y.t - c.t) < Math.abs(x.t - c.t) ? y : x), { t: Infinity });
        r.faltando++; nota('aparelho', nome, 'faltou', Math.round(c.t - a), 'k', c.k, 'mais próximo a', Math.round(p.t - c.t)); return null;
      }
      usados.add(i);
      if (l[i].k !== c.k) { r.acentos++; nota('aparelho', nome, 'acento', Math.round(c.t - a), 'esperado', c.k, 'veio', l[i].k); }
      return l[i].t - c.t;
    });
    r.sobrando += l.filter((x, j) => x.t > a + 25 && x.t < b - 25 && !usados.has(j) && !eng.some(g => x.t > g.t - 230 && x.t < g.t + 730)).length;
    return e;
  });
  certos.forEach((_, i) => {
    const v = erros.map(e => e[i]).filter(x => x !== null);
    r.entre = Math.max(r.entre, Math.max(...v) - Math.min(...v));
    r.servidor = Math.max(r.servidor, ...v.map(Math.abs));
  });
  if (r.entre > 10) nota('erro médio por aparelho', erros.map(e => (e.reduce((x, y) => x + (y ?? 0), 0) / e.length).toFixed(1)).join(' / '), '| por clique', certos.map((_, i) => erros.map(e => e[i]?.toFixed(0)).join('/')).join(' '));
  r.entre = +r.entre.toFixed(1); r.servidor = +r.servidor.toFixed(1);
  return r;
}
