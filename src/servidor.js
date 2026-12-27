import { DurableObject } from 'cloudflare:workers';
import { estadoNovo, iniciar, parar, mudar } from '../public/nucleo.js';

const DIA = 86400000;
const VALIDADE = 30 * DIA;        // sala sem uso é apagada
const SALA_VAZIA = 10 * 60000;    // ninguém na sala por 10 min: para de "tocar"
const SEM_SINAL = 30000;          // conexão muda por 30 s é encerrada
const MAX_PESSOAS = 60;

const sorteia = (n, letras) => {
  let s = '';
  while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2)))
    if (b < 256 - (256 % letras.length) && s.length < n) s += letras[b % letras.length];
  return s;
};
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sem I, L, O, 0 e 1, que se confundem
const resumo = async t => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))),
  b => b.toString(16).padStart(2, '0')).join('');
const json = (corpo, status = 200) => Response.json(corpo, { status, headers: { 'cache-control': 'no-store' } });

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/salas' && req.method === 'POST') {
      const token = sorteia(32, LETRAS), chave = await resumo(token);
      for (let i = 0; i < 5; i++) {
        const sala = sorteia(6, LETRAS);
        if (await env.SALAS.get(env.SALAS.idFromName(sala)).criar(chave)) return json({ sala, token }, 201);
      }
      return json({ erro: 'tente-de-novo' }, 503);
    }
    const m = pathname.match(/^\/api\/salas\/([A-Z0-9]{6})\/ws$/);
    if (m) {
      if (req.headers.get('upgrade') !== 'websocket') return json({ erro: 'use-websocket' }, 426);
      return env.SALAS.get(env.SALAS.idFromName(m[1])).fetch(req);
    }
    if (pathname.startsWith('/api/')) return json({ erro: 'nao-existe' }, 404);
    return env.ASSETS.fetch(req);
  },
};

