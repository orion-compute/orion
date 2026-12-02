// Website extras: the live burn tracker (read from the chain) and holder seconds (one signed link, then free seconds
// every UTC day by tier, set automatically). The site never holds a key; the wallet only signs a free message.
//   HOLDER_TIERS (JSON [{n,min,seconds}]) · ORION_RATE 0.0004
//   ORION_NODE_LOCAL (default http://127.0.0.1:8787) · ORION_INTERNAL_KEY (shared with the node)
import fs from "node:fs";
import path from "node:path";
import { ethers } from "ethers";

const DEAD = "0x000000000000000000000000000000000000dEaD", ZERO = ethers.ZeroAddress;
const TRANSFER = ethers.id("Transfer(address,address,uint256)");
const STEP = 9_900_000; // the RPC allows 10M blocks per log query

export function createExtras({ token, dataDir, env = process.env }) {
  const provider = token.provider;
  const NODE = (env.ORION_NODE_LOCAL || "http://127.0.0.1:8787").replace(/\/$/, "");
  const KEY = env.ORION_INTERNAL_KEY || "";
  const file = (n) => path.join(dataDir, n);
  const read = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), "utf8")); } catch { return d; } };
  const write = (n, v) => { const t = file(n) + ".tmp"; fs.writeFileSync(t, JSON.stringify(v), { mode: 0o600 }); fs.renameSync(t, file(n)); };
  const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

  // ---------- burn tracker ----------
  // every Transfer of the CA to 0x…dEaD or 0x0, newest first; dev burns pay no ETH, buybacks do
  let busy = null, cache = { at: 0, v: null };
  async function scan(ca) {
    const st = read("burnlog.json", null);
    const log = st && st.ca === ca.toLowerCase() ? st : { ca: ca.toLowerCase(), cursor: null, burns: [] };
    const head = await provider.getBlockNumber();
    // first run: start from the block the CA was first seen moving (searched backwards in 10M-block windows)
    if (log.cursor == null) {
      // walk back window by window; the earliest window that still has transfers holds the launch
      let to = head, first = null;
      while (to >= 0) {
        const from = Math.max(0, to - STEP + 1);
        const any = await provider.getLogs({ address: ca, topics: [TRANSFER], fromBlock: from, toBlock: to });
        if (any.length) first = any[0].blockNumber; else if (first != null) break;
        if (from === 0) break; to = from - 1;
      }
      log.cursor = (first ?? head) - 1;
    }
    const seen = new Set(log.burns.map((b) => b.tx + ":" + b.i));
    for (let from = log.cursor + 1; from <= head; from += STEP) {
      const to = Math.min(head, from + STEP - 1);
      for (const dst of [DEAD, ZERO]) {
        const logs = await provider.getLogs({ address: ca, topics: [TRANSFER, null, ethers.zeroPadValue(dst, 32)], fromBlock: from, toBlock: to });
        for (const l of logs) {
          const id = l.transactionHash + ":" + l.index; if (seen.has(id)) continue; seen.add(id);
          const [tx, b] = await Promise.all([provider.getTransaction(l.transactionHash), provider.getBlock(l.blockNumber)]);
          const eth = tx ? Number(ethers.formatEther(tx.value)) : 0;
          log.burns.push({ tx: l.transactionHash, i: l.index, block: l.blockNumber, at: b ? b.timestamp * 1000 : null, amount: Number(ethers.formatUnits(l.data, 18)),
            from: tx ? tx.from.toLowerCase() : null, eth, kind: eth > 0 ? "buyback" : "burn" });
        }
      }
      log.cursor = to;
    }
    log.burns.sort((a, b) => b.block - a.block || b.i - a.i);
    // the first plain burn from the launch wallet is the dev burn
    const oldestPlain = [...log.burns].reverse().find((x) => x.kind !== "buyback");
    for (const x of log.burns) if (x.kind !== "buyback") x.kind = x === oldestPlain ? "dev" : "burn";
    write("burnlog.json", log);
    return log;
  }
  async function burns() {
    if (cache.v && Date.now() - cache.at < 30_000) return cache.v;
    const { ca, symbol } = token.config();
    if (!ca) return { live: false, symbol };
    if (!busy) busy = (async () => {
      try {
        const [log, pub, eu] = await Promise.all([scan(ca), token.publicView().catch(() => null), token.ethUsd().catch(() => null)]);
        let n = 0; const list = [...log.burns].reverse().map((x) => ({ ...x, n: x.kind === "buyback" ? ++n : null })).reverse();
        cache = { at: Date.now(), v: { live: true, ca, symbol, burned: pub?.burned ?? null, burnedPct: pub?.burnedPct ?? null, totalSupply: pub?.totalSupply ?? null,
          ethUsd: eu, buybacks: list.filter((x) => x.kind === "buyback").length, buybackEth: +list.reduce((a, x) => a + (x.kind === "buyback" ? x.eth : 0), 0).toFixed(6),
          explorer: "https://robinhoodchain.blockscout.com", burns: list.slice(0, 200) } };
      } finally { busy = null; }
    })();
    await busy;
    return cache.v;
  }

  // ---------- holders: link once, free seconds every day automatically ----------
  // A wallet signs one free message linking it to an ORION account. Every hour the site reads each linked wallet's
  // $ORION balance and asks the node to set that account's free seconds for today by tier (once per UTC day).
  const TIERS = (() => { try { return JSON.parse(env.HOLDER_TIERS); } catch { return [
    { n: "Bronze", min: 250000, seconds: 60 }, { n: "Silver", min: 1000000, seconds: 300 }, { n: "Gold", min: 5000000, seconds: 1200 }]; } })();
  const RATE = Number(env.ORION_RATE || 0.0004);
  const tierOf = (bal) => [...TIERS].reverse().find((t) => bal >= t.min) || null;
  const message = (account, wallet, ts) => `ORION holder link

Link this wallet to an ORION account so it gets free compute seconds every day.
This is free and sends nothing.

Account: ${account}
Wallet: ${wallet}
Time: ${ts}`;
  const holderConfig = () => ({ enabled: KEY.length >= 32 && !!token.config().ca, tiers: TIERS, rate: RATE, every: "UTC day", symbol: token.config().symbol, ca: token.config().ca || null });
  const node = async (p, body) => {
    const r = await fetch(NODE + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-orion-internal": KEY }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw fail(j.error || "The node did not answer.", 502); return j;
  };
  async function balanceOf(wallet) {
    const ca = token.config().ca; if (!ca) return 0;
    const erc = new ethers.Contract(ca, ["function balanceOf(address) view returns (uint256)"], provider);
    return Number(ethers.formatUnits(await erc.balanceOf(wallet), 18));
  }
  async function grant(wallet, account) {
    const bal = await balanceOf(wallet), t = tierOf(bal);
    if (!t) return { tier: null, holding: Math.floor(bal), credited: "0.000000" };
    const r = await node("/v1/internal/holder", { account, amount: (t.seconds * RATE).toFixed(6), note: t.n.toLowerCase() + " " + wallet.slice(0, 10) });
    return { tier: t.n, seconds: t.seconds, holding: Math.floor(bal), credited: r.credited };
  }
  async function tier(wallet) {
    wallet = String(wallet || "").toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(wallet)) throw fail("Enter a full 0x address, 42 characters.");
    if (!token.config().ca) return { live: false, tiers: TIERS };
    const bal = await balanceOf(wallet), t = tierOf(bal);
    return { live: true, wallet, holding: Math.floor(bal), tier: t ? t.n : "None", seconds: t ? t.seconds : 0, tiers: TIERS };
  }
  async function link({ account, wallet, ts, signature }) {
    const cfg = holderConfig(); if (!cfg.enabled) throw fail("Holder seconds switch on when the token is live.", 503);
    account = String(account || "").toLowerCase(); wallet = String(wallet || "").toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(account)) throw fail("Open the console first so your browser has an ORION account.");
    if (!/^0x[0-9a-f]{40}$/.test(wallet)) throw fail("Connect a wallet first.");
    const t = Number(ts); if (!Number.isFinite(t) || Math.abs(Date.now() - t) > 10 * 60_000) throw fail("That signature is too old. Sign again.");
    let signer = ""; try { signer = ethers.verifyMessage(message(account, wallet, t), String(signature)).toLowerCase(); } catch {}
    if (signer !== wallet) throw fail("That signature is not from this wallet.", 401);
    await node("/v1/internal/link", { account, wallet });
    return { ok: true, account, wallet, ...(await grant(wallet, account)) };
  }
  let sweeping = false;
  async function sweep() {
    if (sweeping || !holderConfig().enabled) return; sweeping = true;
    try { const { links } = await node("/v1/internal/links"); for (const l of links) { await grant(l.wallet, l.account).catch(() => {}); await new Promise((r) => setTimeout(r, 300)); } }
    catch {} finally { sweeping = false; }
  }
  if (env.HOLDER_SWEEP !== "0") { setInterval(sweep, 60 * 60_000).unref(); setTimeout(sweep, 20_000).unref(); }

  return { burns, holderConfig, holderMessage: message, link, tier, sweep };
}
