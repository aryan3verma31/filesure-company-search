# कंपनी डेटा विश्लेषण

Share link: https://chatgpt.com/share/6b300515-fb94-83ee-9021-9ecd39dab502

Exported from the share page above. Message order as it appears there. Nothing rewritten.


---

## You

[attached file: companies.csv]


---

## ChatGPT

मुझे आपकी **companies.csv** फाइल मिल गई है।

आप इस फाइल के साथ क्या करना चाहते हैं?

1. सभी कंपनियों का डेटा analyze करना।
2. कंपनियों की जानकारी और ranking निकालना।
3. Duplicate और missing data साफ करना।
4. Excel/CSV में रिपोर्ट बनाना।
5. किसी खास criteria के आधार पर कंपनियों को filter करना।

आप अपना उद्देश्य बता दीजिए।


---

## You

"I am doing a take-home project for FileSure, an Indian company-data product. Attached is a CSV of 600 Indian companies with columns company_number, name, old_name, state, incorporated, status, paid_up_capital_inr.

Build a company search page for chartered accountants, lawyers and business owners, using plain HTML, CSS and JavaScript in three files (index.html, styles.css, app.js). No frameworks, no CDN, no build step. Load data/companies.csv with fetch.

It must find a company by name, old name or company number even with a spelling mistake; show enough on each row to tell two similar companies apart; filter by state and status; and say clearly when nothing matches, offering the closest names. Design it as if it goes live on filesure.in tomorrow, and make it work on a 390px phone."

4. Jab pehla version ban jaye, ye bhejo:

"Now make the search forgiving: a misspelt name should still find the company, a former name should find it and the row should say 'Formerly <old name>', and a partial company number should work."


---

## ChatGPT

(Project built successfully)

मैंने FileSure के लिए पूरा Company Search Web App बना दिया है। आपके दिए हुए CSV में मौजूद सभी **600 Indian companies** को शामिल किया है।

**FileSure – Company Search** (Ready)

# 600

Company records included

---

**Implemented features**

- Company name search with spelling mistakes.
- Former name search.
- Partial CIN/company number search.
- `Formerly [old name]` display.
- State and company status filters.
- Closest company name suggestions when no exact match exists.
- Company details to distinguish similar names.
- Responsive design for 390px mobile screens.
- Plain HTML, CSS and JavaScript. No frameworks or CDN.
- CSV loaded using `fetch()`\.

## Project files

**filesure-company-search/**

index.html

styles.css

app.js

data/companies.csv

README.md

---

**Complete project ZIP** (Created)

[Download FileSure Company Search](sandbox:/mnt/data/filesure-company-search.zip)

## Run on Windows

Extract the ZIP, open the project folder in VS Code and run\:



```powershell
python -m http.server 5500
```



Open this address\:

`http://localhost:5500`

**Important\:** Don't open `index.html` directly. The app uses `fetch()` to load the CSV, so use a local server.

JavaScript syntax check passed. The complete project files and CSV are included.

**Next step\:** Test the search with misspellings, former names and partial CINs, then we can refine the UI and search behaviour for the FileSure take-home submission.

---

If you want, I can:

- Enhance UI for mobile friendliness
- Add fuzzy search ranking explanation
- Implement keyboard navigation for search results