export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.visto = new Map();      // conexão -> última mensagem
    this.cota = new Map();       // conexão -> { n, em }, limite de mensagens
    this.faxina = 0;
    ctx.blockConcurrencyWhile(async () => { this.sala = await ctx.storage.get('sala'); });
  }

  async criar(chave) {
    if (this.sala) return false;
    this.sala = { chave, uso: Date.now(), vazia: Date.now(), est: estadoNovo() };
    await this.ctx.storage.put('sala', this.sala);
    await this.ctx.storage.setAlarm(Date.now() + VALIDADE);
    return true;
  }

  // Enquanto o disco confirma, a plataforma segura todos os envios. Por isso grava só 1 s depois da
  // última mudança: em sequência de comandos, nenhum aviso espera pela gravação do anterior.
  grava() {
    clearTimeout(this.gravacao);
    this.gravacao = setTimeout(() => { if (this.sala) this.ctx.storage.put('sala', this.sala, { allowUnconfirmed: true }); }, 1000);
  }

  async alarm() {
    if (!this.sala) return;
    const resta = this.sala.uso + VALIDADE - Date.now();
    if (this.ctx.getWebSockets().length || resta > 0) return this.ctx.storage.setAlarm(Date.now() + Math.max(resta, DIA));
    this.sala = undefined;
    await this.ctx.storage.deleteAll();
  }

  async fetch() {
    const { 0: cliente, 1: ws } = new WebSocketPair();
    const lotada = this.ctx.getWebSockets().length >= MAX_PESSOAS;
    if (!this.sala || lotada) {
      // O navegador não mostra à página um erro HTTP no WebSocket; por isso aceita, explica e fecha.
      ws.accept();
      this.manda(ws, { k: 'erro', m: lotada ? 'sala-cheia' : 'sala-nao-encontrada' });
      ws.close(lotada ? 4429 : 4404);
    } else {
      this.ctx.acceptWebSocket(ws);
      this.visto.set(ws, Date.now());
    }
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async webSocketMessage(ws, texto) {
    // No Durable Object o relógio só anda quando chega algo de fora: esta leitura é o instante da chegada.
    const agora = Date.now();
    if (typeof texto !== 'string' || texto.length > 1000 || !this.dentroDaCota(ws, agora)) return;
    let m;
    try { m = JSON.parse(texto); } catch { return; }
    if (!m || typeof m !== 'object') return;
    this.visto.set(ws, agora);

    // t2 = t1: responder não faz o relógio andar e leva bem menos de 1 ms.
    if (m.k === 'p') { this.manda(ws, { k: 'q', t0: m.t0, t1: agora, t2: Date.now() }); this.limpaMudos(agora); return; }
    if (!this.sala) { this.manda(ws, { k: 'erro', m: 'sala-nao-encontrada' }); return ws.close(4404); }

    const eu = ws.deserializeAttachment();
    if (m.k === 'oi') {
      const lider = typeof m.token === 'string' && (await resumo(m.token)) === this.sala.chave;
      ws.serializeAttachment({ id: sorteia(8, LETRAS), lider, nome: this.nome(m.nome), margem: 0, fone: false });
      if (this.sala.est.segs.length && this.sala.vazia && agora - this.sala.vazia > SALA_VAZIA) this.sala.est = parar(this.sala.est);
      this.sala.vazia = 0;
      if (lider) this.sala.uso = agora;
      this.grava();
      this.manda(ws, { k: 'sala', id: ws.deserializeAttachment().id, papel: lider ? 'lider' : 'musico', est: this.sala.est });
      this.lista();
    } else if (!eu) {
      if (m.k === 'cmd') this.manda(ws, { k: 'erro', m: 'sem-permissao' });
    } else if (m.k === 'eu') {
      ws.serializeAttachment({ ...eu, nome: this.nome(m.nome), margem: Math.min(9999, Math.max(0, Math.round(+m.margem) || 0)), fone: m.fone === true });
      this.lista();
    } else if (m.k === 'cmd') {
      if (!eu.lider) return this.manda(ws, { k: 'erro', m: 'sem-permissao' });
      const antes = this.sala.est;
      const est = m.a === 'iniciar' ? iniciar(antes, agora) : m.a === 'parar' ? parar(antes) : m.a === 'mudar' ? mudar(antes, m, agora) : antes;
      if (est === antes) return this.manda(ws, { k: 'est', est });
      this.sala.est = est;
      this.sala.uso = agora;
      this.todos({ k: 'est', est });
      this.grava();
    }
  }

  webSocketClose(ws) { try { ws.close(); } catch { /* já fechada */ } this.saiu(ws); }
  webSocketError(ws) { this.saiu(ws); }

  saiu(ws) {
    this.visto.delete(ws); this.cota.delete(ws);
    this.lista(ws);
    if (this.sala && !this.pessoas(ws).length) { this.sala.vazia = Date.now(); this.grava(); }
  }

  nome(n) { return typeof n === 'string' ? n.trim().slice(0, 24) : ''; }
  manda(ws, m) { try { ws.send(JSON.stringify(m)); } catch { /* conexão já caiu */ } }
  pessoas(fora) { return this.ctx.getWebSockets().filter(w => w !== fora && w.readyState === 1 && w.deserializeAttachment()); }
  todos(m, fora) { for (const w of this.pessoas(fora)) this.manda(w, m); }
  lista(fora) { this.todos({ k: 'lista', gente: this.pessoas(fora).map(w => w.deserializeAttachment()) }, fora); }

  dentroDaCota(ws, agora) {
    const c = this.cota.get(ws) || { n: 100, em: agora };
    c.n = Math.min(100, c.n + ((agora - c.em) * 30) / 1000); c.em = agora;
    this.cota.set(ws, c);
    if (c.n < 1) return false;
    c.n--;
    return true;
  }

  limpaMudos(agora) {
    if (agora - this.faxina < 10000) return;
    this.faxina = agora;
    for (const w of this.ctx.getWebSockets()) {
      if (!this.visto.has(w)) this.visto.set(w, agora);
      else if (agora - this.visto.get(w) > SEM_SINAL) { try { w.close(4408); } catch { /* já caiu */ } this.saiu(w); }
    }
  }
}
