#!/usr/bin/env node
/**
 * Solana Due-Diligence Agent — Long Tail hackathon, AI Agents track.
 *
 * Zero-dependency Node.js CLI (Node 18+). Give it a Solana token ticker or
 * mint address and it autonomously gathers live data from several sources
 * and writes a structured due-diligence MEMO (stdout + memo file).
 *
 *   node dd.mjs BONK
 *   node dd.mjs EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v   # USDC mint
 *   node dd.mjs PENGU --out memo-pengu.md
 *
 * Data, keyless-first (no key needed for a full memo):
 *   - CoinGecko Demo API (api.coingecko.com/api/v3, no key):
 *       /search (ticker -> coin id), /coins/markets (price, 24h change,
 *       market cap, 24h volume), /coins/{id} (Solana mint address, homepage)
 *   - GeckoTerminal public API (api.geckoterminal.com/api/v2, no key):
 *       /networks/solana/tokens/{address} (identity, price, FDV, supply),
 *       /networks/solana/tokens/{address}/pools (top pools, liquidity, age),
 *       /networks/solana/pools/{pool}/trades (recent buy/sell split)
 *   - Public Solana RPC (api.mainnet-beta.solana.com, fallback
 *     solana.publicnode.com): getAccountInfo on the mint -> SPL Mint parse
 *     (mint authority and freeze authority set or revoked)
 * Optional, when COINGECKO_API_KEY is set (env var or .env file):
 *   - CoinGecko Pro API (pro-api.coingecko.com/api/v3):
 *       /onchain/networks/solana/tokens/{address}/top_holders
 *       (top-10 holder concentration), /insights (Coin Insights)
 *     Every Pro call falls back to keyless on failure.
 *
 * Verdict rules (transparent, shown in the memo):
 *   RISKY if any: mint authority still set (can mint infinite supply) OR
 *     top-pool liquidity < $10k OR pool age < 24h with low liquidity.
 *   CAUTION if any: freeze authority still set OR top-10 holders > 50%
 *     (Pro data only) OR sells > 70% of recent trades OR 24h change < -20%.
 *   SAFE otherwise (mint+freeze revoked, deep liquid pools, balanced trades).
 *
 * RESEARCH ONLY: this agent never trades, signs, or moves funds.
 * Every number in the memo comes from a live API response and cites its
 * source inline. If an endpoint fails or data is unavailable, the memo says
 * so instead of inventing figures. Computed verdicts are the agent's own,
 * not CoinGecko's.
 *
 * Attribution: "Data: CoinGecko API" (CoinGecko + GeckoTerminal are the same
 * company's data; GeckoTerminal is CoinGecko's onchain data brand).
 */

import { writeFileSync, readFileSync, existsSync } from "node:fs";

// ---------------------------------------------------------------- config

const DEMO_BASE = "https://api.coingecko.com/api/v3";
const PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const GT_BASE = "https://api.geckoterminal.com/api/v2";
const RPC_ENDPOINTS = [
  "https://api.mainnet-beta.solana.com",
  "https://solana.publicnode.com",
];
const UA = { "User-Agent": "solana-dd-agent/1.0 (Long Tail hackathon)" };
const FETCH_TIMEOUT_MS = 20000;
const GAP_MS = 700; // be gentle with the keyless Demo API rate limit
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// ---------------------------------------------------------------- helpers

