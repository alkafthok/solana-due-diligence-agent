# Solana Due-Diligence Agent

> **Long Tail hackathon — AI Agents track** (CoinGecko × Superteam)

A tiny autonomous agent that does **token due diligence** on Solana. Give it a
ticker or a mint address and it gathers live data from several sources on its
own, then writes a structured due-diligence **memo** with a plain
**SAFE / CAUTION / RISKY** verdict and the concrete reasons behind it.

```bash
node dd.mjs BONK
node dd.mjs EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v   # USDC by mint address
node dd.mjs PENGU --out memo-pengu.md
```

Example verdicts from real live runs (12 Dec 2026, keyless mode):

| Token | Verdict | Why (one line) |
| --- | --- | --- |
| BONK | 🟢 SAFE | Mint + freeze revoked, $192k top-pool liquidity, balanced trades |
| USDC | 🔴 RISKY | Mint and freeze authorities still SET (by design — a centralized stablecoin) |
| PENGU | 🟡 CAUTION | Mint + freeze revoked, but 82% of the last 300 top-pool trades were sells |

Full sample memos: [`sample-memo-BONK.md`](sample-memo-BONK.md) and
[`sample-memo-USDC.md`](sample-memo-USDC.md).

## What the agent checks

1. **Token identity** — name, symbol, mint address, decimals, total supply,
   homepage (CoinGecko + GeckoTerminal).
2. **Market** — price, 24h change, market cap, 24h volume (CoinGecko).
3. **Top pools** — the 3 deepest pools with DEX, liquidity, 24h volume,
   24h change, pool age (GeckoTerminal).
4. **Recent trades** — buy/sell split of the last 300 trades in the top pool
   (GeckoTerminal).
5. **Security** — mint authority and freeze authority, set or revoked, read
   straight from the SPL Mint account via public Solana RPC.
6. **Holder concentration** — top-10 holder share (CoinGecko Pro, with a key;
   honestly reported as unavailable keyless).

Every number in the memo comes from a live API response and cites its source
inline. If an endpoint fails or data is unavailable, the memo says so instead
of inventing figures. The verdict rules are transparent and listed in the memo.

## Verdict rules

- **RISKY** if any: mint authority still set (can mint infinite supply) OR
  top-pool liquidity < $10k OR pool age < 24h with low liquidity.
- **CAUTION** if any: freeze authority still set OR top-10 holders > 50%
  (Pro data only) OR sells > 70% of recent trades OR 24h change < −20%.
- **SAFE** otherwise (mint + freeze revoked, deep liquid pools, balanced
  trades).

Computed verdicts are the agent's own, not CoinGecko's.

## Setup

Requirements: **Node.js 18+**. No build step, no `npm install`, no API key.

```bash
git clone https://github.com/alkafthok/solana-due-diligence-agent.git
cd solana-due-diligence-agent
node dd.mjs BONK
```

The memo prints to stdout and is written to `memo-<TICKER>-YYYY-MM-DD.md`.
Use `--out FILE` to choose the file, `--json` for machine-readable output,
`--help` for options.

### Optional: CoinGecko Analyst key

The agent works **fully without a key**. With a key it also pulls:

- Pro `top_holders` — top-10 holder concentration (feeds the verdict)
- Pro `/insights` — Coin Insights

and falls back to keyless on any failure. The key never ships in the repo.

```bash
cp .env.example .env   # then fill in COINGECKO_API_KEY locally
```

Get a free hackathon Analyst key:
https://tally.so/r/4arjxO (Long Tail builders)

## How CoinGecko API is used

- **Demo API (keyless):** `/search` resolves a ticker to a coin id;
  `/coins/markets` gives price, 24h change, market cap and 24h volume;
  `/coins/{id}` gives the Solana mint address and homepage.
- **GeckoTerminal (keyless, CoinGecko's onchain data brand):**
  `/networks/solana/tokens/{address}` for identity, price, FDV and supply;
  `/networks/solana/tokens/{address}/pools` for top pools;
  `/networks/solana/pools/{pool}/trades` for the recent buy/sell split.
- **Pro API (with `COINGECKO_API_KEY`):**
  `/onchain/networks/solana/tokens/{address}/top_holders` and `/insights`.

Data: CoinGecko API.

## How Solana is used

- The agent investigates **Solana tokens**: it resolves tickers to Solana mint
  addresses and reads live Solana onchain data (pools, trades, token accounts)
  via GeckoTerminal's Solana network endpoints.
- It reads the SPL Mint account directly from public Solana RPC
  (`getAccountInfo`) and parses mint/freeze authority — the core security
  signal of the memo.
- **Research only:** the agent never connects a wallet, never signs, and never
  moves funds. There is no trading, no swap, no transaction anywhere in the
  code.

## Screenshots

Real runs, 12 Dec 2026, keyless mode:

![BONK run — SAFE verdict](docs/shot-bonk.png)
![USDC run — RISKY verdict](docs/shot-usdc.png)
![PENGU run — CAUTION verdict](docs/shot-pengu.png)

## Notes

- Keyless Demo API ignores the `order` parameter on some endpoints; the agent
  sorts client-side where needed. One retry on HTTP 429 after a 30 s wait.
- GeckoTerminal returns up to 300 recent trades per page; the sell-pressure
  figure is computed from that page and the sample size is stated in the memo.
- A centralized stablecoin such as USDC will always read RISKY on the
  authority rules — that is the rules working as designed, not a bug: the
  issuer really can mint and freeze. The memo states the reason plainly.
- Not financial advice.

## License

MIT — see [LICENSE](LICENSE).
