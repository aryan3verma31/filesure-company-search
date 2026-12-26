**Live page:** https://aryan3verma31.github.io/filesure-company-search/

# FileSure Company Search

A responsive, no-framework company directory built with plain HTML, CSS and JavaScript.

## Files
- `index.html`
- `styles.css`
- `app.js`
- `data/companies.csv` (the supplied 600-company dataset)

## Run locally
`fetch()` does not reliably work from a `file://` URL. Start a local static server from this folder:

```bash
python -m http.server 5500
```

Then open http://localhost:5500

## Included
- Search by current company name, former name, or partial CIN.
- Typo-tolerant name matching using Damerau–Levenshtein distance and token matching.
- Former-name label: `Formerly <old name>`.
- State and company-status filters.
- Empty state with closest company-name suggestions.
- Responsive layout designed for narrow mobile screens, including 390px.
- No framework, CDN, dependencies, or build step.
