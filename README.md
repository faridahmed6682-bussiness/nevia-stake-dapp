# Nevia Stake — Free Testnet Staking dApp

Educational staking demo on **BSC Testnet**. Free test tokens only —
no real money, no deposit, no guaranteed income. Never enter a seed
phrase anywhere; this dApp never asks for one.

## What it does
- Connect Trust Wallet / MetaMask (`window.ethereum`, no library)
- Switch/add BSC Testnet (chain 97) in one tap
- Claim 100 free NVTT test tokens daily (faucet in contract)
- Approve → Stake → earn demo 20% APR in test tokens → Unstake / Claim reward
- Reward calculator + PWA install

## Free deploy (contract)
1. Open https://remix.ethereum.org — paste `contracts/NeviaStake.sol`, compile 0.8.20+.
2. Trust Wallet/MetaMask-এ BSC Testnet select করো, free test BNB নাও:
   https://www.bnbchain.org/en/testnet-faucet
3. Remix → Deploy & Run → Injected Provider → deploy `NeviaTestToken`.
4. Deploy `NeviaStake` with (tokenAddress, 20).
5. Reward reserve: নিজে কয়েকদিন `claim()` করে token staking contract-এ transfer করো
   (reserve না থাকলে reward claim revert করবে — user-এর staked token সুরক্ষিত থাকে)।
6. দুই address `config.js`-এ বসাও, push করো — site live mode-এ যাবে।
   Address খালি থাকলে site demo mode দেখায়।

## Free deploy (site)
Render Static Site, publish path `.` (see `render.yaml`), or any static host.

## Trust Wallet listing
See `TRUST_LISTING.md`. Listing request is free; approval is not
guaranteed, and a testnet-only demo may be declined — mainnet launch
with real utility/audit is normally expected for dApp listing.

## Safety
- Testnet only. Do not deploy this demo contract to mainnet with real funds.
- Reward rate is a demo number in worthless test tokens.
