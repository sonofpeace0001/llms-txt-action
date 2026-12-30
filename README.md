# llms-txt-action

Regenerate `/llms.txt` and `/llms-full.txt` on every push to `main` using the Context.dev Map URLs and Scrape APIs.

## The problem

Teams ship an `llms.txt` file once and forget it. A month later, docs routes have moved, new endpoints are missing, and AI coding agents read stale links or parse bloated HTML.

`llms-txt-action` runs on every push to `main` (or locally via CLI). It maps your domain with Context.dev, buckets routes into `llms.txt` sections, scrapes a capped number of priority pages to clean Markdown for `llms-full.txt`, and writes both files ready to serve at your site root.

## What's inside

| File | What it does |
| --- | --- |
| `action.yml` | Composite GitHub Action that runs on every push to `main` and exports output paths, counts, and credits used. |
| `bin/llms-txt.mjs` | Zero-dependency CLI (Node 18+) run with `node bin/llms-txt.mjs` (not published to npm). Reads `CONTEXT_API_KEY` from env only. |
| `lib/generator.mjs` | Domain normalization, section bucketing (`Documentation`, `API Reference`, `Pricing`, `Blog`, `Changelog`, `Company`, `Legal`, `Optional`), priority page selection, and `llms.txt` / `llms-full.txt` rendering. |
| `examples/update-llms-txt.yml` | Ready-to-copy workflow that commits updated files only when the index changes. |
| `test/generator.test.mjs` | Unit tests via `node --test`. |

## Quickstart (CLI)

You need a Context.dev API key in `CONTEXT_API_KEY`. Get a free key here: https://link.context.dev/son-of-peace-free (ambassador referral link).

```bash
export CONTEXT_API_KEY=your_key_here
node bin/llms-txt.mjs docs.example.com --out public --max-pages 12
```

Or run directly from a local clone:

```bash
node bin/llms-txt.mjs docs.example.com --out public --max-pages 12
```

Options:

- `--out <dir>` output directory (default: `public`)
- `--max-pages <n>` max priority pages scraped into `llms-full.txt` (default: `12`)
- `--max-links <n>` max URLs requested from Context.dev Map URLs API (default: `200`)
- `--title <text>` override the H1 site title
- `--summary <text>` override the blockquote summary
- `--url-regex <pattern>` filter mapped URLs by regex
- `--exclude-url-regex <pattern>` exclude mapped URLs matching regex
- `--include-subdomains` include subdomain URLs when mapping
- `--json-report <file>` save a JSON run and credit report

## GitHub Action workflow

Add `CONTEXT_API_KEY` to your repository secrets, then drop this file into `.github/workflows/update-llms-txt.yml`:

```yaml
name: Update llms.txt on deploy

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: write

jobs:
  llms-txt:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: "20"

      - name: Regenerate llms.txt and llms-full.txt
        uses: sonofpeace0001/llms-txt-action@v0.1.0
        with:
          domain: docs.example.com
          out-dir: public
          max-pages: 12
          context-api-key: ${{ secrets.CONTEXT_API_KEY }}

      - name: Commit updated index if changed
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add public/llms.txt public/llms-full.txt
          if ! git diff --cached --quiet; then
            git commit -m "chore: update llms.txt and llms-full.txt"
            git push
          fi
```

## Credit cost per run

Pricing follows https://docs.context.dev/account/credits:

| Step | Endpoint | Credits |
| --- | --- | --- |
| Map domain URLs | `GET /v1/web/urls` (without `search`) | 1 credit per run |
| Scrape priority pages to Markdown | `POST /v1/web/scrape` (`formats: { markdown: true }`) | 1 credit per scraped page |

At standard pricing, a run uses about **`1 + min(pages_found, max_pages)` credits**. Only the number of scraped pages is capped. Account settings such as Burst Mode can raise the per-call cost, so check https://docs.context.dev/account/credits for your account.

- With the default `max-pages: 12`, a run scrapes at most 12 pages (13 credits at standard pricing on our test run).
- Lower `max-pages` to `5` to scrape at most 5 pages, or set `0` to regenerate only the `llms.txt` link index with no scrape calls.

## Verified runs (2026-12-30 UTC)

| Domain | `max-pages` | URLs mapped | Pages scraped | `llms.txt` | `llms-full.txt` | Runtime | Credits |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `docs.context.dev` | 12 | 200 | 12 | 11,658 B | 368,787 B | 6.11 s | 13 |
| `hono.dev` | 8 | 3 | 3 | 837 B | 21,107 B | 4.84 s | 4 |

## Tests

```bash
npm test
```

## Built on Context.dev

Built on Context.dev using the [Map a site API](https://docs.context.dev/api-reference/web-scraping/map) and the [Scrape Anything API](https://docs.context.dev/api-reference/web-scraping/scrape). Section bucketing (up to 20 links per regular section and 15 in `Optional`, up to 12 priority pages scraped by default) mirrors the [Context.dev llms.txt Generator](https://www.context.dev/free-tools/llms-txt-generator).

License: MIT
