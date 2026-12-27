import { normaliza, cliques, tempoEm, Relogio, MEDICOES } from './nucleo.js';

const $ = i => document.getElementById(i), agora = () => performance.now();
const limite = (v, a, b) => Math.min(b, Math.max(a, v));
const guarda = (k, v) => {
  try {
    if (v === undefined) return localStorage.getItem('metro.' + k);
    if (v === null) localStorage.removeItem('metro.' + k); else localStorage.setItem('metro.' + k, v);
  } catch { /* navegação privada */ }
  return null;
};
const corpo = document.body.dataset;

/* ---------- estado ---------- */
let sala = '', token = '', papel = '', meuId = '';
let est = { ...normaliza(), segs: [] }, gente = [];
const rel = new Relogio();
let querSom = false;
let ajuste = +guarda('ajuste') || 0, volume = guarda('volume') === null ? 80 : +guarda('volume');
const tocando = () => est.segs.length > 0;

/* ---------- áudio: todo clique é agendado no relógio do AudioContext ---------- */
let ctx = null, saida = null, nos = [], mapa = [], lat = null, latEm = 0, trava = null;
let ultimoC = -1, ultimoCEm = 0;
const parado = () => ctx && ctx.state === 'running' && agora() - ultimoCEm > 1500;   // iOS às vezes diz "running" sem andar
const soando = () => !!(querSom && ctx && ctx.state === 'running' && !parado());

function abreAudio() {
  // 'playback' faz o clique sair mesmo com a chave de silencioso do iPhone ligada.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* sem suporte */ }
  if (ctx && (ctx.state === 'closed' || parado())) { try { ctx.close(); } catch { /* já fechado */ } ctx = null; }
  if (ctx) return;
  const novo = ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  saida = ctx.createGain(); saida.gain.value = volume / 100; saida.connect(ctx.destination);
  nos = []; mapa = []; lat = null; ultimoC = -1; ultimoCEm = agora();
  ctx.onstatechange = () => { if (novo !== ctx) return; mapa = []; lat = null; ultimoCEm = agora(); tira(() => false); pinta(); avisa(); };
}
async function ligaFone(bipe) {
  querSom = true;
  abreAudio();
  acordado();
  try { await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 1500))]); } catch { /* precisa de toque */ }
  if (bipe && ctx.state === 'running') {
    [660, 990].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + .05 + i * .14;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.5, t + .01); g.gain.linearRampToValueAtTime(0, t + .12);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + .13);
    });
  }
  pinta(); avisa();
}
function desligaFone() { querSom = false; if (ctx) tira(() => false); pinta(); avisa(); }
async function acordado() {
  try { if (!document.hidden && (!trava || trava.released)) trava = await navigator.wakeLock.request('screen'); } catch { /* sem suporte */ }
}

