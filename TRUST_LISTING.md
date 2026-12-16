# Trust Wallet listing — ready pack (submit at the end)

## Honest status
- Application form request: **free**, curated review, approval not guaranteed.
- Logo PR route (`trustwallet/assets`): **500 TWT or 2.5 BNB per PR,
  non-refundable** — do NOT pay this for a testnet demo.
- Testnet-only dApp approval chance: near zero. Listing makes sense
  after mainnet launch + real users. Until then, users open the dApp
  by URL inside Trust Wallet browser — that works without listing.

## Submit route (free form)
Form traced from Trust Wallet listing guide (verify live before submit,
fetch returned 401 during research):
https://forms.gle/bdZPHseXypr72S8E7
Partnership contact: partnerships@trustwallet.com
Directory: https://dapps.trustwallet.com

## Listing copy (ready to paste)
- Name: Nevia Stake
- URL: <fill after Render deploy, e.g. https://nevia-stake-dapp.onrender.com>
- Category: DeFi / Staking (testnet education)
- Description: Free educational staking dApp on BSC Testnet. Claim free
  NVTT test tokens, stake them, and learn how staking rewards work —
  no real money, no deposit, no seed phrase ever requested.
- Telegram: <fill if created>

## Assets ready
- `icons/trust-256.png` — 256×256 PNG, <100 kB (rename to
  `<domain>.png`, e.g. `nevia-stake-dapp.onrender.com.png`, if ever
  doing the assets-repo PR after mainnet)
- Mobile-first responsive UI, EIP-1193 wallet connect (Trust Wallet
  in-app browser compatible), deep-link pattern:
  `https://link.trustwallet.com/open_url?coin_id=60&url=<site-url>`

## Checklist before submit
- [ ] Site live on public HTTPS URL
- [ ] Contract deployed on BSC Testnet, addresses in `config.js`
- [ ] Tested inside Trust Wallet Android browser (connect/claim/stake)
- [ ] Privacy page live (privacy.html included)
- [ ] Form URL re-verified from official Trust Wallet source
