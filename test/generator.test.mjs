import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeDomain,
  classifyUrl,
  bucketUrls,
  selectPriorityUrls,
  renderLlmsTxt,
  renderLlmsFullTxt,
  REGULAR_SECTION_CAP,
  OPTIONAL_SECTION_CAP,
} from "../lib/generator.mjs";

test("normalizeDomain strips protocol, path, and uppercase", () => {
  assert.equal(normalizeDomain("HTTPS://Docs.Example.com/quickstart?ref=1"), "docs.example.com");
  assert.equal(normalizeDomain("stripe.com"), "stripe.com");
});

test("classifyUrl maps paths into documented sections", () => {
  assert.equal(classifyUrl("https://example.com/docs/quickstart"), "Documentation");
  assert.equal(classifyUrl("https://example.com/api-reference/scrape"), "API Reference");
  assert.equal(classifyUrl("https://example.com/pricing"), "Pricing");
  assert.equal(classifyUrl("https://example.com/changelog"), "Changelog");
  assert.equal(classifyUrl("https://example.com/blog/launch"), "Blog");
  assert.equal(classifyUrl("https://example.com/about"), "Company");
  assert.equal(classifyUrl("https://example.com/privacy"), "Legal");
  assert.equal(classifyUrl("https://example.com/random-page"), "Optional");
});

test("bucketUrls enforces section caps (20 regular, 15 Optional)", () => {
  const urls = [];
  for (let i = 0; i < 30; i++) urls.push({ url: `https://example.com/docs/p${i}` });
  for (let i = 0; i < 25; i++) urls.push({ url: `https://example.com/misc-${i}` });
  const buckets = bucketUrls(urls);
  assert.equal(buckets.Documentation.length, REGULAR_SECTION_CAP);
  assert.equal(buckets.Optional.length, OPTIONAL_SECTION_CAP);
});

test("selectPriorityUrls caps pages scraped and prefers docs over legal", () => {
  const buckets = bucketUrls([
    { url: "https://example.com/privacy" },
    { url: "https://example.com/docs/quickstart" },
    { url: "https://example.com/api-reference/map" },
    { url: "https://example.com/pricing" },
  ]);
  const picked = selectPriorityUrls(buckets, 2);
  assert.equal(picked.length, 2);
  assert.equal(picked[0].url, "https://example.com/docs/quickstart");
  assert.equal(picked[1].url, "https://example.com/api-reference/map");
});

test("renderLlmsTxt and renderLlmsFullTxt follow llms.txt spec structure", () => {
  const buckets = bucketUrls([
    { url: "https://example.com/docs/start", title: "Quickstart", description: "Install in 2 minutes." },
  ]);
  const llms = renderLlmsTxt({ domain: "example.com", title: "Example Docs", summary: "Developer docs.", buckets });
  assert.match(llms, /^# Example Docs\n\n> Developer docs\./);
  assert.match(llms, /## Documentation\n\n- \[Quickstart\]\(https:\/\/example\.com\/docs\/start\): Install in 2 minutes\./);

  const full = renderLlmsFullTxt({
    domain: "example.com",
    title: "Example Docs",
    summary: "Developer docs.",
    scrapedPages: [{ url: "https://example.com/docs/start", title: "Quickstart", markdown: "# Quickstart\nHello." }],
  });
  assert.match(full, /^# Example Docs\n\n> Developer docs\./);
  assert.match(full, /Source: https:\/\/example\.com\/docs\/start/);
});
