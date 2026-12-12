# Third-party notices

ResumeWrite ships a few files made by others. They are stored byte for byte in `docs/` and served from the same site as the
app, so nothing is loaded from a font service or CDN at run time (the optional Anthropic SDK is the one exception; it loads
only in API-key mode, as described in the README).

## Fonts

Both families are licensed under the [SIL Open Font License 1.1](https://openfontlicense.org). The files are the Latin
subsets published in the `@fontsource` packages (version 5.3.1), downloaded from jsDelivr.

| File | Family, weight | SHA-256 |
|---|---|---|
| `docs/fonts/geologica-latin-400-normal.woff2` | Geologica Regular (400) | `e3aae6d6a83f513fccd065304747817348774e7a48cc071d28e579e6e8f80267` |
| `docs/fonts/geologica-latin-500-normal.woff2` | Geologica Medium (500) | `ea1093e7b574df68e042c2e67bd47a48b51e17913f1a376a22a0f127b585ef25` |
| `docs/fonts/geologica-latin-600-normal.woff2` | Geologica SemiBold (600) | `a910522acef392fe5db3b9d82e1e928e51193baef781ac6a53276a87168026a3` |
| `docs/fonts/newsreader-latin-600-normal.woff2` | Newsreader SemiBold (600) | `05c91a26d19a61eafe7ce8e0b77eff3fd279ce994dc89f432f4cd06784935e84` |

- **Geologica**: Copyright 2022 The Geologica Project Authors (https://github.com/googlefonts/geologica).
- **Newsreader**: Copyright 2020 The Newsreader Project Authors (https://github.com/productiontype/Newsreader).

## Libraries

`docs/vendor/` holds pinned builds of jsPDF 4.2.1 (MIT), docx 9.16.2 (MIT), mammoth 1.13.0 (BSD-2-Clause) and pdf.js
6.5.438 (Apache-2.0). Each file keeps its own licence header.