// Cancela os cliques futuros que não passarem no teste.
function tira(fica) {
  const c = ctx.currentTime;
  nos = nos.filter(n => {
    if (n.at <= c + .005) return n.at > c - 2;
    if (fica(n)) return true;
    try { n.o.stop(); } catch { /* já parou */ }
    n.g.disconnect();
    return false;
  });
}
function clique(at, k, t) {
  const o = ctx.createOscillator(), g = ctx.createGain(), v = [1, .7, .32][k] * .6;
  o.type = 'square'; o.frequency.value = [1760, 1175, 880][k];
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + .001); g.gain.exponentialRampToValueAtTime(.0001, at + .045);
  o.connect(g).connect(saida); o.start(at); o.stop(at + .05);
  nos.push({ o, g, at, t, k });
}
function agenda() {
  const p = agora();
  rel.passo(p, !soando());
  if (!ctx || ctx.state !== 'running') return;
  const c = ctx.currentTime * 1000;
  if (c !== ultimoC) { ultimoC = c; ultimoCEm = p; }
  if (!querSom || rel.off === null) return;

  // currentTime anda em degraus; a maior diferença vista é a que mais se aproxima da relação real.
  mapa.push([p, c - p]);
  while (mapa.length > 12 && mapa[0][0] < p - 4000) mapa.shift();
  if (mapa.length < 8) return;
  let m = Math.max(...mapa.map(x => x[1]));
  // Se as leituras recentes ficaram bem abaixo, o áudio engasgou e atrasou: refaz com elas.
  const recente = mapa.slice(-20), vs = recente.map(x => x[1]), mr = Math.max(...vs);
  if (m - mr > Math.max(5, (mr - Math.min(...vs)) / 2)) { mapa = recente; m = mr; tira(() => false); }

  const l = limite((ctx.outputLatency || ctx.baseLatency || 0) * 1000, 0, 600);
  if (lat === null) lat = l;
  else if (Math.abs(l - lat) > 30) { lat = l; tira(() => false); }       // trocou de fone
  else lat += limite(l - lat, -(p - latEm) * .01, (p - latEm) * .01);
  latEm = p;

  // A chave de cada clique é o instante no servidor: correção de relógio não duplica nem pula.
  const s = p + rel.off;
  for (const x of cliques(est.segs, s, s + (document.hidden ? 3000 : 1500))) {
    if (nos.some(n => Math.abs(n.t - x.t) < 20)) continue;
    const at = (x.t - rel.off + m - lat - ajuste) / 1000;
    if (at < ctx.currentTime + .002) continue;
    clique(at, x.k, x.t);
  }
  if (nos.length > 150) nos = nos.filter(n => n.at > ctx.currentTime - 2);
}
// Troca de estado: só cancela o que mudou; o que continua igual segue agendado.
function reagenda() {
  if (ctx && nos.length) {
    const s = agora() + rel.off, novos = cliques(est.segs, s - 1000, s + 4000);
    tira(n => novos.some(x => x.k === n.k && Math.abs(x.t - n.t) < .5));
  }
  agenda();
}

/* ---------- conexão ---------- */
let ws = null, conectado = false, jaEntrou = false, tentativa = 0, volta = 0, pings = 0, proximo = 0, semResposta = 0;
const manda = m => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };

