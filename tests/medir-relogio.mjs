// Mede a precisão do relógio do servidor publicado. Uso: npm run medir -- https://seu-endereco.workers.dev
// Cria uma sala vazia de teste, que o servidor apaga depois de 30 dias.
const base = process.argv[2];
if (!base) { console.log('Uso: npm run medir -- https://seu-endereco.workers.dev'); process.exit(1); }
const s = await (await fetch(new URL('/api/salas', base), { method: 'POST' })).json();
const u = new URL(`/api/salas/${s.sala}/ws`, base); u.protocol = u.protocol.replace('http', 'ws');
const N = 200, am = [], ws = new WebSocket(u);
await new Promise((ok, erro) => { ws.onopen = ok; ws.onerror = () => erro(new Error('não conectou em ' + u.host)); });
ws.send(JSON.stringify({ k: 'oi', nome: 'medição' }));
ws.onmessage = e => { const t3 = performance.now(), m = JSON.parse(e.data); if (m.k === 'q') am.push({ rtt: t3 - m.t0, off: (m.t1 - m.t0 + m.t2 - t3) / 2, t0: m.t0, t1: m.t1, t3 }); };
for (let i = 0; i < N; i++) { ws.send(JSON.stringify({ k: 'p', t0: performance.now() })); await new Promise(r => setTimeout(r, 100 + Math.random() * 37)); }
await new Promise(r => setTimeout(r, 1000)); ws.close();
const melhor = l => { const x = [...l].sort((a, b) => a.rtt - b.rtt).slice(0, Math.ceil(l.length / 3)); return x.reduce((n, a) => n + a.off, 0) / x.length; };
const off = melhor(am), rtts = am.map(a => a.rtt).sort((a, b) => a - b);
// Relógio parado apareceria como hora de chegada anterior ao envio, ou posterior à volta.
const fora = am.filter(a => a.t1 - off < a.t0 - 2 || a.t1 - off > a.t3 + 2).length;
const partes = [0, 1, 2, 3].map(i => melhor(am.slice(i * am.length / 4, (i + 1) * am.length / 4)) - off);
console.log(`Respostas: ${am.length}/${N}`);
console.log(`Ida e volta: menor ${rtts[0].toFixed(0)} ms, mediana ${rtts[rtts.length >> 1].toFixed(0)} ms, 95% ${rtts[Math.floor(rtts.length * .95)].toFixed(0)} ms, maior ${rtts[rtts.length - 1].toFixed(0)} ms`);
console.log(`Leituras impossíveis (relógio parado): ${fora}`);
console.log(`Variação do relógio entre 4 blocos: ${partes.map(x => x.toFixed(1)).join(' / ')} ms`);
const ok = am.length > N * .95 && !fora && Math.max(...partes) - Math.min(...partes) < 5;
console.log(ok ? 'OK: relógio bom para sincronizar.' : 'ATENÇÃO: relógio instável nesta rede. Repita no Wi-Fi; se continuar, avise.');
process.exit(ok ? 0 : 1);
