<div align="center">

# sensor-readout

**Recebe um script de detecção de bots e devolve as APIs do navegador que ele lê, e o que mudou desde a versão anterior. A ofuscação não esconde essas APIs.**

[![CI](https://github.com/Pauloh7/sensor-readout/actions/workflows/ci.yml/badge.svg)](https://github.com/Pauloh7/sensor-readout/actions/workflows/ci.yml)

*Read in English: [README.md](README.md)*

</div>

Os fornecedores de anti-bot trocam o sensor com frequência, e cada versão vem ofuscada. Ler o código à mão leva dias, e a pergunta costuma ser mais simples: *o que esse script olha e o que tem de novo?* O `sensor-readout` responde rodando o script no Chromium com os getters e métodos relevantes instrumentados, e contando o que o script toca.

O [fingerprint-lab](https://github.com/Pauloh7/fingerprint-lab) mede o que um cliente de scraping revela. Este projeto mede o outro lado: o que o detector lê.

## A ofuscação esconde alguma coisa?

Alvo: o [BotD](https://github.com/fingerprintjs/BotD), detector de bots open source da Fingerprint (MIT, npm 2.0.0), rodado limpo e depois do [javascript-obfuscator](https://github.com/javascript-obfuscator/javascript-obfuscator) 5.12.2 em cada nível (semente 20261221). Três rodadas por versão, Chromium 161.0.8219.4, 21/12/2026. Fonte: [`results/evaluation.md`](results/evaluation.md), gerado por `npm run evaluate`.

| Versão | Bytes | APIs vistas rodando | Revocação | APIs achadas lendo o código | Revocação | `detect()` igual ao limpo |
|---|---:|---:|---:|---:|---:|---|
| limpa | 27.501 | 33 | 1,000 | 43 | 1,000 | sim |
| low-obfuscation | 27.924 | 33 | 1,000 | 46 | 1,000 | sim |
| medium-obfuscation | 124.807 | 33 | 1,000 | 16 | 0,349 | sim |
| high-obfuscation | 323.490 | 33 | 1,000 | 4 | 0,093 | sim |

- **Rodando (dinâmica):** as 33 APIs que a versão limpa toca em todas as rodadas aparecem em todas as rodadas de todas as versões ofuscadas, e nenhuma versão toca uma API que a limpa nunca tocou.
- **Lendo o código (estática):** com listas de strings e nomes codificados, a leitura acha 15 dos seus 43 nomes no nível médio e 4 no alto. É por isso que a leitura dinâmica existe.
- O `detect()` devolveu `{"bot": true, "botKind": "headless_chrome"}` em todas as versões, então as ofuscadas fizeram o mesmo trabalho.

**Controle: um laudo que não enxerga uma mudança real não prova nada.** Na versão de controle, o `getWebDriver()` retorna antes de ler `navigator.webdriver`. Comparadas com a limpa, tanto o controle quanto o controle ofuscado no nível alto mostram exatamente uma mudança: `Navigator.prototype.webdriver` removida, nada adicionado ([`results/diff-control-high.md`](results/diff-control-high.md)). O CI roda a avaliação inteira e reprova se algum desses resultados mudar.

A mesma comparação mostra como o nível alto se denuncia: as chamadas a `Function.prototype.toString` vão de 6 para 42.687 (somadas em 3 rodadas), por causa do código de autodefesa que o ofuscador adiciona.

## Como funciona

1. **Página local.** O script é servido em `http://127.0.0.1:<porta>/sensor.js`, com um pequeno harness. Toda outra requisição é abortada, então o script nunca chega à internet.
2. **Instrumentação antes de tudo.** Antes de qualquer script da página (`addInitScript` do Playwright), os getters e métodos de 1.845 APIs (Chromium 161 no Windows; 1.842 no Linux do CI, 21/12/2026) são trocados por wrappers: 55 interfaces (`Navigator`, `Screen`, canvas, WebGL, áudio, `Permissions`, plugins...), os acessores do `window` e alguns estáticos de `Object`. O wrapper só conta o acesso quando a pilha de chamadas tem a URL do script, então o que o harness e a página fazem não entra.
3. **Wrappers parecem nativos.** Mantêm `name` e `length`, não têm `prototype`, não aceitam `new`, e o `Function.prototype.toString` devolve o texto `[native code]` original para eles e para si mesmo. O que a página precisa para devolver os dados fica em chaves `Symbol.for`, então listar os nomes do `window` (como o BotD faz) não mostra nada.
4. **Leitura estática.** Sem rodar nada, o Babel lê cada nome de propriedade e cada string e cruza com as mesmas 1.845 APIs.
5. **Diferença.** Dois laudos do mesmo tipo dão as APIs adicionadas, removidas e alteradas (contagem ou argumentos).

Cada proteção tem um teste que reprova quando ela é retirada: contar os acessos do harness, o texto do `toString`, um nome visível no `window` e uma requisição que sai da máquina.

## Uso

```
npm install
npx playwright install chromium
npm run build

node dist/cli.js probe sensor.js --call "SomeSensor.run()" --out antes.json
node dist/cli.js probe sensor-novo.js --call "SomeSensor.run()" --out depois.json
node dist/cli.js diff antes.json depois.json
```

## Limites

- **Comparação de strings depois de uma listagem fica invisível.** O BotD chama `Object.getOwnPropertyNames(window)` e procura nomes como `callPhantom` em JavaScript puro. O laudo mostra a chamada, não os nomes procurados.
- **A instrumentação pode ser detectada** por um script que a procure: acessores onde a página nativa tem propriedades de dados, tempo, símbolos no `window`. O laudo mostra o caminho que o script seguiu sob instrumentação, no Chromium headless. Comparar duas versões sob a mesma instrumentação é justo; afirmar o que o script faz no navegador de um usuário, não.
- **Só o que está no catálogo.** Interface fora da lista de 55 não é contada.
- **Leitura estática, não desofuscação.** O [webcrack](https://github.com/j4k0xb/webcrack) (MIT) desfaria as listas de strings do obfuscator.io, mas a dependência `isolated-vm` não compilou no Node 26.12.1 no Windows (21/12/2026). O projeto só roda código desconhecido no navegador, não no Node.
- **Código e licenças.** O repositório tem a ferramenta, os laudos e os testes com código open source (BotD, MIT; javascript-obfuscator, BSD-2). Não publica código desofuscado de anti-bot comercial.

TypeScript, Playwright, Babel, Vitest. Licença MIT.
