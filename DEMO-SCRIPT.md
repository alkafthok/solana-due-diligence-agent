# Demo script — Solana Due-Diligence Agent (≤ 3 minutes)

Record a terminal screen capture. No face cam needed. Total target: ~2:30.

## Shots

### 1. Intro (0:00–0:20)
Show the repo page (https://github.com/alkafthok/solana-due-diligence-agent)
or the README.
Say: "Solana Due-Diligence Agent — give it a token ticker or mint address and
it does due diligence on its own: identity, market, pools, trades, mint and
freeze authority — then a plain SAFE, CAUTION or RISKY verdict. Long Tail
hackathon, AI Agents track. No key needed, and it never trades."

### 2. Live run — BONK (0:20–1:00)
In a terminal, in the repo folder, run:

```bash
node dd.mjs BONK
```

Show the memo printing live. Point at: the SAFE verdict, mint + freeze
REVOKED, top pool liquidity, balanced trades.
Say: "Every number here is live — fetched seconds ago from CoinGecko,
GeckoTerminal and Solana RPC. Each reason cites its source."

### 3. Live run — USDC (1:00–1:30)
Run:

```bash
node dd.mjs USDC
```

Show the RISKY verdict: mint and freeze authorities still SET.
Say: "Same agent, different answer. USDC is a centralized stablecoin, so the
issuer really can mint and freeze — the agent says so plainly instead of
pretending every token is safe."

### 4. The memo file (1:30–2:00)
Open the file it just wrote, `memo-BONK-2026-12-12.md` (or
`sample-memo-BONK.md`). Scroll through: verdict reasons, identity, market,
pools table, security, sources.
Say: "Same memo as a file — tables, sources, and an honest note whenever an
endpoint fails."

### 5. Keyless + optional key (2:00–2:20)
Show `.env.example`. Say: "It works fully without a key. With a CoinGecko
Analyst key it also pulls Pro top holders and Coin Insights, and falls back
to keyless if any of them fail. The key never ships in the repo."

### 6. Close (2:20–2:30)
Show the verdict line once more. Say: "Solana Due-Diligence Agent — research
only, never trades. Data: CoinGecko API."

## Checklist before recording
- [ ] Terminal font large enough to read on video
- [ ] Run `node dd.mjs BONK` once before recording so the endpoints are warm
- [ ] Keep the recording under 3:00
