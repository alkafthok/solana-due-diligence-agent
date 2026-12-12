# Due-Diligence Memo — USDC (USDC)

**Verdict: 🔴 RISKY**

Generated 2026-12-12T08:32:36.539Z (UTC) by [solana-due-diligence-agent](https://github.com/alkafthok/solana-due-diligence-agent). Mode: keyless.
Research only — this agent never trades, signs, or moves funds. Not financial advice.

## Verdict — why

- RISKY — mint authority is still SET: the issuer can mint new supply at will (Source: Solana RPC getAccountInfo on the mint).
- CAUTION — freeze authority is still SET: the issuer can freeze holder balances (Source: Solana RPC getAccountInfo on the mint).
- Top pool liquidity is $5.9B on MONERO / USDC — deep enough to trade (Source: GeckoTerminal).
- Recent trades are balanced: 51% sells across the last 88 trades in the top pool (Source: GeckoTerminal trades).

## Token identity

- Name: **USDC** (USDC)
- Mint address: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`
- Decimals: 6
- Total supply: 8,497,717,649 USDC
- Homepage: https://www.circle.com/en/usdc
- Source: CoinGecko /search

## Market — price, market cap, volume

- Price: **$0.9999** (+0.0% 24h)
- Market cap: **$69.7B** (rank #4)
- 24h volume: **$10.3B**
- Source: CoinGecko /coins/markets

## Top pools — liquidity and age

| Pool | DEX | Liquidity | 24h volume | 24h change | Age |
| --- | --- | --- | --- | --- | --- |
| MONERO / USDC | raydium-clmm | $5.9B | $364.5k | +0.0% | 7.1d old |
| TAO / USDC | raydium-clmm | $5.0B | $100.5k | -0.6% | 176.9d old |
| QNT / USDC | raydium-clmm | $4.3B | $126.5k | -0.7% | 37.0d old |

Source: GeckoTerminal /networks/solana/tokens/{address}/pools

## Recent trades — sell pressure

- Top pool (MONERO / USDC): **43 buys / 45 sells** across the last 88 trades — **51% sells**.
- Source: GeckoTerminal /networks/solana/pools/{pool}/trades

## Security — mint and freeze authority

- Mint authority: **SET ⚠️**
- Freeze authority: **SET ⚠️**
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
