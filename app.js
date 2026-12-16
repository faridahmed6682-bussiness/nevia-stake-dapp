"use strict";
const C = window.NEVIA_CONFIG || {};
const $ = (id) => document.getElementById(id);
let account = null;
let busy = false;          // in-flight transaction guard (no double-submit)
let onChainApr = null;     // read from contract when deployed
let lastEarned = 0n, lastReserve = 0n;

function status(msg) { $("status").textContent = msg; }
function short(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : "Not connected"; }
function errMsg(e) {
  if (e && e.code === 4001) return "Wallet-এ cancel করা হয়েছে";
  return (e && e.message) || "অজানা error — আবার চেষ্টা করো";
}
function sameChain(chain) {
  return typeof chain === "string" && chain.toLowerCase() === String(C.chainId).toLowerCase();
}

// Minimal ABI encoding helpers (no external library, works in Trust Wallet browser)
function pad32(hex) { return hex.replace(/^0x/, "").padStart(64, "0"); }
function encodeUint(n) {
  const v = BigInt(n);
  if (v < 0n || v >= 2n ** 256n) throw new Error("Amount অনেক বড়");
  return pad32(v.toString(16));
}
function encodeAddr(a) { return pad32(a.toLowerCase()); }
function toWei(amountStr) {
  const s = String(amountStr).trim();
  if (!/^\d+(\.\d{1,18})?$/.test(s) || parseFloat(s) <= 0) throw new Error("সঠিক amount দাও");
  const [w, f = ""] = s.split(".");
  const v = BigInt(w) * 10n ** 18n + BigInt((f + "0".repeat(18)).slice(0, 18) || "0");
  if (v >= 2n ** 256n) throw new Error("Amount অনেক বড়");
  return v;
}
function fromWei(v) {
  const n = BigInt(v);
  const w = n / 10n ** 18n;
  const f = (n % 10n ** 18n).toString().padStart(18, "0").slice(0, 6).replace(/0+$/, "");
  return f ? `${w}.${f}` : `${w}`;
}
// Function selectors (keccak first 4 bytes) — verified against solc
// methodIdentifiers by tests/run-tests.js on every CI run.
const SEL = {
  claim: "0x4e71d92d",            // claim()
  balanceOf: "0x70a08231",        // balanceOf(address)
  allowance: "0xdd62ed3e",        // allowance(address,address)
  approve: "0x095ea7b3",          // approve(address,uint256)
  nextClaimAt: "0x11a163e9",      // nextClaimAt(address)
  stake: "0xa694fc3a",            // stake(uint256)
  unstake: "0x2e17de78",          // unstake(uint256)
  claimReward: "0xb88a802f",      // claimReward()
  staked: "0x98807d84",           // staked(address)
  earned: "0x008cc262",           // earned(address)
  totalStaked: "0x817b1cd2",      // totalStaked()
  rewardReserve: "0xcab64bcd",    // rewardReserve()
  aprPercent: "0x57a0a140",       // aprPercent()
  paused: "0x5c975abb"            // paused()
};

