# Card Vendor Weekly

A free website for local Pokémon and One Piece card vendors around Rhode Island and nearby MA/CT: this week's retail plays and skips, 7-day price movers, a price search, restocks, card shows, and optional sell/hold/grade flags for an inventory you load yourself.

Everything runs in the visitor's browser. Inventories are never uploaded anywhere.

## Files

- `index.html`: the page. `styles.css`: how it looks. `app.js`: how it works. All three are needed.
- `market.json`: this week's market data (plays, drops, shows, risks). Scheduled Claude tasks update it: in full on Mondays, Thursdays and Sundays, with light checks on other days.
- `update-prices.mjs`: gets TCGplayer prices from [TCGCSV](https://tcgcsv.com) once a day and keeps a saved copy.
- `build-research.mjs`: builds the 7-day movers, a small sealed price list and the creator video list.
- `photo-*.svg`: product photos.
- `.github/workflows/site.yml`: runs the two scripts and publishes the site, daily and after every change.

## Good to know

- This is a public repository. It holds only public market data, never anyone's inventory.
- The advice comes from simple rules, not AI. Profit assumes selling at a card show for 80% of TCGplayer market.
- Visits are counted with GoatCounter, without cookies.
- This is research to help people decide, not financial advice.