function loadDotEnv() {
  try {
    if (!existsSync(".env")) return;
    for (const line of readFileSync(".env", "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  } catch { /* .env is optional */ }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, headers = {}) {
  // Returns { ok, status, data } or { ok: false, status, error }.
  // One retry on 429 after a 30 s wait; no other retries.
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { headers: { ...UA, ...headers }, signal: ctrl.signal });
      clearTimeout(t);
      if (res.status === 429 && attempt === 0) {
        await sleep(30000);
        continue;
      }
      if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}` };
      return { ok: true, status: res.status, data: await res.json() };
    } catch (e) {
      clearTimeout(t);
      if (e.name === "AbortError") return { ok: false, status: 0, error: "timeout" };
      return { ok: false, status: 0, error: String(e.message || e) };
    }
  }
  return { ok: false, status: 429, error: "rate limited (429, retry failed)" };
}

async function rpcGetAccountInfo(mint) {
  // Tries each public RPC in turn. Returns { ok, raw: Buffer } or { ok: false, error }.
  let lastErr = "no RPC endpoint tried";
  for (const endpoint of RPC_ENDPOINTS) {
    const body = JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "getAccountInfo",
      params: [mint, { encoding: "base64" }],
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...UA },
          body, signal: ctrl.signal,
        });
        clearTimeout(t);
        if (res.status === 429 && attempt === 0) { await sleep(30000); continue; }
        if (!res.ok) { lastErr = `HTTP ${res.status} from ${endpoint}`; break; }
        const j = await res.json();
        const b64 = j?.result?.value?.data?.[0];
        if (typeof b64 !== "string") return { ok: false, error: "mint account not found on-chain" };
        return { ok: true, raw: Buffer.from(b64, "base64"), endpoint };
      } catch (e) {
        clearTimeout(t);
        lastErr = e.name === "AbortError" ? `timeout from ${endpoint}` : String(e.message || e);
        break;
      }
    }
  }
  return { ok: false, error: lastErr };
}

function parseSplMint(raw) {
  // SPL Token Mint layout (82 bytes):
  //   0..3   mint_authority_option (u32 LE, 0 = none)
  //   4..35  mint_authority (32 bytes)
  //   36..43 supply (u64 LE)
  //   44     decimals
  //   45     is_initialized
  //   46..49 freeze_authority_option (u32 LE, 0 = none)
  //   50..81 freeze_authority (32 bytes)
  if (!raw || raw.length < 82) return null;
  const mintOpt = raw.readUInt32LE(0);
  const freezeOpt = raw.readUInt32LE(46);
  return {
    mintAuthoritySet: mintOpt !== 0,
    mintAuthority: mintOpt !== 0 ? raw.subarray(4, 36).toString("hex") : null,
    freezeAuthoritySet: freezeOpt !== 0,
    freezeAuthority: freezeOpt !== 0 ? raw.subarray(50, 82).toString("hex") : null,
    supplyRaw: raw.readBigUInt64LE(36).toString(),
    decimals: raw[44],
    initialized: raw[45] === 1,
  };
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strNum = (v) => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

function fmtUsd(n) {
  if (n === null || n === undefined) return "n/a";
  if (n === 0) return "$0";
  if (Math.abs(n) >= 1) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: n < 10 ? 2 : 0 });
  if (Math.abs(n) >= 0.01) return "$" + n.toFixed(4);
  return "$" + n.toPrecision(2);
}

function fmtCompact(n) {
  if (n === null || n === undefined) return "n/a";
  const abs = Math.abs(n);
  if (abs >= 1e12) return "$" + (n / 1e12).toFixed(2) + "T";
  if (abs >= 1e9) return "$" + (n / 1e9).toFixed(1) + "B";
  if (abs >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
  if (abs >= 1e3) return "$" + (n / 1e3).toFixed(1) + "k";
  return fmtUsd(n);
}

function fmtPct(n, digits = 1) {
  if (n === null || n === undefined) return "n/a";
  return (n >= 0 ? "+" : "") + n.toFixed(digits) + "%";
}

function fmtInt(n) {
  if (n === null || n === undefined) return "n/a";
  return Math.round(n).toLocaleString("en-US");
}

function shortDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[m - 1]} ${y}`;
}

function ageStr(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "unknown age";
  const h = ms / 3600000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m old`;
  if (h < 24) return `${h.toFixed(1)}h old`;
  return `${(h / 24).toFixed(1)}d old`;
}

// ---------------------------------------------------------------- fetching

async function searchCoin(query) {
  // Resolve a ticker to a CoinGecko coin id. Prefers an exact symbol match
  // with the best (lowest) market-cap rank.
  const r = await fetchJson(`${DEMO_BASE}/search?query=${encodeURIComponent(query)}`);
  if (!r.ok || !Array.isArray(r.data?.coins)) return { ok: false, error: r.error || "bad response" };
  const q = query.toUpperCase();
  const exact = r.data.coins.filter((c) => (c.symbol || "").toUpperCase() === q);
  const pool = exact.length > 0 ? exact : r.data.coins;
  pool.sort((a, b) => (a.market_cap_rank || 1e9) - (b.market_cap_rank || 1e9));
  const best = pool[0];
  if (!best) return { ok: false, error: `no coin found for "${query}"` };
  return {
    ok: true,
    id: best.id, name: best.name, symbol: (best.symbol || "").toUpperCase(),
    rank: best.market_cap_rank ?? null,
  };
}

async function getMarkets(coinId) {
  const url = `${DEMO_BASE}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(coinId)}&price_change_percentage=24h`;
  const r = await fetchJson(url);
  if (!r.ok || !Array.isArray(r.data) || r.data.length === 0) {
    return { ok: false, error: r.error || "coin not in markets response" };
  }
  const c = r.data[0];
  return {
    ok: true,
    id: c.id, name: c.name, symbol: (c.symbol || "").toUpperCase(),
    price: num(c.current_price), change24h: num(c.price_change_percentage_24h),
    mcap: num(c.market_cap), vol24h: num(c.total_volume),
    rank: c.market_cap_rank ?? null,
  };
}

async function getCoinDetail(coinId) {
  // Light detail call: only the Solana mint address + homepage.
  const url = `${DEMO_BASE}/coins/${encodeURIComponent(coinId)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`;
  const r = await fetchJson(url);
  if (!r.ok || !r.data) return { ok: false, error: r.error || "bad response" };
  const mint = r.data.platforms?.solana || null;
  const homepage = (r.data.links?.homepage || []).find((h) => h) || null;
  return { ok: true, mint, homepage, name: r.data.name, symbol: (r.data.symbol || "").toUpperCase() };
}

async function getGtToken(mint) {
  const r = await fetchJson(`${GT_BASE}/networks/solana/tokens/${mint}`);
  if (!r.ok || !r.data?.data?.attributes) return { ok: false, error: r.error || "bad response" };
  const a = r.data.data.attributes;
  return {
    ok: true,
    address: a.address, name: a.name, symbol: (a.symbol || "").toUpperCase(),
    decimals: a.decimals ?? null, price: strNum(a.price_usd),
    fdv: strNum(a.fdv_usd), mcap: strNum(a.market_cap_usd),
    vol24h: strNum(a.volume_usd?.h24),
    totalSupply: strNum(a.total_supply),
    normalizedTotalSupply: strNum(a.normalized_total_supply),
    coingeckoCoinId: a.coingecko_coin_id || null,
  };
}

function parseGtPool(p) {
  const a = p.attributes || {};
  return {
    name: a.name || "unknown pool",
    dex: p.relationships?.dex?.data?.id || "unknown dex",
    address: a.address || null,
    liq: strNum(a.reserve_in_usd),
    vol24h: strNum(a.volume_usd?.h24),
    change24h: strNum(a.price_change_percentage?.h24),
    createdAt: a.pool_created_at || null,
    txH24: a.transactions?.h24 || null,
  };
}

async function getGtPools(mint) {
  const r = await fetchJson(`${GT_BASE}/networks/solana/tokens/${mint}/pools?page=1`);
  if (!r.ok || !Array.isArray(r.data?.data)) return { ok: false, error: r.error || "bad response" };
  const pools = r.data.data.map(parseGtPool).filter((p) => p.liq !== null);
  pools.sort((a, b) => b.liq - a.liq);
  return { ok: true, pools };
}

async function getGtTrades(poolAddress) {
  // Returns buy/sell counts from the first page (up to 300 recent trades).
  const r = await fetchJson(`${GT_BASE}/networks/solana/pools/${poolAddress}/trades?page=1`);
  if (!r.ok || !Array.isArray(r.data?.data)) return { ok: false, error: r.error || "bad response" };
  let buys = 0, sells = 0;
  for (const t of r.data.data) {
    if (t.attributes?.kind === "buy") buys++;
    else if (t.attributes?.kind === "sell") sells++;
  }
  return { ok: true, buys, sells, total: buys + sells };
}

async function getProTopHolders(key, mint) {
  const r = await fetchJson(
    `${PRO_BASE}/onchain/networks/solana/tokens/${mint}/top_holders`,
    { "x-cg-pro-api-key": key },
  );
  if (!r.ok || !Array.isArray(r.data?.data)) return { ok: false, error: r.error || "bad response" };
  const holders = r.data.data.map((h) => ({
    address: h.attributes?.address || "unknown",
    pct: strNum(h.attributes?.percentage),
  })).filter((h) => h.pct !== null);
  if (holders.length === 0) return { ok: false, error: "no holder data returned" };
  const top10 = holders.slice(0, 10).reduce((s, h) => s + h.pct, 0);
  return { ok: true, holders: holders.slice(0, 10), top10Pct: top10 };
}

async function getInsights(key) {
  const r = await fetchJson(`${PRO_BASE}/insights?per_page=3`, { "x-cg-pro-api-key": key });
  if (!r.ok || !Array.isArray(r.data?.data)) return { ok: false, error: r.error || "bad response" };
  const items = r.data.data.map((i) => ({ title: i.title || "", url: i.url || "" })).filter((i) => i.title);
  return { ok: true, items };
}

// ---------------------------------------------------------------- verdict

function buildVerdict(d) {
  // Returns { level: "SAFE"|"CAUTION"|"RISKY", reasons: [strings] }.
  // Reasons cite the exact live number behind each rule.
  const reasons = [];
  let level = "SAFE";

  const mint = d.security;
  if (mint && mint.ok) {
    if (mint.parsed.mintAuthoritySet) {
      level = "RISKY";
      reasons.push("RISKY — mint authority is still SET: the issuer can mint new supply at will (Source: Solana RPC getAccountInfo on the mint).");
    } else {
      reasons.push("Mint authority REVOKED — no new supply can be minted (Source: Solana RPC getAccountInfo on the mint).");
    }
    if (mint.parsed.freezeAuthoritySet) {
      if (level !== "RISKY") level = "CAUTION";
      reasons.push("CAUTION — freeze authority is still SET: the issuer can freeze holder balances (Source: Solana RPC getAccountInfo on the mint).");
    } else {
      reasons.push("Freeze authority REVOKED — balances cannot be frozen by the issuer (Source: Solana RPC getAccountInfo on the mint).");
    }
  } else if (d.mint) {
    reasons.push(`Security check incomplete — Solana RPC mint lookup failed (${mint?.error || "no data"}). Verdict below rests on market signals only.`);
  } else {
    reasons.push("Security check skipped — no Solana mint address found, so mint/freeze authorities could not be checked. Verdict below rests on market signals only.");
  }

  const top = d.pools?.[0];
  if (top) {
    if (top.liq !== null && top.liq < 10000) {
      level = "RISKY";
      reasons.push(`RISKY — top pool liquidity is only ${fmtCompact(top.liq)} (below the $10k floor) on ${top.name} (Source: GeckoTerminal).`);
    } else {
      reasons.push(`Top pool liquidity is ${fmtCompact(top.liq)} on ${top.name} — deep enough to trade (Source: GeckoTerminal).`);
    }
    const ageMs = top.createdAt ? Date.now() - Date.parse(top.createdAt) : null;
    if (ageMs !== null && ageMs < 24 * 3600000 && top.liq !== null && top.liq < 100000) {
      level = "RISKY";
      reasons.push(`RISKY — top pool is only ${ageStr(top.createdAt)} with ${fmtCompact(top.liq)} liquidity (Source: GeckoTerminal).`);
    }
  } else {
    reasons.push("No pools found on GeckoTerminal — liquidity could not be checked.");
  }

  if (d.holders?.ok && d.holders.top10Pct !== null) {
    if (d.holders.top10Pct > 50) {
      if (level !== "RISKY") level = "CAUTION";
      reasons.push(`CAUTION — top 10 holders own ${d.holders.top10Pct.toFixed(1)}% of supply (above 50%) (Source: CoinGecko Pro top_holders).`);
    } else {
      reasons.push(`Top 10 holders own ${d.holders.top10Pct.toFixed(1)}% of supply — no concentration flag (Source: CoinGecko Pro top_holders).`);
    }
  }

  if (d.trades?.ok && d.trades.total >= 20) {
    const sellShare = (d.trades.sells / d.trades.total) * 100;
    if (sellShare > 70) {
      if (level !== "RISKY") level = "CAUTION";
      reasons.push(`CAUTION — sell pressure: ${sellShare.toFixed(0)}% of the last ${d.trades.total} trades in the top pool were sells (${d.trades.sells} sells / ${d.trades.buys} buys) (Source: GeckoTerminal trades).`);
    } else {
      reasons.push(`Recent trades are balanced: ${sellShare.toFixed(0)}% sells across the last ${d.trades.total} trades in the top pool (Source: GeckoTerminal trades).`);
    }
  } else if (d.trades && !d.trades.ok) {
    reasons.push(`Trade-flow check unavailable — GeckoTerminal trades endpoint failed (${d.trades.error}).`);
  }

  const chg = d.market?.change24h;
  if (chg !== null && chg !== undefined && chg < -20) {
    if (level !== "RISKY") level = "CAUTION";
    reasons.push(`CAUTION — price is down ${fmtPct(chg)} in 24h (Source: CoinGecko).`);
  }

  return { level, reasons };
}

// ---------------------------------------------------------------- memo

function buildMemo(d, verdict) {
  const t = d.token;
  const L = [];
  const badge = { SAFE: "🟢 SAFE", CAUTION: "🟡 CAUTION", RISKY: "🔴 RISKY" }[verdict.level];
  L.push(`# Due-Diligence Memo — ${t.symbol} (${t.name})`);
  L.push(``);
  L.push(`**Verdict: ${badge}**`);
  L.push(``);
  L.push(`Generated ${d.generatedAt} (UTC) by [solana-due-diligence-agent](https://github.com/alkafthok/solana-due-diligence-agent). Mode: ${d.mode}.`);
  L.push(`Research only — this agent never trades, signs, or moves funds. Not financial advice.`);
  L.push(``);
  L.push(`## Verdict — why`);
  L.push(``);
  for (const r of verdict.reasons) L.push(`- ${r}`);
  L.push(``);
  L.push(`## Token identity`);
  L.push(``);
  L.push(`- Name: **${t.name}** (${t.symbol})`);
  L.push(`- Mint address: \`${d.mint || "unknown"}\``);
  if (t.decimals !== null && t.decimals !== undefined) L.push(`- Decimals: ${t.decimals}`);
  if (d.supply !== null && d.supply !== undefined) L.push(`- Total supply: ${d.supply}`);
  if (d.homepage) L.push(`- Homepage: ${d.homepage}`);
  L.push(`- Source: ${d.identitySource}`);
  L.push(``);
  L.push(`## Market — price, market cap, volume`);
  L.push(``);
  if (d.market) {
    L.push(`- Price: **${fmtUsd(d.market.price)}** (${fmtPct(d.market.change24h)} 24h)`);
    L.push(`- Market cap: **${fmtCompact(d.market.mcap)}**${d.market.rank ? ` (rank #${d.market.rank})` : ""}`);
    L.push(`- 24h volume: **${fmtCompact(d.market.vol24h)}**`);
    L.push(`- Source: CoinGecko /coins/markets`);
  } else if (d.gt && d.gt.price !== null) {
    L.push(`- Price: **${fmtUsd(d.gt.price)}** (GeckoTerminal)`);
    L.push(`- Market cap: **${fmtCompact(d.gt.mcap)}** | FDV: **${fmtCompact(d.gt.fdv)}**`);
    L.push(`- 24h volume: **${fmtCompact(d.gt.vol24h)}**`);
    L.push(`- Source: GeckoTerminal token endpoint (CoinGecko /coins/markets was unavailable: ${d.marketError || "no data"})`);
  } else {
    L.push(`- Market data unavailable — CoinGecko /coins/markets failed (${d.marketError || "no data"}) and GeckoTerminal had no price.`);
  }
  L.push(``);
  L.push(`## Top pools — liquidity and age`);
  L.push(``);
  if (d.pools && d.pools.length > 0) {
    L.push(`| Pool | DEX | Liquidity | 24h volume | 24h change | Age |`);
    L.push(`| --- | --- | --- | --- | --- | --- |`);
    for (const p of d.pools.slice(0, 3)) {
      L.push(`| ${p.name} | ${p.dex} | ${fmtCompact(p.liq)} | ${fmtCompact(p.vol24h)} | ${fmtPct(p.change24h)} | ${p.createdAt ? ageStr(p.createdAt) : "unknown"} |`);
    }
    L.push(``);
    L.push(`Source: GeckoTerminal /networks/solana/tokens/{address}/pools`);
  } else {
    L.push(`No pools found — GeckoTerminal pools endpoint ${d.poolsError ? `failed (${d.poolsError})` : "returned nothing usable"}.`);
  }
  L.push(``);
  L.push(`## Recent trades — sell pressure`);
  L.push(``);
  if (d.trades?.ok && d.trades.total > 0) {
    const sellShare = ((d.trades.sells / d.trades.total) * 100).toFixed(0);
    L.push(`- Top pool (${d.pools[0].name}): **${d.trades.buys} buys / ${d.trades.sells} sells** across the last ${d.trades.total} trades — **${sellShare}% sells**.`);
    L.push(`- Source: GeckoTerminal /networks/solana/pools/{pool}/trades`);
  } else if (d.trades && !d.trades.ok) {
    L.push(`- Trade data unavailable — GeckoTerminal trades endpoint failed (${d.trades.error}).`);
  } else {
    L.push(`- No recent trades in the top pool.`);
  }
  L.push(``);
  L.push(`## Security — mint and freeze authority`);
  L.push(``);
  if (d.security?.ok) {
    L.push(`- Mint authority: **${d.security.parsed.mintAuthoritySet ? "SET ⚠️" : "REVOKED ✅"}**`);
    L.push(`- Freeze authority: **${d.security.parsed.freezeAuthoritySet ? "SET ⚠️" : "REVOKED ✅"}**`);
    L.push(`- Source: Solana RPC getAccountInfo on the mint (via ${d.security.endpoint})`);
  } else if (d.mint) {
    L.push(`- Could not be checked — Solana RPC mint lookup failed (${d.security?.error || "no data"}).`);
  } else {
    L.push(`- Could not be checked — no Solana mint address found for this token.`);
  }
  L.push(``);
  L.push(`## Holder concentration`);
  L.push(``);
  if (d.holders?.ok) {
    L.push(`- Top 10 holders own **${d.holders.top10Pct.toFixed(1)}%** of supply.`);
    L.push(`| # | Holder | Share |`);
    L.push(`| --- | --- | --- |`);
    d.holders.holders.forEach((h, i) => {
      L.push(`| ${i + 1} | \`${h.address.slice(0, 8)}…${h.address.slice(-4)}\` | ${h.pct.toFixed(2)}% |`);
    });
    L.push(``);
    L.push(`Source: CoinGecko Pro top_holders`);
  } else if (d.mode.startsWith("pro")) {
    L.push(`- Holder data unavailable — CoinGecko Pro top_holders failed (${d.holders?.error || "no data"}).`);
  } else {
    L.push(`- Holder data unavailable keyless — top holders need the CoinGecko Analyst key (Pro top_holders). The verdict above does not use holder concentration.`);
  }
  if (d.insight) {
    L.push(``);
    L.push(`## Coin Insights`);
    L.push(``);
    L.push(`- ${d.insight.title}${d.insight.url ? ` — ${d.insight.url}` : ""}`);
    L.push(`- Source: CoinGecko Pro /insights`);
  }
  L.push(``);
  L.push(`## Sources`);
  L.push(``);
  for (const s of d.sources) L.push(`- ${s}`);
  if (d.notes.length > 0) {
    L.push(``);
    L.push(`## Notes`);
    L.push(``);
    for (const n of d.notes) L.push(`- ${n}`);
  }
  L.push(``);
  L.push(`Data: CoinGecko API. Solana onchain data via GeckoTerminal and public Solana RPC.`);
  L.push(`This memo is research, not financial advice. The agent never trades, signs, or moves funds.`);
  return L.join("\n");
}

// ---------------------------------------------------------------- main

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { query: null, outFile: null, json: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) out.outFile = args[++i];
    else if (args[i] === "--json") out.json = true;
    else if (args[i] === "--help" || args[i] === "-h") {
      console.log("Usage: node dd.mjs <ticker-or-token-address> [--out FILE] [--json]");
      console.log("Examples: node dd.mjs BONK | node dd.mjs EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
      console.log("Env: COINGECKO_API_KEY (optional; enables Pro top_holders + Coin Insights). Also read from .env.");
      process.exit(0);
    } else if (!out.query) out.query = args[i];
  }
  return out;
}

async function main() {
  loadDotEnv();
  const { query, outFile, json } = parseArgs();
  if (!query) {
    console.error("Usage: node dd.mjs <ticker-or-token-address> [--out FILE] [--json]");
    process.exit(2);
  }
  const key = (process.env.COINGECKO_API_KEY || "").trim();
  const mode = key ? "pro (COINGECKO_API_KEY set)" : "keyless";
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const notes = [];
  const sources = [];

  console.log(`Solana Due-Diligence Agent — ${shortDate(date)}`);
  console.log(`Mode: ${mode}`);
  console.log(`Target: ${query}`);
  console.log(``);

  const isAddress = BASE58_RE.test(query);
  let token = null;      // { name, symbol, decimals }
  let coinId = null;
  let mint = isAddress ? query : null;
  let homepage = null;
  let identitySource = "";
  let market = null;
  let marketError = null;
  let gt = null;

  // --- Step 1: resolve identity ---
  if (isAddress) {
    const g = await getGtToken(query);
    if (g.ok) {
      gt = g;
      token = { name: g.name, symbol: g.symbol, decimals: g.decimals };
      coinId = g.coingeckoCoinId;
      identitySource = "GeckoTerminal token endpoint";
      sources.push("GeckoTerminal /networks/solana/tokens/{address}");
    } else {
      notes.push(`GeckoTerminal token lookup failed: ${g.error}. Identity from CoinGecko search is unavailable for a raw address.`);
      token = { name: query.slice(0, 8) + "…", symbol: "?", decimals: null };
      identitySource = "address only (no metadata resolved)";
    }
  } else {
    const s = await searchCoin(query);
    if (!s.ok) {
      console.error(`ERROR: could not resolve ticker "${query}": ${s.error}`);
      process.exit(1);
    }
    coinId = s.id;
    token = { name: s.name, symbol: s.symbol, decimals: null };
    identitySource = "CoinGecko /search";
    sources.push("CoinGecko Demo API /search");
    await sleep(GAP_MS);
    const det = await getCoinDetail(coinId);
    if (det.ok) {
      if (det.mint) mint = det.mint;
      if (det.homepage) homepage = det.homepage;
      if (det.name) token.name = det.name;
      sources.push("CoinGecko Demo API /coins/{id} (Solana mint address)");
    } else {
      notes.push(`CoinGecko /coins/{id} failed: ${det.error}. Mint address may be unavailable.`);
    }
  }

  // --- Step 2: market data ---
  if (coinId) {
    await sleep(GAP_MS);
    const m = await getMarkets(coinId);
    if (m.ok) {
      market = m;
      if (!token.decimals) token = { ...token, name: m.name, symbol: m.symbol };
      sources.push("CoinGecko Demo API /coins/markets");
    } else {
      marketError = m.error;
      notes.push(`CoinGecko /coins/markets failed: ${m.error}. Falling back to GeckoTerminal price if available.`);
    }
  }
  if (!gt && mint) {
    await sleep(GAP_MS);
    const g = await getGtToken(mint);
    if (g.ok) {
      gt = g;
      if (token.symbol === "?" || !token.name) token = { name: g.name, symbol: g.symbol, decimals: g.decimals };
      else token = { ...token, decimals: g.decimals ?? token.decimals };
      sources.push("GeckoTerminal /networks/solana/tokens/{address}");
    } else {
      notes.push(`GeckoTerminal token lookup failed: ${g.error}.`);
    }
  }
  if (!market && gt) {
    // Fallback market numbers from GeckoTerminal (price/FDV/vol, no 24h change).
    market = null; // buildMemo handles the gt fallback branch
  }

  // --- Step 3: pools ---
  let pools = null;
  let poolsError = null;
  if (mint) {
    await sleep(GAP_MS);
    const p = await getGtPools(mint);
    if (p.ok) {
      pools = p.pools;
      sources.push("GeckoTerminal /networks/solana/tokens/{address}/pools");
    } else {
      poolsError = p.error;
      notes.push(`GeckoTerminal pools failed: ${p.error}.`);
    }
  }

  // --- Step 4: recent trades on the top pool ---
  let trades = null;
  if (pools && pools.length > 0 && pools[0].address) {
    await sleep(GAP_MS);
    trades = await getGtTrades(pools[0].address);
    if (trades.ok) sources.push("GeckoTerminal /networks/solana/pools/{pool}/trades");
    else notes.push(`GeckoTerminal trades failed: ${trades.error}.`);
  }

  // --- Step 5: on-chain security (mint / freeze authority) ---
  let security = null;
  if (mint) {
    const rpc = await rpcGetAccountInfo(mint);
    if (rpc.ok) {
      const parsed = parseSplMint(rpc.raw);
      if (parsed) {
        security = { ok: true, parsed, endpoint: rpc.endpoint };
        sources.push(`Solana RPC getAccountInfo on the mint (${rpc.endpoint})`);
      } else {
        security = { ok: false, error: "mint account data is not a valid SPL Mint (too short)" };
        notes.push(`Solana RPC returned ${rpc.raw.length} bytes for the mint — not a valid SPL Mint account.`);
      }
    } else {
      security = { ok: false, error: rpc.error };
      notes.push(`Solana RPC getAccountInfo failed: ${rpc.error}.`);
    }
  }

  // --- Step 6: Pro data (only with a key) ---
  let holders = null;
  let insight = null;
  if (key && mint) {
    await sleep(GAP_MS);
    holders = await getProTopHolders(key, mint);
    if (holders.ok) sources.push("CoinGecko Pro API /onchain/networks/solana/tokens/{address}/top_holders");
    else notes.push(`CoinGecko Pro top_holders failed (${holders.error}); holder concentration skipped.`);
    await sleep(GAP_MS);
    const ins = await getInsights(key);
    if (ins.ok && ins.items.length > 0) {
      insight = ins.items[0];
      sources.push("CoinGecko Pro API /insights (Coin Insights)");
    }
  }

  // --- Assemble ---
  const supply = gt?.normalizedTotalSupply != null
    ? `${(gt.normalizedTotalSupply).toLocaleString("en-US", { maximumFractionDigits: 0 })} ${token.symbol}`
    : null;
  const d = {
    token, mint, homepage, identitySource, market, marketError, gt,
    pools, poolsError, trades, security, holders, insight,
    supply, mode, generatedAt: now.toISOString(), notes, sources,
  };
  const verdict = buildVerdict(d);
  const memo = buildMemo(d, verdict);

  if (json) {
    console.log(JSON.stringify({
      token: d.token, mint, verdict: verdict.level, reasons: verdict.reasons,
      market: d.market ? { price: d.market.price, change24h: d.market.change24h, mcap: d.market.mcap, vol24h: d.market.vol24h } : null,
      pools: (d.pools || []).slice(0, 3),
      trades, security: d.security, holders: d.holders,
    }, null, 2));
  } else {
    console.log(memo);
  }

  const outPath = outFile || `memo-${token.symbol}-${date}.md`;
  writeFileSync(outPath, memo + "\n", "utf8");
  console.log(`\nWrote ${outPath}`);

  const fatal = !market && !gt && (!pools || pools.length === 0) && !security?.ok;
  if (fatal) {
    console.error("ERROR: all data endpoints failed — memo has no live numbers.");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("ERROR:", e);
  process.exit(1);
});