async function rpc(method, params) {
  if (!window.ethereum) throw new Error("Wallet পাওয়া যায়নি — Trust Wallet / MetaMask browser-এ খোলো");
  return window.ethereum.request({ method, params });
}
async function call(to, data) {
  const r = await rpc("eth_call", [{ to, data }, "latest"]);
  if (!r || r === "0x") throw new Error("Contract থেকে উত্তর নেই — network/address ঠিক আছে কিনা দেখো");
  return r;
}
function setBusy(v) {
  busy = v;
  document.querySelectorAll("button[data-tx]").forEach((b) => { b.disabled = v; });
}
async function send(to, data) {
  if (busy) throw new Error("একটা transaction চলছে — শেষ হওয়া পর্যন্ত অপেক্ষা করো");
  if (!account) throw new Error("আগে wallet connect করো");
  const chain = await rpc("eth_chainId", []);
  if (!sameChain(chain)) throw new Error("আগে BSC Testnet-এ switch করো — mainnet-এ পাঠানো হবে না");
  setBusy(true);
  try {
    const hash = await rpc("eth_sendTransaction", [{ from: account, to, data }]);
    const link = $("txLink");
    link.href = C.explorer + "/tx/" + hash;
    link.textContent = "Explorer-এ transaction দেখো ↗";
    link.hidden = false;
    status("Transaction পাঠানো হয়েছে, confirm হচ্ছে… " + hash.slice(0, 14) + "…");
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const rc = await rpc("eth_getTransactionReceipt", [hash]).catch(() => null);
      if (rc) {
        status(rc.status === "0x1" ? "সফল ✓" : "Transaction fail হয়েছে (revert) — balance/allowance দেখে আবার চেষ্টা করো");
        await refresh();
        return hash;
      }
    }
    status("Confirm হতে দেরি হচ্ছে — explorer link-এ দেখো");
    return hash;
  } finally { setBusy(false); }
}
function deployed() {
  const ok = (x) => /^0x[0-9a-fA-F]{40}$/.test(x || "") && !/^0x0{40}$/i.test(x);
  return ok(C.tokenAddress) && ok(C.stakeAddress) &&
    C.tokenAddress.toLowerCase() !== C.stakeAddress.toLowerCase();
}

async function refresh() {
  $("contractAddr").textContent = C.stakeAddress || "not deployed yet";
  if (!account) return;
  $("addr").textContent = short(account);
  let chain;
  try { chain = await rpc("eth_chainId", []); } catch (e) { status(errMsg(e)); return; }
  const rightNet = sameChain(chain);
  $("net").textContent = rightNet ? C.chainName : "Wrong network — BSC Testnet-এ switch করো";
  if (!deployed()) {
    for (const id of ["bal", "stakedBal", "earnedBal", "claimableBal", "reserveBal", "totalBal"]) $(id).textContent = "demo mode";
    return;
  }
  if (!rightNet) {
    for (const id of ["bal", "stakedBal", "earnedBal", "claimableBal", "reserveBal", "totalBal"]) $(id).textContent = "—";
    return;
  }
  try {
    const [bal, st, er, tot, res, apr, paused, nextClaim] = await Promise.all([
      call(C.tokenAddress, SEL.balanceOf + encodeAddr(account)),
      call(C.stakeAddress, SEL.staked + encodeAddr(account)),
      call(C.stakeAddress, SEL.earned + encodeAddr(account)),
      call(C.stakeAddress, SEL.totalStaked),
      call(C.stakeAddress, SEL.rewardReserve),
      call(C.stakeAddress, SEL.aprPercent),
      call(C.stakeAddress, SEL.paused),
      call(C.tokenAddress, SEL.nextClaimAt + encodeAddr(account))
    ]);
    lastEarned = BigInt(er); lastReserve = BigInt(res);
    onChainApr = Number(BigInt(apr));
    $("bal").textContent = fromWei(bal) + " NVTT";
    $("stakedBal").textContent = fromWei(st) + " NVTT";
    $("earnedBal").textContent = fromWei(er) + " NVTT";
    $("claimableBal").textContent = fromWei(lastEarned < lastReserve ? lastEarned : lastReserve) + " NVTT";
    $("reserveBal").textContent = fromWei(res) + " NVTT";
    $("totalBal").textContent = fromWei(tot) + " NVTT";
    $("aprLabel").textContent = "APR " + onChainApr + "% (test token)";
    const next = Number(BigInt(nextClaim));
    $("claimNote").textContent = next > Date.now() / 1000
      ? "পরের free claim: " + new Date(next * 1000).toLocaleString()
      : "Free claim এখন available";
    if (BigInt(paused) === 1n) status("Contract paused আছে — stake/reward বন্ধ, unstake চালু আছে");
    calc();
  } catch (e) { status("Balance পড়া যায়নি: " + errMsg(e)); }
}

async function connect() {
  try {
    const accounts = await rpc("eth_requestAccounts", []);
    account = accounts[0] || null;
    status(account ? "Connected: " + short(account) : "কোনো account পাওয়া যায়নি");
    await refresh();
  } catch (e) { status(errMsg(e)); }
}

