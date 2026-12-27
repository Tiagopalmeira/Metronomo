// Menu lateral do mini-curso. Não toca no áudio nem na conexão: o clique segue enquanto a pessoa lê.
const $ = i => document.getElementById(i), menu = $('curso');
const licoes = [...menu.querySelectorAll('article')], passa = menu.querySelector('.passa');
let atual = -1, lidas = new Set();
try { lidas = new Set(JSON.parse(localStorage.getItem('metro.licoes')) || []); } catch { /* navegação privada */ }

function mostra(n) {
  atual = n;
  $('indice').hidden = n >= 0; passa.hidden = n < 0;
  licoes.forEach((a, i) => { a.hidden = i !== n; });
  $('curso-titulo').textContent = n < 0 ? 'Mini-curso' : `Lição ${n + 1} de ${licoes.length}`;
  $('proxima-licao').textContent = n === licoes.length - 1 ? 'Concluir' : 'Próxima';
  menu.scrollTop = 0;
}
function indice() {
  $('licoes').replaceChildren(...licoes.map((a, i) => {
    const li = document.createElement('li'), b = document.createElement('button');
    for (const [t, x] of [['span', i + 1], ['span', a.dataset.titulo], ['small', lidas.has(i) ? 'Lida' : '']]) {
      const e = document.createElement(t); e.textContent = x; b.append(e);
    }
    b.onclick = () => { mostra(i); licoes[i].querySelector('h2').focus(); };
    li.append(b); return li;
  }));
  mostra(-1);
}
for (const a of licoes) {
  const h = document.createElement('h2'); h.textContent = a.dataset.titulo; h.tabIndex = -1; h.style.outline = 'none'; a.prepend(h);
}
indice();

$('abre-curso').onclick = () => menu.showModal();       // reabre na lição em que parou
$('fecha-curso').onclick = () => menu.close();
menu.onclick = e => { if (e.target === menu && e.clientX < menu.getBoundingClientRect().left) menu.close(); };
$('volta-licao').onclick = indice;
$('proxima-licao').onclick = () => {
  lidas.add(atual);
  try { localStorage.setItem('metro.licoes', JSON.stringify([...lidas])); } catch { /* navegação privada */ }
  if (atual === licoes.length - 1) return indice();
  mostra(atual + 1); licoes[atual].querySelector('h2').focus();
};

// Descobre o BPM pelos toques; pausa maior que 2,2 s recomeça a contagem.
let toques = [];
$('bate').onpointerdown = e => { if (e.button === 0) bate(); };
$('bate').onkeydown = e => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); bate(); } };
function bate() {
  const t = performance.now();
  if (toques.length && t - toques[toques.length - 1] > 2200) toques = [];
  toques = [...toques, t].slice(-16);
  const n = toques.length - 1;
  $('achado').textContent = n < 3 ? 'Continue…' : Math.round(60000 * n / (t - toques[0])) + ' BPM';
}
