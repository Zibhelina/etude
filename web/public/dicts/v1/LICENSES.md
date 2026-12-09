# Spellcheck Dictionary Licenses (`dicts/v1`)

All offline `.dict` packs in this directory are generated reproducibly by
`scripts/build-spell-dicts.py`. Every upstream dictionary source is licensed
under AGPL-3.0-compatible terms (**zero `GPL-2.0-only` sources**).

## Per-Locale Dictionary Sources

| Locale | Mode | Upstream Source | License | Notes |
| --- | --- | --- | --- | --- |
| `en` | `plain` | wooorm/dictionaries (`dictionary-en@4.0.0`, SCOWL en_US 2020.12.07) | `MIT AND BSD` | Permissive dual terms |
| `pt-BR` | `latin-fold` | wooorm/dictionaries (`dictionary-pt@4.0.0`, Projeto VERO pt_BR) | `LGPL-3.0 OR MPL-2.0` | Brazilian Portuguese spelling filter |
| `es` | `latin-fold` | wooorm/dictionaries (`dictionary-es@4.0.0`, RLA-ES) | `GPL-3.0 OR LGPL-3.0 OR MPL-1.1` | Used under LGPL-3.0 / GPL-3.0 |
| `fr` | `latin-fold` | wooorm/dictionaries (`dictionary-fr@3.0.0`, Dicollecte) | `MPL-2.0` | Includes apostrophe elisions and `œ` ligatures |
| `de` | `latin-fold` | wooorm/dictionaries (`dictionary-de@3.0.0`, igerman98 de_DE) | `GPL-3.0` | Upstream dual `GPL-2.0 OR GPL-3.0`; selected under `GPL-3.0` |
| `it` | `latin-fold` | wooorm/dictionaries (`dictionary-it@2.0.0`, Dizionario Italiano 5.0) | `GPL-3.0` | GPL-3.0 |
| `nl` | `latin-fold` | wooorm/dictionaries (`dictionary-nl@2.0.0`, OpenTaal) | `BSD-3-Clause OR CC-BY-3.0` | Used under BSD-3-Clause |
| `pl` | `latin-fold` | wooorm/dictionaries (`dictionary-pl@2.0.0`, Polish Native Lang Project) | `GPL-3.0 OR LGPL-3.0 OR MPL-2.0` | Used under MPL-2.0 / LGPL-3.0 |
| `tr` | `latin-fold` | wooorm/dictionaries (`dictionary-tr@2.0.0`, hunspell-tr) | `MIT` | Preserves dotless `ı` and dotted `İ` |
| `vi` | `vi-conservative` | streetsidesoftware/cspell-dicts (`@cspell/dict-vi-vn@3.0.7`) | `MIT` | Used instead of GPL-2.0 `dictionary-vi` for AGPL-3.0 compatibility |
| `id` | `plain` | LibreOffice/dictionaries `id` (`2022.09.21`, upstream `hunspell-id`, commit `79195b017e6d`) | `LGPL-3.0-only` | AGPL-3.0 compatible |
| `ru` | `cyrillic-yo` | wooorm/dictionaries (`dictionary-ru@3.0.0`, A. Lebedev) | `BSD-3-Clause` | Preserves both `ё` and `й` |
| `uk` | `cyrillic` | wooorm/dictionaries (`dictionary-uk@4.0.0`, spell-uk) | `GPL-3.0` | Preserves `ї`, `є`, `ґ`, `й`, and internal apostrophe |
| `hi` | `indic` | LibreOffice/dictionaries `hi_IN` (`2008.02.01`, GNU Aspell Hindi, commit `79195b017e6d`) | `GPL-3.0` | Upstream `GPL-2.0-or-later`; selected under `GPL-3.0` |

CJK locales (`ja`, `ko`, `zh-CN`, `zh-TW`) are listed in `manifest.json` with
`"mode": "ime"` and ship no `.dict` file (handled by the system IME).

## Frequency Ranking Data

- **`wordfreq` `3.1.1`** (Robyn Speer / Luminoso, https://github.com/rspeer/wordfreq): code licensed under `Apache-2.0`; word frequency data licensed under **`CC-BY-SA-4.0`**.
- Underlying frequency corpora credited by `wordfreq` include Wikipedia, SUBTLEX, OpenSubtitles, Exquisite Corpus, Google Books Ngrams, Leeds Internet Corpus, OSCAR, GlobalVoices, Twitter, and Reddit.
- Frequency rankings are intersected with the authoritative dictionary for each locale to remove unaccented web typos and out-of-locale noise.

## Dual-License Selections

- `de` (`dictionary-de@3.0.0`, igerman98): dual-licensed `GPL-2.0 OR GPL-3.0`; redistributed here under **`GPL-3.0`**.
- `hi` (LibreOffice `dictionaries/hi_IN`, GNU Aspell Hindi): licensed `GPL-2.0-or-later`; redistributed here under **`GPL-3.0`**.
- `vi` (`@cspell/dict-vi-vn@3.0.7`): selected (`MIT`) instead of `dictionary-vi` to avoid `GPL-2.0` licensing conflicts.
