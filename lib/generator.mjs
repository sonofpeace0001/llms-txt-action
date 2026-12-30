const API_BASE = "https://api.context.dev/v1";

// Section order and caps match the documented Context.dev llms.txt Generator structure:
// Documentation, API Reference, Pricing, Blog, Changelog, Company, Legal, Optional
// (up to 20 links per regular section, 15 in Optional).
export const SECTION_ORDER = [
  "Documentation",
  "API Reference",
  "Pricing",
  "Blog",
  "Changelog",
  "Company",
  "Legal",
  "Optional",
];

export const REGULAR_SECTION_CAP = 20;
export const OPTIONAL_SECTION_CAP = 15;

export function normalizeDomain(input) {
  const raw = String(input || "").trim();
  if (!raw) throw new Error("Domain is required");
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const u = new URL(withProto);
  return u.hostname.toLowerCase();
}

export function slugToTitle(urlStr) {
  try {
    const u = new URL(urlStr);
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length === 0) return u.hostname;
    const last = decodeURIComponent(parts[parts.length - 1]).replace(/\.(html?|md|php)$/i, "");
    return last
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  } catch {
    return urlStr;
  }
}

export function classifyUrl(urlStr) {
  let pathname = "/";
  try {
    pathname = new URL(urlStr).pathname.toLowerCase();
  } catch {
    return "Optional";
  }

  if (/^\/(api|api-reference|reference|endpoints|sdk|sdks)(\/|$)/.test(pathname) || /\/api-reference(\/|$)/.test(pathname)) {
    return "API Reference";
  }
  if (/^\/(docs|doc|documentation|guide|guides|quickstart|getting-started|learn|tutorials|manual|handbook|concepts|cli|mcp|integrations)(\/|$)/.test(pathname)) {
    return "Documentation";
  }
  if (/^\/(pricing|plans|billing|credits|enterprise)(\/|$)/.test(pathname)) {
    return "Pricing";
  }
  if (/^\/(changelog|releases|release-notes|whats-new|updates)(\/|$)/.test(pathname)) {
    return "Changelog";
  }
  if (/^\/(blog|posts|articles|news|stories|insights)(\/|$)/.test(pathname)) {
    return "Blog";
  }
  if (/^\/(about|company|team|careers|contact|customers|case-studies|security|trust|brand|press)(\/|$)/.test(pathname)) {
    return "Company";
  }
  if (/^\/(legal|privacy|terms|tos|cookies|gdpr|dpa|compliance|sla)(\/|$)/.test(pathname)) {
    return "Legal";
  }
  if (pathname === "/" || pathname === "") {
    return "Documentation";
  }
  return "Optional";
}

export function bucketUrls(urlItems) {
  const buckets = Object.fromEntries(SECTION_ORDER.map((s) => [s, []]));
  const seen = new Set();

  for (const item of urlItems) {
    const rawUrl = typeof item === "string" ? item : item?.url;
    if (!rawUrl || seen.has(rawUrl)) continue;
    seen.add(rawUrl);

    const section = classifyUrl(rawUrl);
    const cap = section === "Optional" ? OPTIONAL_SECTION_CAP : REGULAR_SECTION_CAP;
    if (buckets[section].length >= cap) continue;

    const title = (item?.title || "").trim() || slugToTitle(rawUrl);
    const description = (item?.description || "").trim().replace(/\s+/g, " ");
    buckets[section].push({ url: rawUrl, title, description, section });
  }
  return buckets;
}

export function selectPriorityUrls(buckets, maxPages = 12) {
  const limit = Math.max(0, Number(maxPages) || 0);
  if (limit === 0) return [];

  // Prioritize core docs, API reference, pricing, company, changelog, blog before Optional/Legal
  const priorityOrder = [
    "Documentation",
    "API Reference",
    "Pricing",
    "Company",
    "Changelog",
    "Blog",
    "Optional",
    "Legal",
  ];

  const picked = [];
  const seen = new Set();

  // First pass: up to 4 from Documentation, 3 from API Reference, 2 from Pricing, 1 each from others
  const quotas = {
    Documentation: 5,
    "API Reference": 4,
    Pricing: 1,
    Company: 1,
    Changelog: 1,
    Blog: 1,
    Optional: 1,
    Legal: 0,
  };

  for (const sec of priorityOrder) {
    const q = quotas[sec] ?? 0;
    let taken = 0;
    for (const item of buckets[sec] || []) {
      if (picked.length >= limit || taken >= q) break;
      if (!seen.has(item.url)) {
        seen.add(item.url);
        picked.push(item);
        taken++;
      }
    }
  }

  // Fill remaining slots in priority order
  for (const sec of priorityOrder) {
    for (const item of buckets[sec] || []) {
      if (picked.length >= limit) break;
      if (!seen.has(item.url)) {
        seen.add(item.url);
        picked.push(item);
      }
    }
  }

  return picked;
}

