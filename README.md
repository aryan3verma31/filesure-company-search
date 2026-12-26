# FileSure · company search

A search page over a 600-company sample register, built for the FileSure take-home project.

**Live page:** https://aryan3verma31.github.io/filesure-company-search/
**Data:** `data/companies.csv` — the 600-company list supplied with the brief.

## What it does

- Finds a company by **registered name, former name, or company number**, and still finds it when the spelling is off.
- Shows enough on every row to tell near-twins apart: registered name, former name, company number, state, status, incorporation date and paid-up capital.
- **Filters by state and status**, on top of the search.
- Says plainly when nothing matches, offers the closest names in the register, and explains what to try next.
- Works on a phone and on a laptop; the search state lives in the URL, so a result set can be shared.

## Run it

It is a static site with no build step and no dependencies.

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Opening `index.html` straight from disk will not work: the page fetches `data/companies.csv`, and browsers block `fetch` on `file://`.

## How the search works

1. **Normalise.** Lowercase, `&` becomes `and`, punctuation becomes spaces. Then the legal ending (`Private Limited`, `Pvt Ltd`, `Limited`, `LLP`, `OPC`) and typed honorifics (`M/s`, `Shri`) are dropped from the query and from every record. They carry no identity: 506 of the 600 names end in `Private Limited`, so leaving them in makes every company look like every other one.
2. **Score each record** on four strings: full name, name without the legal ending, full former name, former name without the legal ending. Best score wins.
   - Company number, full or partial: top of the list.
   - Exact name, exact name without the legal ending, prefix, substring: 0.85 and up.
   - Every query word starts a word in the record: 0.8.
   - Otherwise fuzzy: each query word is compared to its closest word in the record with Levenshtein distance. The **weakest** word has to be close too (0.65), not just the average, or `chandika textiles` would ride into every `... Textiles ...` company on the strength of one word.
3. **Sort** by score, then name, state and incorporation date, so companies that share a name land next to each other and are easy to compare.
4. **Mark** renamed companies ("Formerly …") and companies that share a name with others ("6 companies share this name").

Everything runs in the browser over 600 rows: no server, no API key, no network calls.

## Design decisions

- **The first screen teaches instead of dumping.** No query means no 600-row list: three example searches and three tips. The register is 600 rows; a wall of them is not an answer.
- **The page gets out of the way once you search.** The headline and blurb shrink so the first results sit above the fold on a 390px phone.
- **Empty states are specific.** Three different ones: nothing typed yet (examples and tips), nothing matches (closest names, as buttons that run the search), and "matches the name, but not the filters" (offers to clear the filters rather than pretending there is no such company).
- **Near-twins are the normal case, not the edge case.** 498 of the 600 records share a base name with at least one other company, and some share name + state + status exactly. The company number is the only unique key, so it is shown in monospace on every row and can be copied from the expanded row.
- **No framework, no CDN.** One CSS file and one JS file, about 40 KB in total. It loads instantly, works offline after first paint, and there is nothing to explain away in the walkthrough.
- **Keyboard.** `/` focuses the search, arrow keys walk the results, Enter opens a row, Escape clears.

## Accessibility and mobile

- Real `<label>`s, `<button>`s and `<ol>`/`<li>` markup; the result count is an `aria-live` region.
- Visible focus rings, 44px tap targets, no colour-only meaning (status pills carry text as well as colour).
- Layout reflows to a single column under 640px; the filters stay side by side so they do not eat the screen.
- `prefers-reduced-motion` is respected.

## Testing

Checked by hand and with a scripted browser (Chrome, Playwright) at 1280×900 and 390×844:

| Query | Expected | Result |
| --- | --- | --- |
| `chandika textiles` | the 5 Chandika Textiles records first | 5, exact names first |
| `chandka txtiles` | same 5 despite two typos | 5 |
| `chandika textiles private limited` | same 5, legal ending ignored | 5 |
| `harbourly electricals` | renamed companies that used to be Harbourly Electricals | 7, "Formerly" shown |
| `U63241UP2023` | the one company with that number prefix | 1 |
| `m/s chandika` | honorific ignored | 20 Chandika companies |
| `pvt ltd` | explains that this is only the legal ending | explained, no fake matches |
| `xyz textiles` | no match, three closest names offered | 3 suggestions |
| `<img src=x onerror=alert(1)>` | no match, nothing executed | no match, text only |

## What is not here

- No server-side search, no pagination: 600 rows do not need either. At 600,000 the scoring would move to a search index.
- No fuzzy search on the company number's state/year segments; numbers match as substrings only.
