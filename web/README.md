# Krater website

A clickable design preview from the founder's HTML file, moved into Next.js. **All numbers are invented.** There is no wallet, no chain connection and no transaction code.

- `npm install`, then `npm run dev`: http://localhost:3100
- `npm run build`, then `npm start`: what visitors would see. The design system page and the "Preview ... state" switchers exist only in `npm run dev`.

| File | What it holds |
|---|---|
| `src/preview/engine.js` | Every page, as HTML strings, plus the button logic. Text people type must go through `esc()` |
| `src/preview/sample-data.js` | The invented launches and baskets |
| `src/preview/Shell.tsx` | Header, footer, phone menu |
| `app/[[...slug]]/page.tsx` | The list of valid addresses |

Next: read real data from the chain, and turn each page into React components as it gets real data. Until then pages are blank without JavaScript.
