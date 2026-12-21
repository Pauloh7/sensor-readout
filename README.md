<div align="center">

# sensor-readout

**Give it a bot-detection script; get back the browser APIs it reads, and what changed since the last version. Obfuscation does not hide them.**

[![CI](https://github.com/Pauloh7/sensor-readout/actions/workflows/ci.yml/badge.svg)](https://github.com/Pauloh7/sensor-readout/actions/workflows/ci.yml)

*Leia em português: [README.pt-BR.md](README.pt-BR.md)*

</div>

Anti-bot vendors ship new sensor builds often, and each one is obfuscated. Reading the code by hand takes days, and the question is usually simpler: *what does this script look at, and what is new?* `sensor-readout` answers it by running the script in Chromium with every relevant getter and method instrumented, and counting what the script touches.

[fingerprint-lab](https://github.com/Pauloh7/fingerprint-lab) measures what a scraping client reveals. This project measures the other side: what the detector reads.

## Does it survive obfuscation?

Target: [BotD](https://github.com/fingerprintjs/BotD), Fingerprint's open-source bot detector (MIT, npm 2.0.0), run clean and after [javascript-obfuscator](https://github.com/javascript-obfuscator/javascript-obfuscator) 5.12.2 at each of its presets (seed 20261221). Three runs per build, Chromium 161.0.8219.4, 21/12/2026. Source: [`results/evaluation.md`](results/evaluation.md), made by `npm run evaluate`.

| Build | Bytes | APIs seen running it | Recall | APIs found reading the source | Recall | `detect()` same as clean |
|---|---:|---:|---:|---:|---:|---|
| clean | 27,501 | 33 | 1.000 | 43 | 1.000 | yes |
| low-obfuscation | 27,924 | 33 | 1.000 | 46 | 1.000 | yes |
| medium-obfuscation | 124,807 | 33 | 1.000 | 16 | 0.349 | yes |
| high-obfuscation | 323,490 | 33 | 1.000 | 4 | 0.093 | yes |

- **Running it (dynamic):** the 33 APIs the clean build touches in every run are touched in every run of every obfuscated build, and no build touches an API the clean one never did.
- **Reading the source (static):** with string arrays and encoded names, the scan finds 15 of its 43 names at the medium preset and 4 at the high one. That is why the dynamic probe exists.
- `detect()` returned `{"bot": true, "botKind": "headless_chrome"}` for every build, so the obfuscated builds did the same work.

**Control: a readout that cannot see a real change proves nothing.** The control build makes `getWebDriver()` return before it reads `navigator.webdriver`. Diffed against clean, both the control and the control obfuscated at the high preset report exactly one change: `Navigator.prototype.webdriver` removed, nothing added ([`results/diff-control-high.md`](results/diff-control-high.md)). CI runs the whole evaluation and fails if either result changes.

The same diff shows how the high preset gives itself away: `Function.prototype.toString` calls go from 6 to 42,687 (summed over 3 runs), from the self-defending code it adds.

## What a readout looks like

BotD, clean ([`results/botd-clean.md`](results/botd-clean.md), counts summed over 3 runs), shortened:

```
- **Navigator**: `webdriver` get ×6; `plugins` get ×15; `languages` get ×3; `userAgent` get ×6; ...
- **Permissions**: `query` call ×3 (name=notifications×3)
- **WebGLRenderingContext**: `getParameter` call ×6 (7936×3, 7937×3)
- **Object**: `getOwnPropertyNames` call ×6; `getPrototypeOf` call ×3; `keys` call ×3
- **window**: `outerWidth` get ×3; `outerHeight` get ×3; `external` get ×6; ...
```

For methods where the argument says what was asked (WebGL parameters, `getContext`, `permissions.query`, `getAttribute`, `getOwnPropertyDescriptor`, ...), the readout counts the arguments too: 7936 and 7937 are `VENDOR` and `RENDERER`.

## How it works

1. **Local page.** The script is served from `http://127.0.0.1:<port>/sensor.js` with a small harness. Every other request is aborted, so the script never reaches the internet.
2. **Instrumentation first.** Before any page script runs (Playwright `addInitScript`), the getters and methods of 1,845 browser APIs (Chromium 161 on Windows; 1,842 on Linux in CI, 21/12/2026) are replaced with wrappers: 55 interfaces (`Navigator`, `Screen`, canvas, WebGL, audio, `Permissions`, plugins, ...), the accessors of `window` and some `Object` statics. A wrapper counts the access only when the call stack contains the script's URL, so what the harness or the page does is not counted.
3. **Wrappers look native.** They keep the original `name` and `length`, have no `prototype`, cannot be called with `new`, and `Function.prototype.toString` returns the original `[native code]` text for them, and for itself. What the page needs to hand data back sits under `Symbol.for` keys, so listing the names of `window` (as BotD does) does not show it.
4. **Static scan.** Without running anything, Babel reads every property name and string literal and matches them against the same 1,845 APIs.
5. **Diff.** Two readouts of the same kind give the APIs added, removed, and changed (count or arguments).

Each of these protections has a test that fails when it is taken out: counting the harness's accesses, the `toString` text, a name visible on `window`, and a request that leaves the machine.

## Usage

```
npm install
npx playwright install chromium
npm run build

node dist/cli.js probe sensor.js --call "SomeSensor.run()" --out before.json
node dist/cli.js probe sensor-new.js --call "SomeSensor.run()" --out after.json
node dist/cli.js diff before.json after.json

node dist/cli.js catalog --out data/catalog-chromium.json      # the APIs the probe can see
node dist/cli.js static sensor.js --catalog data/catalog-chromium.json
```

`--call` is an expression evaluated after the script loads, for sensors that do nothing until asked. `--wait <ms>` (default 500) leaves time for timers the script schedules.

## Limits

- **String checks after a listing are invisible.** BotD calls `Object.getOwnPropertyNames(window)` and looks for names such as `callPhantom` in plain JavaScript. The readout shows the call, not which names it looks for.
- **The instrumentation can be detected** by a script that looks for it: accessors where a native page has data properties, timing, symbols on `window`. The readout shows the path the script took under instrumentation, in headless Chromium. Comparing two builds under the same instrumentation is fair; claiming what the script does in a user's browser is not.
- **Only what is in the catalog.** An interface outside the list of 55 is not counted. Frames are covered only where Playwright runs init scripts.
- **Static scan, not deobfuscation.** [webcrack](https://github.com/j4k0xb/webcrack) (MIT) would undo obfuscator.io string arrays, but its `isolated-vm` dependency did not compile on Node 26.12.1 on Windows (21/12/2026). The project runs untrusted code only in the browser, not in Node.
- **Code and licences.** The repository holds the tool, readouts and tests on open-source code (BotD, MIT; javascript-obfuscator, BSD-2). It does not publish deobfuscated code of commercial anti-bot products.

## Development

```
npm test               # unit tests + Chromium tests of the instrumentation
npm run typecheck
npm run lint
npm run evaluate       # BotD clean vs. obfuscated; exits 1 if the result changes
```

TypeScript, Playwright, Babel, Vitest. MIT licence.
