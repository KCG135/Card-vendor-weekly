# Card Vendor Weekly

A free website for local Pokémon and One Piece card vendors. Upload an inventory spreadsheet (or type a list), answer a few questions, and get a weekly plan: what to sell, hold or grade, what's worth buying at retail, plus upcoming drops and card shows around Rhode Island and nearby MA/CT.

Everything runs in the visitor's browser. Inventories are never uploaded anywhere.

## Files

- `index.html`: the website
- `market.json`: this week's market data (prices, drops, shows, risks). Replace it each week.
- `sample-inventory.csv`: a made-up inventory you can use to test uploads

## Put it online (one time)

1. Create a free account at https://github.com/signup and verify your email.
2. Click **+** (top right), then **New repository**. Name it `card-vendor-weekly`, choose **Public**, and click **Create repository**.
3. On the new page, click **uploading an existing file**. Drag in all the files from this folder, then click **Commit changes**.
4. Go to **Settings**, then **Pages** (left menu). Under **Branch**, choose `main` and `/ (root)`, then click **Save**.
5. After 1–2 minutes, refresh that page. Your link appears at the top: `https://YOUR-USERNAME.github.io/card-vendor-weekly/`

## Update it each week

1. Open your repository on github.com.
2. Click **Add file**, then **Upload files**, and drag in the new `market.json`.
3. Click **Commit changes**. The site updates within about a minute.

## Good to know

- A public repository means anyone can see these files. They hold only public market data, never anyone's inventory.
- The advice comes from simple rules, not AI. The rule numbers (flip profit, grading fee, sales tax) live in the `rules` section of `market.json`.
- This is research to help people decide, not financial advice.
