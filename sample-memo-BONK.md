# Due-Diligence Memo — BONK (Bonk)

**Verdict: 🟢 SAFE**

Generated 2026-12-12T08:31:30.434Z (UTC) by [solana-due-diligence-agent](https://github.com/alkafthok/solana-due-diligence-agent). Mode: keyless.
Research only — this agent never trades, signs, or moves funds. Not financial advice.

## Verdict — why

- Mint authority REVOKED — no new supply can be minted (Source: Solana RPC getAccountInfo on the mint).
- Freeze authority REVOKED — balances cannot be frozen by the issuer (Source: Solana RPC getAccountInfo on the mint).
- Top pool liquidity is $191.6k on Bonk / USDC — deep enough to trade (Source: GeckoTerminal).
- Recent trades are balanced: 55% sells across the last 300 trades in the top pool (Source: GeckoTerminal trades).

## Token identity

- Name: **Bonk** (BONK)
- Mint address: `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263`
- Decimals: 5
- Total supply: 87,994,253,719,641 BONK
- Homepage: https://www.bonkcoin.com/
- Source: CoinGecko /search

## Market — price, market cap, volume

- Price: **$0.0000019** (+3.8% 24h)
- Market cap: **$167.9M** (rank #157)
- 24h volume: **$13.0M**
- Source: CoinGecko /coins/markets

## Top pools — liquidity and age

| Pool | DEX | Liquidity | 24h volume | 24h change | Age |
| --- | --- | --- | --- | --- | --- |
| Bonk / USDC | meteora | $191.6k | $86.0k | +3.3% | 225.3d old |
| Bonk / SOL | orca | $183.0k | $96.1k | +4.1% | 225.4d old |
| Bonk / SOL | orca | $78.9k | $334 | +4.2% | 1255.7d old |

Source: GeckoTerminal /networks/solana/tokens/{address}/pools

## Recent trades — sell pressure

- Top pool (Bonk / USDC): **135 buys / 165 sells** across the last 300 trades — **55% sells**.
- Source: GeckoTerminal /networks/solana/pools/{pool}/trades

## Security — mint and freeze authority

- Mint authority: **REVOKED ✅**
- Freeze authority: **REVOKED ✅**
- Source: Solana RPC getAccountInfo on the mint (via https://api.mainnet-beta.solana.com)

## Holder concentration

- Holder data unavailable keyless — top holders need the CoinGecko Analyst key (Pro top_holders). The verdict above does not use holder concentration.

## Sources

- CoinGecko Demo API /search
- CoinGecko Demo API /coins/{id} (Solana mint address)
- CoinGecko Demo API /coins/markets
- GeckoTerminal /networks/solana/tokens/{address}
- GeckoTerminal /networks/solana/tokens/{address}/pools
- GeckoTerminal /networks/solana/pools/{pool}/trades
- Solana RPC getAccountInfo on the mint (https://api.mainnet-beta.solana.com)

Data: CoinGecko API. Solana onchain data via GeckoTerminal and public Solana RPC.
This memo is research, not financial advice. The agent never trades, signs, or moves funds.
