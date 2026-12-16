# Nevia Stake — Free Testnet Staking dApp

Educational staking demo on **BSC Testnet (chain 97)**. Free test tokens
only — no real money, no deposit, no guaranteed income. Never enter a
seed phrase anywhere; this dApp never asks for one.

## What it does
- Connect Trust Wallet / MetaMask (`window.ethereum`, no library, no CDN)
- Switch/add BSC Testnet (chain 97) in one tap; sends are chain-guarded
  (mainnet transactions are blocked in the UI)
- Claim 100 free NVTT test tokens daily (faucet in contract)
- Approve (exact amount) → Stake → demo APR in test tokens → Unstake /
  Claim reward (partial claim if the reward reserve is short)
- Live wallet panel: balance, staked, earned, claimable now, reward
  reserve, total staked, on-chain APR, next free-claim time
- Reward calculator + installable PWA, CSP + security headers on Render

## Contract safety (testnet scope)
- Principal protection: rewards are paid only from the reserve above
  `totalStaked`; principal can never fund another user's reward.
- `unstake` is never paused; owner `setPaused(true)` blocks only new
  stakes and reward claims (incident switch).
- Reentrancy guard on stake/unstake/claimReward/fundReserve, APR bounded
  1-100 at construction, immutable token + APR, checked arithmetic.
- Faucet is Sybil-farmable by design (test tokens are worthless) — the
  reward model is a demo, not an economy. **Never deploy to mainnet.**

## Tests / CI
    npm install   # pinned devDeps: solc 0.8.28, ethers 6.17.0, ganache 7.9.2
    npm test      # compile + selector check vs app.js + EVM behavior + UI checks
GitHub Actions runs the same suite on every push; on failure the job
summary lists the exact `FAIL` lines.

## Production deploy runbook (testnet, free)
1. Wallet-এ **BSC Testnet (chain 97)** select আছে কিনা নিশ্চিত করো —
   mainnet থাকলে real BNB gas যাবে। Free test BNB:
   https://www.bnbchain.org/en/testnet-faucet
2. https://remix.ethereum.org — paste `contracts/NeviaStake.sol`,
   compiler **0.8.28**, optimizer **enabled, 200 runs** (matches CI).
3. Deploy & Run → Injected Provider → আবার chain 97 verify করে deploy
   `NeviaTestToken`, তারপর `NeviaStake` with `(tokenAddress, 20)`.
4. BscScan Testnet-এ দুই contract verify করো (same compiler/optimizer).
5. Reward reserve fund করো: কয়েকদিন `claim()` করে token নিয়ে staking
   contract-এ `approve` + `fundReserve(amount)` — অথবা সরাসরি transfer।
   Reserve লক্ষ্য: expected reward liability-র অন্তত সমান; UI-তে reserve
   আর claimable সবসময় দেখা যায়, কম হলে partial claim হয়।
6. দুই address checksum মিলিয়ে `config.js`-এ বসাও, `npm test`, push।
   Address খালি থাকলে site সৎভাবে demo mode দেখায়।
7. Smoke test (Trust Wallet + MetaMask, BSC Testnet): connect → switch →
   claim → approve → stake → earned বাড়ছে কিনা → claim reward →
   unstake। Explorer link প্রতিটা transaction-এ আসে কিনা দেখো।

## Site deploy
Render Static Site, publish path `.` (see `render.yaml` — includes CSP,
`frame-ancestors 'none'`, nosniff, no-referrer, no-cache for
config/app/sw), or any static host with the same headers.

## Trust Wallet listing
See `TRUST_LISTING.md`. Listing request is free; approval is not
guaranteed, and a testnet-only demo may be declined — mainnet launch
with real utility/audit is normally expected for dApp listing. Until
then the dApp opens by URL inside the Trust Wallet browser.
