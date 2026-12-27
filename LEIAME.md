# Metrônomo da banda

O líder comanda e cada celular toca o próprio clique, todos acertados pelo relógio do servidor.
Nenhum áudio passa pela internet, e cada um pode usar uma rede diferente (Wi-Fi, 4G ou 5G).

## Rodar no seu computador

Precisa do [Node.js](https://nodejs.org) 22 ou mais novo. Abra o terminal nesta pasta:

```
npm install
npm run dev
```

Abra `http://localhost:8787`. Não precisa de conta. Para abrir em um celular no mesmo Wi-Fi, use
`http://IP-DO-COMPUTADOR:8787` (o Windows pode pedir para liberar o firewall). Sem `https`, o celular
não mantém a tela acesa nem abre o menu de compartilhar; publicado, isso funciona.

Testes automáticos (cerca de 2 minutos; na primeira vez, rode antes `npx playwright install chromium`):

```
npm test
```

Feche programas pesados antes: com o computador sobrecarregado, as medições de milissegundos pioram.

## Publicar (passo a passo)

O plano gratuito da Cloudflare atende. O limite diário é de 100 mil pedidos (20 mensagens contam como 1)
e cerca de 28 horas de salas abertas. Se passar disso, o app para até as 21h de Brasília (00:00 UTC).

1. Crie uma conta gratuita em <https://dash.cloudflare.com/sign-up> e confirme o e-mail. Não precisa de cartão.
2. No terminal, nesta pasta, rode `npm install`.
3. Rode `npx wrangler login`. O navegador abre: clique em **Allow**.
4. Rode `npm run publicar`. Na primeira vez ele pede para escolher um nome `algo.workers.dev`; escolha e confirme.
5. No fim aparece o endereço, parecido com `https://metronomo-da-banda.algo.workers.dev`. Ele já tem `https`.
   Na primeira publicação, pode levar alguns minutos para abrir.
6. Confira o relógio do servidor de verdade (30 segundos):
   `npm run medir -- https://metronomo-da-banda.algo.workers.dev`
   Deve terminar com `OK`.
7. O **líder** abre esse endereço, toca em **Criar sala** e depois em **Compartilhar link**.

Para publicar uma alteração, repita só o passo 4, fora do horário de ensaio: quem estiver conectado pode
cair por alguns segundos.

## Teste nos celulares (15 minutos)

Você precisa de um iPhone, um Android e dois fones com fio.

| # | Faça | Deve acontecer |
|---|---|---|
| 1 | iPhone líder no Wi-Fi, Android músico no Wi-Fi. Crie a sala e mande o link pelo WhatsApp. | O Android mostra "Aguardando o líder iniciar". Ao voltar do WhatsApp, o líder reconecta sozinho. |
| 2 | No Android, toque em "Ligar meu fone". | Dois bipes curtos. |
| 3 | Inicie a 100 BPM. Um fone de cada aparelho em cada ouvido. | Um clique só. Se ouvir dois, use "Ajuste do seu fone" e anote o valor. |
| 4 | Mude para 140 BPM e depois para 3 tempos. | Os dois mudam juntos, com o acento junto. |
| 5 | Ponha o Android no 4G (desligue o Wi-Fi) com o clique tocando. | O clique não para. Pode aparecer "A conexão caiu" por alguns segundos. |
| 6 | Android em modo avião por 20 s, e volte. | Segue tocando e depois sincroniza sozinho. |
| 7 | iPhone com a chave de silencioso ligada. | O clique continua saindo. |
| 8 | Bloqueie a tela do iPhone por 30 s e desbloqueie. Depois receba uma ligação e desligue. | Volta sozinho ou mostra "seu fone está desligado"; um toque religa. |
| 9 | Troque os papéis (Android líder, iPhone músico) e repita 1 a 6. | Igual. |
| 10 | Os dois no 4G, tocando por 10 minutos. | Continuam juntos, sem clique faltando. |

Se algo falhar, anote o número do passo, o modelo do aparelho, a versão do sistema e o texto que estava na tela.

## Como funciona

- `src/servidor.js`: salas, token do líder, estado e hora de referência (Cloudflare Workers e Durable Objects).
- `public/nucleo.js`: contas de tempo, usadas pelo servidor e pelos celulares.
- `public/app.js`: tela, conexão e agendamento dos cliques.
- `tests/`: simulação de 1 líder e 2 músicos com rede ruim.

O token do líder fica só no celular dele. Se ele limpar os dados do navegador ou trocar de aparelho, precisa
criar outra sala. Salas sem uso por 30 dias são apagadas.