function conecta() {
  clearTimeout(volta);
  larga();
  const w = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/salas/${sala}/ws`);
  semResposta = agora();
  w.onopen = () => { if (w === ws) manda({ k: 'oi', nome: meuNome(), ...(token && { token }) }); };
  w.onmessage = e => { const t3 = agora(); if (w === ws) recebe(JSON.parse(e.data), t3); };
  w.onclose = () => { if (w === ws) caiu(); };
  pinta();
}
function larga() {
  const w = ws; ws = null; conectado = false;
  if (w) { w.onopen = w.onmessage = w.onclose = null; try { w.close(); } catch { /* já fechada */ } }
}
function caiu() {
  larga();
  if (!sala) return;
  clearTimeout(volta);
  volta = setTimeout(conecta, Math.min(4000, 400 * 2 ** tentativa++) * (.75 + Math.random() / 2));
  pinta();
}
function remede() { rel.refazer(agora()); pings = 0; proximo = 0; }

function recebe(m, t3) {
  if (m.k === 'q') {
    semResposta = 0;
    // Página travada (carregando, por exemplo) lê a resposta tarde e estraga a medição: descarta.
    const travada = !document.hidden && t3 - ultimoRitmo > 60 && (rel.pronto || t3 - rel.inicio < 3000);
    if (!travada && rel.medir(m.t0, m.t1, m.t2, t3) && ctx) tira(() => false);
    agenda(); avisa(); pinta();
  } else if (m.k === 'sala') {
    papel = m.papel; meuId = m.id; est = m.est;
    conectado = jaEntrou = true; tentativa = 0; semResposta = 0; dito = '';
    remede(); convite(); reagenda(); pinta();
  } else if (m.k === 'est') {
    est = m.est; reagenda(); pinta();
  } else if (m.k === 'lista') {
    gente = m.gente; lista(); pinta();
  } else if (m.k === 'erro' && m.m === 'sala-nao-encontrada') {
    if (token) guarda('lider', null);
    const era = sala, minha = !!token;
    sala = token = ''; larga(); est = { ...est, segs: [] }; reagenda();
    inicio('Sala não encontrada', minha ? 'Sua sala expirou por falta de uso. Crie outra e mande o link novo.' : `Não existe sala com o código ${era}. Peça o link de novo ao líder.`);
  } else if (m.k === 'erro' && m.m === 'sala-cheia') {
    sala = ''; larga(); inicio('Sala cheia', 'Esta sala chegou ao limite de pessoas.');
  }
}

let ultimoRitmo = 0;
function ritmo() {
  const t = ultimoRitmo = agora();
  agenda();
  if (sala && ws && semResposta && t - semResposta > (conectado ? 5000 : 8000)) caiu();
  if (conectado && t >= proximo) {
    // Rajada para entrar logo, um reforço de 5 s para refinar e depois uma medição a cada 2 s.
    proximo = t + (++pings < MEDICOES + 2 ? 60 + Math.random() * 40 : pings < MEDICOES + 22 ? 250 : 2000);
    if (!semResposta) semResposta = t;
    manda({ k: 'p', t0: agora() });
  }
}

// Conta ao servidor o que a lista mostra: nome, margem e se o fone está ligado.
let dito = '', ditoEm = 0, ditoMargem = 0;
const meuNome = () => $('name').value.trim().slice(0, 24);
function avisa() {
  if (!conectado || rel.margem === null) return;
  const mg = Math.max(1, Math.round(rel.margem)), base = meuNome() + '|' + soando();
  if (base === dito && (Math.abs(mg - ditoMargem) < 4 || agora() - ditoEm < 5000)) return;
  dito = base; ditoMargem = mg; ditoEm = agora();
  manda({ k: 'eu', nome: meuNome(), margem: mg, fone: soando() });
}

/* ---------- comandos do líder (o servidor confere o token) ---------- */
let pend = null, pendT = 0;
const visto = () => ({ ...est, ...pend });
function muda(p) {
  if (!conectado) return;
  pend = { ...pend, ...p };
  manda({ k: 'cmd', a: 'mudar', ...pend });
  clearTimeout(pendT); pendT = setTimeout(() => { pend = null; pinta(); }, 1200);
  pinta();
}

/* ---------- tela ---------- */
function situacao() {
  if (!conectado) return jaEntrou ? 'caiu' : 'conectando';
  if (rel.off === null) return 'sincronizando';
  if (!tocando()) return 'aguardando';
  return soando() ? 'tocando' : 'sem-fone';
}
function textos(s) {
  const lider = papel === 'lider', n = gente.filter(p => !p.lider).length;
  const margem = `Margem de até ${Math.max(1, Math.round(rel.margem || 1))} ms.`;
  switch (s) {
    case 'conectando': return ['Conectando…', 'Procurando a sala ' + sala + '.'];
    case 'caiu': return ['A conexão caiu', (tocando() && soando() ? 'O clique continua neste celular. ' : '') + 'Tentando voltar sozinho.' + (lider ? ' Seus comandos voltam junto.' : '')];
    case 'sincronizando': return ['Sincronizando…', 'Acertando o relógio deste celular.'];
    case 'aguardando':
      if (lider) return ['Pronto para começar', n ? (n > 1 ? n + ' músicos na sala.' : '1 músico na sala.') : 'Compartilhe o link com a banda.'];
      return ['Aguardando o líder iniciar', soando() ? 'Seu fone está ligado. ' + margem : 'Ligue seu fone agora para não perder o começo.'];
    case 'sem-fone': return ['Tocando, mas seu fone está desligado', 'Toque em “Ligar meu fone” para ouvir.'];
    default: return ['Tocando', (lider ? 'Você está no comando. ' : '') + margem];
  }
}
let barras = 0, aceso = -2, ultimoTexto = '';
function pinta() {
  if (corpo.tela !== 'sala') return;
  const v = visto(), s = situacao(), lider = papel === 'lider', [titulo, detalhe] = textos(s);
  corpo.papel = papel; corpo.estado = s;
  if (ultimoTexto !== titulo + detalhe) {
    ultimoTexto = titulo + detalhe;
    $('estado').children[0].textContent = titulo; $('estado').children[1].textContent = detalhe;
  }
  if (!arrastando) { $('bpm').textContent = v.bpm; $('speed').value = v.bpm; }
  $('num').value = v.num; $('sub').value = v.sub;
  if (barras !== est.num) { barras = est.num; $('bars').innerHTML = '<i></i>'.repeat(barras); aceso = -2; }
  $('go').textContent = tocando() ? 'Parar' : 'Iniciar';
  for (const i of ['go', 'less', 'more', 'speed', 'num', 'sub', 'tap']) $(i).disabled = !conectado;
  $('fone').hidden = lider && !tocando();
  $('fone').classList.toggle('ligado', soando());
  $('fone').textContent = soando() ? 'Silenciar meu fone' : 'Ligar meu fone';
  $('adjv').textContent = (ajuste > 0 ? '+' : '') + ajuste + ' ms';
}
function quadro() {
  const b = rel.off === null ? -1 : tempoEm(est.segs, agora() + rel.off);
  if (b !== aceso) { aceso = b; [...$('bars').children].forEach((e, i) => e.classList.toggle('on', i === b)); }
  requestAnimationFrame(quadro);
}
function lista() {
  $('list').textContent = '';
  for (const p of [...gente].sort((a, b) => b.lider - a.lider)) {
    const li = document.createElement('li'), n = document.createElement('b'), s = document.createElement('span');
    n.textContent = (p.nome || (p.lider ? 'Líder' : 'Músico')) + (p.id === meuId ? ' (você)' : '');
    s.textContent = (p.lider ? 'No comando · ' : '') + (!p.margem ? 'Sincronizando' : (p.fone ? 'Fone ligado' : 'Fone desligado') + ` · ${p.margem} ms`);
    li.append(n, s); $('list').append(li);
  }
}

let linkSala = '';
function convite() {
  if (papel !== 'lider' || linkSala.endsWith(sala)) return;
  linkSala = location.origin + location.pathname + '?sala=' + sala;     // só o código: o token nunca entra aqui
  $('url').textContent = linkSala;
  const q = window.qrcode(0, 'M'); q.addData(linkSala); q.make();
  $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}
async function copia() {
  let ok = false;
  try { await navigator.clipboard.writeText(linkSala); ok = true; } catch {
    // Sem https o navegador não libera o clipboard: usa a seleção do texto.
    const r = document.createRange(); r.selectNodeContents($('url'));
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    try { ok = document.execCommand('copy'); } catch { /* sem suporte */ }
  }
  $('copy').textContent = ok ? 'Copiado' : 'Copie o texto acima';
  setTimeout(() => { $('copy').textContent = 'Copiar link'; }, 1800);
}
function inicio(titulo, detalhe) {
  corpo.tela = 'inicio'; corpo.papel = ''; corpo.estado = titulo ? 'sala-nao-encontrada' : 'inicio';
  $('aviso').hidden = !titulo; $('aviso').textContent = '';
  if (titulo) { const b = document.createElement('b'); b.textContent = titulo; $('aviso').append(b, detalhe); }
}
function entra(s, t) { sala = s; token = t || ''; papel = t ? 'lider' : 'musico'; jaEntrou = false; corpo.tela = 'sala'; conecta(); }

/* ---------- botões ---------- */
$('num').innerHTML = Array.from({ length: 12 }, (_, i) => `<option>${i + 1}</option>`).join('');
$('go').onclick = () => {
  if (tocando()) return manda({ k: 'cmd', a: 'parar' });
  if (!soando()) ligaFone(false);
  acordado();
  manda({ k: 'cmd', a: 'iniciar' });
};
$('fone').onclick = () => (soando() ? desligaFone() : ligaFone(true));
let arrastando = false;
$('speed').oninput = e => { arrastando = true; $('bpm').textContent = e.target.value; };
$('speed').onchange = e => { arrastando = false; muda({ bpm: +e.target.value }); };
$('num').onchange = e => muda({ num: +e.target.value });
$('sub').onchange = e => muda({ sub: +e.target.value });
for (const [id, d] of [['less', -1], ['more', 1]]) {
  let h, repetiu = false;
  const b = $(id), passo = () => muda({ bpm: limite(visto().bpm + d, 30, 300) }), fim = () => { clearTimeout(h); clearInterval(h); };
  b.onpointerdown = () => { repetiu = false; fim(); h = setTimeout(() => { repetiu = true; h = setInterval(passo, 110); }, 450); };
  b.onpointerup = b.onpointerleave = b.onpointercancel = fim;
  b.onclick = () => { if (!repetiu) passo(); repetiu = false; };
  b.oncontextmenu = e => e.preventDefault();
}
let toques = [];
$('tap').onclick = () => {
  const t = agora();
  if (toques.length && t - toques[toques.length - 1] > 2200) toques = [];
  toques = [...toques, t].slice(-6);
  if (toques.length > 2) muda({ bpm: limite(Math.round(60000 * (toques.length - 1) / (t - toques[0])), 30, 300) });
};
document.querySelectorAll('[data-a]').forEach(b => { b.onclick = () => {
  ajuste = limite(ajuste + +b.dataset.a, -300, 600); guarda('ajuste', ajuste);
  if (ctx) { tira(() => false); agenda(); }
  pinta();
}; });
$('vol').value = volume;
$('vol').oninput = e => { volume = +e.target.value; guarda('volume', volume); if (saida) saida.gain.value = volume / 100; };
$('name').value = guarda('nome') || '';
$('name').onchange = () => { guarda('nome', meuNome()); avisa(); };
$('copy').onclick = copia;
$('share').onclick = async () => {
  if (!navigator.share) return copia();
  try { await navigator.share({ title: 'Metrônomo da banda', text: 'Abra com seu fone e toque em Ligar meu fone.', url: linkSala }); }
  catch (e) { if (e.name !== 'AbortError') copia(); }
};
$('sair').onclick = () => {
  if (!confirm('Você perde o comando desta sala neste celular. Continuar?')) return;
  if (tocando()) manda({ k: 'cmd', a: 'parar' });
  guarda('lider', null); setTimeout(() => location.replace(location.pathname), 150);
};
$('criar').onclick = async () => {
  $('criar').disabled = true; $('criar').textContent = 'Criando…';
  try {
    const r = await fetch('/api/salas', { method: 'POST' });
    if (!r.ok) throw new Error(r.status);
    const s = await r.json();
    guarda('lider', JSON.stringify(s));
    history.replaceState(null, '', location.pathname);
    entra(s.sala, s.token);
  } catch { inicio('Não deu para criar a sala', 'Confira a internet e tente de novo.'); }
  $('criar').disabled = false; $('criar').textContent = 'Criar sala';
};
$('entrar').onsubmit = e => {
  e.preventDefault();
  const c = $('codigo').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c) location.search = '?sala=' + c;
};

/* ---------- voltar para a página ---------- */
function retoma() {
  if (document.hidden) return;
  if (querSom && ctx) {
    acordado(); mapa = []; ultimoCEm = agora();
    // Sem toque o iOS pode recusar; nesse caso a tela mostra "fone desligado" e o próximo toque religa.
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }
  if (!sala) return;
  if (!ws || ws.readyState > 1) { tentativa = 0; conecta(); }
  else if (conectado) { remede(); semResposta = agora() - 2500; }        // sem resposta em 2,5 s: reconecta
  pinta();
}
document.addEventListener('visibilitychange', retoma);
addEventListener('pageshow', e => { if (e.persisted) retoma(); });
addEventListener('online', () => { if (sala && !conectado) { tentativa = 0; conecta(); } });
document.addEventListener('pointerup', e => { if (querSom && ctx && !soando() && !e.target.closest('#fone,#go')) ligaFone(false); });

setInterval(ritmo, 25);
setInterval(pinta, 1000);
quadro();

/* ---------- entrada ---------- */
const pedida = (new URLSearchParams(location.search).get('sala') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
let minha = null;
try { minha = JSON.parse(guarda('lider')); } catch { /* nada salvo */ }
if (pedida) {
  if (pedida.length !== 6) inicio('Sala não encontrada', `O código ${pedida.slice(0, 12)} não é válido. Peça o link de novo ao líder.`);
  else entra(pedida, minha?.sala === pedida ? minha.token : '');
} else if (minha?.sala && minha.token) entra(minha.sala, minha.token);
else inicio();
