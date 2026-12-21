# Evaluation: @fingerprintjs/botd 2.0.0, clean vs. javascript-obfuscator 5.12.2

2026-12-21 · chromium 161.0.8219.4 · seed 20261221 · 3 runs per variant · catalog of 1845 APIs

| Variant | Bytes | Dynamic APIs | Dynamic recall | Extra APIs | Static APIs | Static recall | `detect()` same as clean |
|---|---:|---:|---:|---:|---:|---:|---|
| clean | 27501 | 33 | 1 | 0 | 43 | 1 | yes |
| low-obfuscation | 27924 | 33 | 1 | 0 | 46 | 1 | yes |
| medium-obfuscation | 124807 | 33 | 1 | 0 | 16 | 0.349 | yes |
| high-obfuscation | 323490 | 33 | 1 | 0 | 4 | 0.093 | yes |

Dynamic recall: share of the APIs seen in every clean run that are also seen in every run of the variant.
Static recall: share of the APIs the static scan finds in the clean source that it still finds in the variant.
Extra APIs: seen in some run of the variant and in no clean run (code the obfuscator adds).

## Change detection

Control: `getWebDriver()` returns before reading `navigator.webdriver`. Expected diff against clean: that one API removed, nothing added.

| Control | Removed | Added | Exactly the expected change |
|---|---|---|---|
| control | `Navigator.prototype.webdriver` | none | yes |
| control + high-obfuscation | `Navigator.prototype.webdriver` | none | yes |

## clean

- missed by the dynamic readout: none
- extra: none
- page errors: none

## low-obfuscation

- missed by the dynamic readout: none
- extra: none
- page errors: none

## medium-obfuscation

- missed by the dynamic readout: none
- extra: none
- page errors: none

## high-obfuscation

- missed by the dynamic readout: none
- extra: none
- page errors: none