async function switchNet() {
  try {
    await rpc("wallet_switchEthereumChain", [{ chainId: C.chainId }]);
  } catch (e) {
    if (e && e.code === 4902) {
      try {
        await rpc("wallet_addEthereumChain", [{
          chainId: C.chainId, chainName: C.chainName,
          rpcUrls: [C.rpcUrl], blockExplorerUrls: [C.explorer],
          nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }
        }]);
      } catch (e2) { status(errMsg(e2)); return; }
    } else { status(errMsg(e)); return; }
  }
  await refresh();
}

function demoGuard(action) {
  if (deployed()) return false;
  status(action + ": contract এখনো testnet-এ deploy হয়নি — demo mode। Deploy করে config.js-এ address বসালেই live হবে।");
  return true;
}

function calc() {
  const amt = parseFloat($("calcAmt").value);
  const days = parseFloat($("calcDays").value);
  const apr = onChainApr !== null ? onChainApr : (C.demoAprPercent || 0);
  if (!Number.isFinite(amt) || !Number.isFinite(days) || amt < 0 || days < 0) {
    $("calcOut").textContent = "—"; return;
  }
  $("calcOut").textContent = (amt * (apr / 100) * (days / 365)).toFixed(4) + " NVTT (test)";
}

async function allowanceOf() {
  const r = await call(C.tokenAddress, SEL.allowance + encodeAddr(account) + encodeAddr(C.stakeAddress));
  return BigInt(r);
}

$("connectBtn").addEventListener("click", connect);
$("switchBtn").addEventListener("click", switchNet);
$("refreshBtn").addEventListener("click", refresh);
$("claimBtn").addEventListener("click", async () => {
  if (demoGuard("Claim")) return;
  try { await send(C.tokenAddress, SEL.claim); } catch (e) { status(errMsg(e)); }
});
$("approveBtn").addEventListener("click", async () => {
  if (demoGuard("Approve")) return;
  try { await send(C.tokenAddress, SEL.approve + encodeAddr(C.stakeAddress) + encodeUint(toWei($("stakeAmt").value))); }
  catch (e) { status(errMsg(e)); }
});
$("stakeBtn").addEventListener("click", async () => {
  if (demoGuard("Stake")) return;
  try {
    const amount = toWei($("stakeAmt").value);
    if (!account) throw new Error("আগে wallet connect করো");
    const allowed = await allowanceOf();
    if (allowed < amount) throw new Error("আগে একই amount Approve করো, তারপর Stake");
    await send(C.stakeAddress, SEL.stake + encodeUint(amount));
  } catch (e) { status(errMsg(e)); }
});
$("unstakeBtn").addEventListener("click", async () => {
  if (demoGuard("Unstake")) return;
  try { await send(C.stakeAddress, SEL.unstake + encodeUint(toWei($("unstakeAmt").value))); }
  catch (e) { status(errMsg(e)); }
});
$("rewardBtn").addEventListener("click", async () => {
  if (demoGuard("Claim reward")) return;
  try { await send(C.stakeAddress, SEL.claimReward); } catch (e) { status(errMsg(e)); }
});
$("calcAmt").addEventListener("input", calc);
$("calcDays").addEventListener("input", calc);

let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; $("installBtn").hidden = false; });
$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null; $("installBtn").hidden = true;
});

if (window.ethereum && window.ethereum.on) {
  window.ethereum.on("accountsChanged", (a) => {
    account = a[0] || null;
    if (!account) for (const id of ["addr", "bal", "stakedBal", "earnedBal", "claimableBal", "reserveBal", "totalBal"]) $(id).textContent = "—";
    refresh();
  });
  window.ethereum.on("chainChanged", refresh);
  // Silent reconnect if wallet already authorized this site.
  rpc("eth_accounts", []).then((a) => { if (a && a[0]) { account = a[0]; refresh(); } }).catch(() => {});
}
if (deployed()) $("demoBanner").hidden = true;
calc(); refresh();
setInterval(() => { if (account && deployed() && !busy) refresh(); }, 30000);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