function firstSentence(text, maxLen = 180) {
  const cleaned = String(text || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>\-*\s]+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const m = cleaned.match(/^(.+?[.!?])(?:\s|$)/);
  const s = m ? m[1] : cleaned;
  return s.length > maxLen ? s.slice(0, maxLen - 3).trimEnd() + "..." : s;
}

export function renderLlmsTxt({ domain, title, summary, buckets, scrapedMap = new Map() }) {
  const siteTitle = (title || "").trim() || domain;
  const siteSummary =
    (summary || "").trim() ||
    `Documentation and key pages for ${domain}, indexed for LLM agents and coding assistants.`;

  const lines = [`# ${siteTitle}`, "", `> ${siteSummary}`, ""];

  for (const sec of SECTION_ORDER) {
    const items = buckets[sec] || [];
    if (items.length === 0) continue;
    lines.push(`## ${sec}`, "");
    for (const item of items) {
      const scraped = scrapedMap.get(item.url);
      const linkTitle = (scraped?.title || item.title || slugToTitle(item.url)).replace(/[\[\]]/g, "");
      const desc = scraped?.description || item.description || "";
      if (desc) {
        lines.push(`- [${linkTitle}](${item.url}): ${desc}`);
      } else {
        lines.push(`- [${linkTitle}](${item.url})`);
      }
    }
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function renderLlmsFullTxt({ domain, title, summary, scrapedPages }) {
  const siteTitle = (title || "").trim() || domain;
  const siteSummary =
    (summary || "").trim() ||
    `Full Markdown content from ${scrapedPages.length} priority pages on ${domain}.`;

  const parts = [`# ${siteTitle}`, "", `> ${siteSummary}`, ""];
  for (const p of scrapedPages) {
    parts.push("---", "", `## ${p.title}`, `Source: ${p.url}`, "", p.markdown.trim(), "");
  }
  return parts.join("\n").trimEnd() + "\n";
}

export async function mapDomainUrls({ domain, apiKey, maxLinks = 200, includeSubdomains = false, urlRegex = "", excludeUrlRegex = "", fetchImpl = fetch }) {
  const params = new URLSearchParams({
    domain,
    maxLinks: String(maxLinks),
  });
  if (includeSubdomains) params.set("includeSubdomains", "true");
  if (urlRegex) params.set("urlRegex", urlRegex);
  if (excludeUrlRegex) params.set("excludeUrlRegex", excludeUrlRegex);

  const endpoint = `${API_BASE}/web/urls?${params.toString()}`;
  const startedAt = new Date().toISOString();
  const res = await fetchImpl(endpoint, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "User-Agent": "llms-txt-action/0.1.0",
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Context.dev Map API failed (${res.status}): ${text.slice(0, 240)}`);
  }
  const json = JSON.parse(text);
  const credits = Number(json?.key_metadata?.credits_consumed ?? res.headers.get("x-credits-used") ?? 1);
  return {
    urls: Array.isArray(json.urls) ? json.urls : [],
    creditsUsed: Number.isFinite(credits) ? credits : 1,
    creditsRemaining: json?.key_metadata?.credits_remaining ?? null,
    requestId: json?.request_id ?? null,
    utcTime: startedAt,
    endpoint: "/v1/web/urls",
  };
}

export async function scrapeUrlMarkdown({ url, apiKey, fetchImpl = fetch }) {
  const startedAt = new Date().toISOString();
  const res = await fetchImpl(`${API_BASE}/web/scrape`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": "llms-txt-action/0.1.0",
    },
    body: JSON.stringify({
      url,
      formats: { markdown: true },
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    return {
      url,
      ok: false,
      status: res.status,
      error: text.slice(0, 200),
      creditsUsed: 0,
      utcTime: startedAt,
      endpoint: "/v1/web/scrape",
    };
  }
  const json = JSON.parse(text);
  const md = json?.markdown?.success ? String(json.markdown.data || "") : "";
  const credits = Number(json?.key_metadata?.credits_consumed ?? res.headers.get("x-credits-used") ?? 1);
  const pageTitle = (json?.metadata?.title || "").trim() || slugToTitle(url);
  const desc = (json?.metadata?.description || "").trim() || firstSentence(md);
  return {
    url,
    ok: Boolean(md.trim()),
    status: res.status,
    title: pageTitle,
    description: desc,
    markdown: md,
    creditsUsed: Number.isFinite(credits) ? credits : 1,
    creditsRemaining: json?.key_metadata?.credits_remaining ?? null,
    requestId: json?.request_id ?? null,
    utcTime: startedAt,
    endpoint: "/v1/web/scrape",
  };
}
