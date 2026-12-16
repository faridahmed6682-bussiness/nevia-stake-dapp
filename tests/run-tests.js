"use strict";
/* Nevia Stake test suite: compile (pinned solc), selector check vs app.js,
   EVM behavior on local ganache, frontend static checks.
   Exit 1 with exact failing lines on any failure (CI summary shows them). */
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const ROOT = path.join(__dirname, "..");
let passed = 0, failed = 0;
function ok(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { passed++; console.log("PASS " + name); },
    (e) => { failed++; console.log("FAIL " + name + " :: " + (e && e.message)); });
}

async function main() {
  const solc = require("solc");
  const src = fs.readFileSync(path.join(ROOT, "contracts/NeviaStake.sol"), "utf8");
  const input = {
    language: "Solidity",
    sources: { "NeviaStake.sol": { content: src } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.methodIdentifiers", "evm.bytecode.object"] } }
    }
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (out.errors || []).filter((e) => e.severity === "error");
  await ok("contract compiles (solc " + solc.version() + ", optimizer 200)", () => {
    assert.strictEqual(errors.length, 0, errors.map((e) => e.formattedMessage).join("\n"));
    assert.ok(out.contracts["NeviaStake.sol"].NeviaStake.evm.bytecode.object.length > 100);
    assert.ok(out.contracts["NeviaStake.sol"].NeviaTestToken.evm.bytecode.object.length > 100);
  });
  const ids = Object.assign({},
    out.contracts["NeviaStake.sol"].NeviaTestToken.evm.methodIdentifiers,
    out.contracts["NeviaStake.sol"].NeviaStake.evm.methodIdentifiers);
  const appJs = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const selBlock = appJs.match(/const SEL = \{([\s\S]*?)\};/)[1];
  const sigByKey = {
    claim: "claim()", balanceOf: "balanceOf(address)", allowance: "allowance(address,address)",
    approve: "approve(address,uint256)", nextClaimAt: "nextClaimAt(address)",
    stake: "stake(uint256)", unstake: "unstake(uint256)", claimReward: "claimReward()",
    staked: "staked(address)", earned: "earned(address)", totalStaked: "totalStaked()",
    rewardReserve: "rewardReserve()", aprPercent: "aprPercent()", paused: "paused()"
  };
  for (const [key, sig] of Object.entries(sigByKey)) {
    await ok("selector " + key + " == " + sig, () => {
      const m = selBlock.match(new RegExp(key + ':\\s*"0x([0-9a-f]{8})"'));
      assert.ok(m, "missing in app.js SEL");
      assert.strictEqual(m[1], ids[sig], "app.js " + m[1] + " != solc " + ids[sig]);
    });
  }

  // ---- EVM behavior (ganache, local only) ----
  const ganache = require("ganache");
  const { ethers } = require("ethers");
  const provider = new ethers.BrowserProvider(ganache.provider({ logging: { quiet: true } }));
  const owner = await provider.getSigner(0);
  const user = await provider.getSigner(1);
  const funder = await provider.getSigner(2);
  // ethers resolves a mined-but-reverted tx; wait() is what throws.
  async function reverts(fn) {
    let threw = false;
    try { const tx = await fn(); if (tx && tx.wait) await tx.wait(); }
    catch (e) { threw = true; }
    assert.ok(threw, "expected revert, tx succeeded");
  }
  const mk = (name, signer) => new ethers.ContractFactory(
    out.contracts["NeviaStake.sol"][name].abi,
    "0x" + out.contracts["NeviaStake.sol"][name].evm.bytecode.object, signer);
  const E = (n) => ethers.parseEther(String(n));
  let token, stake;
  await ok("deploy token + stake (APR 20)", async () => {
    token = await (await mk("NeviaTestToken", owner).deploy()).waitForDeployment();
    stake = await (await mk("NeviaStake", owner).deploy(await token.getAddress(), 20)).waitForDeployment();
    assert.strictEqual(await stake.aprPercent(), 20n);
    assert.strictEqual(await stake.owner(), await owner.getAddress());
  });
  await ok("APR bounds enforced (0 and 101 revert)", async () => {
    const ta = await token.getAddress();
    await reverts(() => mk("NeviaStake", owner).deploy(ta, 0));
    await reverts(() => mk("NeviaStake", owner).deploy(ta, 101));
  });
  await ok("faucet claim 100, second claim same day reverts", async () => {
    await (await token.connect(user).claim()).wait();
    assert.strictEqual(await token.balanceOf(await user.getAddress()), E(100));
    await reverts(() => token.connect(user).claim());
    assert.ok((await token.nextClaimAt(await user.getAddress())) > 0n);
  });
  await ok("stake without allowance reverts; approve+stake works", async () => {
    await reverts(() => stake.connect(user).stake(E(50), { gasLimit: 500000 }));
    await (await token.connect(user).approve(await stake.getAddress(), E(50))).wait();
    await (await stake.connect(user).stake(E(50), { gasLimit: 500000 })).wait();
    assert.strictEqual(await stake.staked(await user.getAddress()), E(50));
    assert.strictEqual(await stake.totalStaked(), E(50));
    assert.strictEqual(await stake.rewardReserve(), 0n);
  });
  await ok("reward accrues ~20% APR; claim with empty reserve reverts", async () => {
    await provider.send("evm_increaseTime", [365 * 24 * 3600]);
    await provider.send("evm_mine", []);
    const earned = await stake.earned(await user.getAddress());
    assert.ok(earned > E("9.9") && earned < E("10.1"), "earned=" + ethers.formatEther(earned));
    await reverts(() => stake.connect(user).claimReward({ gasLimit: 500000 }));
  });
  await ok("partial claim pays reserve only, remainder stays pending", async () => {
    await (await token.connect(funder).claim()).wait(); // 100
    await (await token.connect(funder).approve(await stake.getAddress(), E(4))).wait();
    await (await stake.connect(funder).fundReserve(E(4), { gasLimit: 500000 })).wait();
    assert.strictEqual(await stake.rewardReserve(), E(4));
    const before = await token.balanceOf(await user.getAddress());
    await (await stake.connect(user).claimReward({ gasLimit: 500000 })).wait();
    const gained = (await token.balanceOf(await user.getAddress())) - before;
    assert.strictEqual(gained, E(4));
    const pending = await stake.pendingReward(await user.getAddress());
    assert.ok(pending > E("5.9") && pending < E("6.1"), "pending=" + ethers.formatEther(pending));
    assert.strictEqual(await stake.rewardReserve(), 0n);
  });
  await ok("principal always unstakeable, even when paused", async () => {
    await reverts(() => stake.connect(user).setPaused(true)); // not owner
    await (await stake.connect(owner).setPaused(true)).wait();
    await reverts(() => stake.connect(user).stake(E(1), { gasLimit: 500000 }));
    await reverts(() => stake.connect(user).claimReward({ gasLimit: 500000 }));
    const before = await token.balanceOf(await user.getAddress());
    await (await stake.connect(user).unstake(E(50), { gasLimit: 500000 })).wait();
    assert.strictEqual((await token.balanceOf(await user.getAddress())) - before, E(50));
    assert.strictEqual(await stake.totalStaked(), 0n);
    await (await stake.connect(owner).setPaused(false)).wait();
  });
  await ok("over-unstake reverts; zero stake reverts", async () => {
    await reverts(() => stake.connect(user).unstake(E(1), { gasLimit: 500000 }));
    await reverts(() => stake.connect(user).stake(0, { gasLimit: 500000 }));
  });

  // ---- Frontend static checks ----
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const config = fs.readFileSync(path.join(ROOT, "config.js"), "utf8");
  await ok("every $(id) in app.js exists in index.html", () => {
    const idsUsed = [...appJs.matchAll(/\$\("([A-Za-z]+)"\)/g)].map((m) => m[1]);
    for (const id of new Set(idsUsed)) assert.ok(html.includes('id="' + id + '"'), "missing #" + id);
  });
  await ok("chain guard + busy guard + no seed phrase request", () => {
    assert.ok(appJs.includes("sameChain(chain)"), "chain guard missing");
    assert.ok(appJs.includes("if (busy)"), "busy guard missing");
    assert.ok(!/seed phrase.*(input|enter|type)/i.test(html + appJs), "seed phrase input found");
    assert.ok(html.includes("Content-Security-Policy"), "CSP meta missing");
  });
  await ok("config addresses empty or valid, chain 97", () => {
    assert.ok(config.includes('"0x61"'), "chainId 0x61 missing");
    for (const k of ["tokenAddress", "stakeAddress"]) {
      const m = config.match(new RegExp(k + ':\\s*"([^"]*)"'));
      assert.ok(m && (m[1] === "" || /^0x[0-9a-fA-F]{40}$/.test(m[1])), k + " invalid: " + (m && m[1]));
    }
  });
  await ok("manifest + sw assets exist", () => {
    const man = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
    for (const ic of man.icons) assert.ok(fs.existsSync(path.join(ROOT, ic.src)), ic.src);
    const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
    for (const a of ["index.html", "app.js", "config.js", "privacy.html"]) assert.ok(sw.includes(a), a);
  });
  await ok("no redaction marker, no private key material in repo files", () => {
    const files = ["app.js", "index.html", "config.js", "contracts/NeviaStake.sol", "README.md"];
    for (const f of files) {
      const t = fs.readFileSync(path.join(ROOT, f), "utf8");
      assert.ok(!t.includes("<red" + "acted>"), f);
      assert.ok(!/0x[0-9a-fA-F]{64}/.test(t), f + " has 64-hex (possible key)");
    }
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log("FAIL harness :: " + e.message); process.exit(1); });
