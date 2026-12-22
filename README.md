# CRE Capital Markets & Leverage Snapshot

A static, iframe-ready widget. GitHub Pages serves the files at the repository root. The browser loads Chart.js from jsDelivr and reads `data/rates.json`. Only the scheduled Node.js script contacts FRED.

## Publish and refresh

1. Push the contents of this folder, including `.github/workflows/update-rates.yml`, to the root of a GitHub repository. Place `index.html` on the default branch at the root.
2. In **Settings → Pages**, select **Deploy from a branch**, the default branch and **/(root)**. Save and wait for the first deployment. The included five years of synthetic observations are labeled **Sample data**.
3. [Request a FRED API key](https://fred.stlouisfed.org/docs/api/api_key.html). Under **Settings → Secrets and variables → Actions → New repository secret**, set `FRED_API_KEY`. Keep the key out of source files and the iframe.
4. Open **Actions → Update FRED rates → Run workflow** on the default branch. The first successful refresh replaces the sample, changes the badge to **FRED data** and requests a Pages rebuild. Verify the dates on the published page.

The workflow runs at 14:15 UTC Monday–Friday (6:15 a.m. PST or 7:15 a.m. PDT). It needs permission to push to the default branch and request a Pages build. If a series fails, the previous file stays in place. A [Pages rebuild](https://docs.github.com/en/rest/pages/pages#request-a-github-pages-build) follows each data commit because [GitHub skips automatic builds for pushes using the workflow token](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Embed on thebayappraisers.com

Replace `https://OWNER.github.io/REPOSITORY/` with the published Pages URL. Paste the code into a custom HTML block that permits scripts, or put the script in the parent site's JavaScript settings after the iframe.

```html
<iframe id="cre-snapshot" title="CRE Capital Markets &amp; Leverage Snapshot"
  src="https://OWNER.github.io/REPOSITORY/"
  style="display:block;width:100%;height:1450px;border:0"></iframe>
<script>
  (() => {
    const frame = document.getElementById('cre-snapshot');
    const origin = new URL(frame.src).origin;
    window.addEventListener('message', event => {
      if (event.origin !== origin || event.source !== frame.contentWindow) return;
      const message = event.data;
      if (message?.type !== 'bayAppraisersWidgetHeight') return;
      if (Number.isFinite(message.height) && message.height > 0) {
        frame.style.height = Math.ceil(message.height) + 'px';
      }
    });
  })();
</script>
```

## Preview and use

For local development, run `python -m http.server 8000 --bind 127.0.0.1` from the project root and open [the widget](http://127.0.0.1:8000/). Any static web server works. No install or build is required. Run `node scripts/fetch-fred.mjs` with Node 20+ and the secret set in the environment to refresh locally.

- Select a card or legend entry to isolate a series. Select it again to restore all four. The small charts show 90 days. CSV downloads include actual observation dates within the selected view, with blanks for unpublished values.
- The [FRED observations API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html) supplies DGS10, SOFR, DPRIME and MORTGAGE30US. Changes use the last published value on or before each series’ 30-day or prior-year cutoff. One percentage point equals 100 basis points. The header shows the last data change in Pacific time. Each card shows its own observation date.
- **Stabilized Multifamily** starts at Treasury + 200 bps, 25 years, 65% LTV and a 5.75% cap rate. **Industrial / Retail** uses Treasury + 250 bps, 20 years, 60% and 6.50%. **SBA / Owner-User** uses Prime + 150 bps, 25 years, 80% and 7.50%. These are illustrative inputs.
- Edit the all-in rate directly to pause the spread. Select **Use benchmark + spread**, change the benchmark or choose a preset to reconnect it. **Reset** restores the starting terms.
- Calculations assume fully amortizing monthly payments at a constant annual rate, with no fees. The leverage band includes both ±10 bp boundaries. The coverage check compares the chosen LTV limit against the theoretical maximum at 1.25× DSCR. This ratio alone can exceed 100%.
