#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  normalizeDomain,
  bucketUrls,
  selectPriorityUrls,
  renderLlmsTxt,
  renderLlmsFullTxt,
  mapDomainUrls,
  scrapeUrlMarkdown,
} from "../lib/generator.mjs";

function printHelp() {
  console.log(`llms-txt-action - Regenerate llms.txt and llms-full.txt via Context.dev

Usage:
  npx llms-txt-action <domain> [options]

Options:
  --out <dir>                 Output directory (default: public)
  --max-pages <n>             Max priority pages to scrape into llms-full.txt (default: 12)
  --max-links <n>             Max URLs to request from Map API (default: 200)
  --title <text>              Override H1 title in llms.txt
  --summary <text>            Override blockquote summary in llms.txt
  --url-regex <pattern>       Pass urlRegex filter to Map API
  --exclude-url-regex <pat>   Pass excludeUrlRegex filter to Map API
  --include-subdomains        Include subdomains when mapping
  --json-report <file>        Write machine-readable run and credit log JSON
  --github-output             Append outputs to GITHUB_OUTPUT if set
  --help                      Show this help

Environment:
  CONTEXT_API_KEY             Required Context.dev API key
`);
}

function parseArgs(argv) {
  const opts = {
    domain: "",
    outDir: "public",
    maxPages: 12,
    maxLinks: 200,
    title: "",
    summary: "",
    urlRegex: "",
    excludeUrlRegex: "",
    includeSubdomains: false,
    jsonReport: "",
    githubOutput: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      opts.help = true;
    } else if (a === "--out") {
      opts.outDir = argv[++i];
    } else if (a === "--max-pages") {
      opts.maxPages = Number(argv[++i]);
    } else if (a === "--max-links") {
      opts.maxLinks = Number(argv[++i]);
    } else if (a === "--title") {
      opts.title = argv[++i] || "";
    } else if (a === "--summary") {
      opts.summary = argv[++i] || "";
    } else if (a === "--url-regex") {
      opts.urlRegex = argv[++i] || "";
    } else if (a === "--exclude-url-regex") {
      opts.excludeUrlRegex = argv[++i] || "";
    } else if (a === "--include-subdomains") {
      opts.includeSubdomains = true;
    } else if (a === "--json-report") {
      opts.jsonReport = argv[++i] || "";
    } else if (a === "--github-output") {
      opts.githubOutput = true;
    } else if (!a.startsWith("-") && !opts.domain) {
      opts.domain = a;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.domain) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  const apiKey = (process.env.CONTEXT_API_KEY || "").trim();
  if (!apiKey) {
    console.error("Error: CONTEXT_API_KEY environment variable is required.");
    process.exit(1);
  }

  const domain = normalizeDomain(opts.domain);
  const t0 = Date.now();
  const utcStart = new Date().toISOString();
  const callLog = [];

  console.log(`[llms-txt-action] domain=${domain} max_pages=${opts.maxPages} out=${opts.outDir}`);
  console.log(`[llms-txt-action] mapping URLs via Context.dev GET /v1/web/urls ...`);

  const mapped = await mapDomainUrls({
    domain,
    apiKey,
    maxLinks: opts.maxLinks,
    includeSubdomains: opts.includeSubdomains,
    urlRegex: opts.urlRegex,
    excludeUrlRegex: opts.excludeUrlRegex,
  });

  callLog.push({
    utc: mapped.utcTime,
    endpoint: mapped.endpoint,
    target: domain,
    credits: mapped.creditsUsed,
    ok: true,
    urlsReturned: mapped.urls.length,
  });

  console.log(
    `[llms-txt-action] mapped ${mapped.urls.length} URLs (credits=${mapped.creditsUsed})`
  );

  const buckets = bucketUrls(mapped.urls);
  const priority = selectPriorityUrls(buckets, opts.maxPages);
  console.log(`[llms-txt-action] scraping ${priority.length} priority pages via POST /v1/web/scrape ...`);

  const scrapedPages = [];
  const scrapedMap = new Map();
  let totalCredits = mapped.creditsUsed;

  for (let i = 0; i < priority.length; i++) {
    const item = priority[i];
    const res = await scrapeUrlMarkdown({ url: item.url, apiKey });
    totalCredits += res.creditsUsed;
    callLog.push({
      utc: res.utcTime,
      endpoint: res.endpoint,
      target: item.url,
      credits: res.creditsUsed,
      ok: res.ok,
      status: res.status,
      bytes: res.ok ? Buffer.byteLength(res.markdown, "utf8") : 0,
    });
    if (res.ok) {
      scrapedPages.push(res);
      scrapedMap.set(item.url, res);
      console.log(
        `  [${i + 1}/${priority.length}] ok (${Buffer.byteLength(res.markdown, "utf8")} B, credits=${res.creditsUsed}) ${item.url}`
      );
    } else {
      console.log(
        `  [${i + 1}/${priority.length}] skip (status=${res.status}, credits=${res.creditsUsed}) ${item.url}`
      );
    }
  }

  // Prefer root page title/description if not overridden
  const rootScraped =
    scrapedPages.find((p) => {
      try {
        return new URL(p.url).pathname === "/";
      } catch {
        return false;
      }
    });

  const resolvedTitle = opts.title || rootScraped?.title || domain;
  const resolvedSummary = opts.summary || rootScraped?.description || "";

  const llmsTxt = renderLlmsTxt({
    domain,
    title: resolvedTitle,
    summary: resolvedSummary,
    buckets,
    scrapedMap,
  });

  const llmsFullTxt = renderLlmsFullTxt({
    domain,
    title: resolvedTitle,
    summary: resolvedSummary,
    scrapedPages,
  });

  fs.mkdirSync(opts.outDir, { recursive: true });
  const llmsPath = path.join(opts.outDir, "llms.txt");
  const llmsFullPath = path.join(opts.outDir, "llms-full.txt");
  fs.writeFileSync(llmsPath, llmsTxt, "utf8");
  fs.writeFileSync(llmsFullPath, llmsFullTxt, "utf8");

  const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(2));
  const utcEnd = new Date().toISOString();

  const summary = {
    domain,
    utcStart,
    utcEnd,
    elapsedSec,
    urlsMapped: mapped.urls.length,
    pagesAttempted: priority.length,
    pagesScraped: scrapedPages.length,
    totalCredits,
    llmsTxtPath: llmsPath,
    llmsTxtBytes: Buffer.byteLength(llmsTxt, "utf8"),
    llmsTxtLines: llmsTxt.split("\n").length - 1,
    llmsFullTxtPath: llmsFullPath,
    llmsFullTxtBytes: Buffer.byteLength(llmsFullTxt, "utf8"),
    llmsFullTxtLines: llmsFullTxt.split("\n").length - 1,
    sections: Object.fromEntries(
      Object.entries(buckets)
        .filter(([, arr]) => arr.length > 0)
        .map(([k, arr]) => [k, arr.length])
    ),
    calls: callLog,
  };

  if (opts.jsonReport) {
    fs.mkdirSync(path.dirname(opts.jsonReport), { recursive: true });
    fs.writeFileSync(opts.jsonReport, JSON.stringify(summary, null, 2) + "\n", "utf8");
  }

  if (opts.githubOutput && process.env.GITHUB_OUTPUT) {
    const outLines = [
      `llms_txt_path=${llmsPath}`,
      `llms_full_txt_path=${llmsFullPath}`,
      `urls_mapped=${mapped.urls.length}`,
      `pages_scraped=${scrapedPages.length}`,
      `credits_used=${totalCredits}`,
    ];
    fs.appendFileSync(process.env.GITHUB_OUTPUT, outLines.join("\n") + "\n", "utf8");
  }

  console.log(
    `[llms-txt-action] wrote ${llmsPath} (${summary.llmsTxtBytes} B) and ${llmsFullPath} (${summary.llmsFullTxtBytes} B) in ${elapsedSec}s | total_credits=${totalCredits}`
  );
}

main().catch((err) => {
  console.error(`[llms-txt-action] error: ${err.message}`);
  process.exit(1);
});
