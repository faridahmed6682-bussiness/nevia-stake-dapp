"use strict";
const C = window.NEVIA_CONFIG || {};
const $ = (id) => document.getElementById(id);
let account = null;

function status(msg) { $("status").textContent = msg; }
function short(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : "Not connected"; }

// Minimal ABI encoding helpers (no external library, works in Trust Wallet browser)
function pad32(hex) { return hex.replace(/^0x/, "").padStart(64, "0"); }
function encodeUint(n) { return pad32(BigInt(n).toString(16)); }
function encodeAddr(a) { return pad32(a.toLowerCase()); }
function toWei(amountStr) {
  const s = String(amountStr).trim();
  if (!/^\d+(\.\d{1,18})?$/.test(s) || parseFloat(s) <= 0) throw new Error("সঠিক amount দাও");
  const [w, f = ""] = s.split(".");
  return BigInt(w) * 10n ** 18n + BigInt((f + "0".repeat(18)).slice(0, 18) || "0");
}
function fromWei(v) {
  const n = BigInt(v);
  const w = n / 10n ** 18n;
  const f = (n % 10n ** 18n).toString().padStart(18, "0").slice(0, 4).replace(/0+$/, "");
  return f ? `${w}.${f}` : `${w}`;
}
// Function selectors (keccak first 4 bytes) for the demo contract
const SEL = {
  claim: "0x4e71d92d",            // claim()
  balanceOf: "0x70a08231",        // balanceOf(address)
  approve: "0x095ea7b3",          // approve(address,uint256)
  stake: "0xa694fc3a",            // stake(uint256)
  unstake: "0x2e17de78",          // unstake(uint256)
  claimReward: "0xb88a802f",      // claimReward()
  staked: "0x98807d84",           // staked(address)
  earned: "0x008cc262"            // earned(address)
};

async function rpc(method, params) {
  if (!window.ethereum) throw new Error("Wallet পাওয়া যায়নি — Trust Wallet / MetaMask browser-এ খোলো");
  return window.ethereum.request({ method, params });
}
async function call(to, data) {
  return rpc("eth_call", [{ to, data }, "latest"]);
}
async function send(to, data) {
  if (!account) throw new Error("আগে wallet connect করো");
  const chain = await rpc("eth_chainId", []);
  if (chain !== C.chainId) throw new Error("আগে BSC Testnet-এ switch করো — mainnet-এ পাঠানো হবে না");
  const hash = await rpc("eth_sendTransaction", [{ from: account, to, data, chainId: C.chainId }]);
  status("Transaction পাঠানো হয়েছে, confirm হচ্ছে… " + hash.slice(0, 14) + "…");
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const rc = await rpc("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (rc) {
      status(rc.status === "0x1" ? "সফল ✓ " + C.explorer + "/tx/" + hash : "Transaction fail হয়েছে (revert) — আবার চেষ্টা করো");
      await refresh();
      return hash;
    }
  }
  status("Confirm হতে দেরি হচ্ছে — explorer-এ দেখো: " + C.explorer + "/tx/" + hash);
  return hash;
}
function deployed() { const ok = (x) => /^0x[0-9a-fA-F]{40}$/.test(x || ""); return ok(C.tokenAddress) && ok(C.stakeAddress); }

async function refresh() {
  $("contractAddr").textContent = C.stakeAddress || "not deployed yet";
  if (!account) return;
  $("addr").textContent = short(account);
  const chain = await rpc("eth_chainId", []);
  $("net").textContent = chain === C.chainId ? C.chainName : "Wrong network (" + chain + ")";
  if (!deployed()) {
    $("bal").textContent = "demo mode";
    $("stakedBal").textContent = "demo mode";
    $("earnedBal").textContent = "demo mode";
    return;
  }
  try {
    const bal = await call(C.tokenAddress, SEL.balanceOf + encodeAddr(account));
    const st = await call(C.stakeAddress, SEL.staked + encodeAddr(account));
    const er = await call(C.stakeAddress, SEL.earned + encodeAddr(account));
    $("bal").textContent = fromWei(bal) + " NVTT";
    $("stakedBal").textContent = fromWei(st) + " NVTT";
    $("earnedBal").textContent = fromWei(er) + " NVTT";
  } catch (e) { status("Balance পড়া যায়নি: " + e.message); }
}

async function connect() {
  try {
    const accounts = await rpc("eth_requestAccounts", []);
    account = accounts[0];
    status("Connected: " + short(account));
    await refresh();
  } catch (e) { status(e.message); }
}

async function switchNet() {
  try {
    await rpc("wallet_switchEthereumChain", [{ chainId: C.chainId }]);
  } catch (e) {
    if (e.code === 4902) {
      await rpc("wallet_addEthereumChain", [{
        chainId: C.chainId, chainName: C.chainName,
        rpcUrls: [C.rpcUrl], blockExplorerUrls: [C.explorer],
        nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }
      }]);
    } else { status(e.message); return; }
  }
  await refresh();
}

function demoGuard(action) {
  if (deployed()) return false;
  status(action + ": contract এখনো testnet-এ deploy হয়নি — demo mode। Deploy করে config.js-এ address বসালেই live হবে।");
  return true;
}

function calc() {
  const amt = Math.max(0, parseFloat($("calcAmt").value) || 0);
  const days = Math.max(0, parseFloat($("calcDays").value) || 0);
  const reward = amt * (C.demoAprPercent / 100) * (days / 365);
  $("calcOut").textContent = reward.toFixed(4) + " NVTT (test)";
}

$("connectBtn").addEventListener("click", connect);
$("switchBtn").addEventListener("click", switchNet);
document.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { b.disabled = true; setTimeout(() => { b.disabled = false; }, 3000); }));
$("claimBtn").addEventListener("click", async () => {
  if (demoGuard("Claim")) return;
  try { await send(C.tokenAddress, SEL.claim); setTimeout(refresh, 4000); }
  catch (e) { status(e.message); }
});
$("approveBtn").addEventListener("click", async () => {
  if (demoGuard("Approve")) return;
  try { await send(C.tokenAddress, SEL.approve + encodeAddr(C.stakeAddress) + encodeUint(toWei($("stakeAmt").value))); }
  catch (e) { status(e.message); }
});
$("stakeBtn").addEventListener("click", async () => {
  if (demoGuard("Stake")) return;
  try { await send(C.stakeAddress, SEL.stake + encodeUint(toWei($("stakeAmt").value))); setTimeout(refresh, 4000); }
  catch (e) { status(e.message); }
});
$("unstakeBtn").addEventListener("click", async () => {
  if (demoGuard("Unstake")) return;
  try { await send(C.stakeAddress, SEL.unstake + encodeUint(toWei($("unstakeAmt").value))); setTimeout(refresh, 4000); }
  catch (e) { status(e.message); }
});
$("rewardBtn").addEventListener("click", async () => {
  if (demoGuard("Claim reward")) return;
  try { await send(C.stakeAddress, SEL.claimReward); setTimeout(refresh, 4000); }
  catch (e) { status(e.message); }
});
$("calcAmt").addEventListener("input", calc);
$("calcDays").addEventListener("input", calc);
if (window.ethereum && window.ethereum.on) {
  window.ethereum.on("accountsChanged", (a) => { account = a[0] || null; if (!account) { $("addr").textContent = "Not connected"; $("bal").textContent = "—"; $("stakedBal").textContent = "—"; $("earnedBal").textContent = "—"; } refresh(); });
  window.ethereum.on("chainChanged", refresh);
}
if (deployed()) $("demoBanner").hidden = true;
calc(); refresh();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
