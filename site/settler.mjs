// ORION settler: charges compute that already ran to the on-chain OrionVault (settle / settleMany).
// Runs as its own process so the EVM key never sits inside the sandbox node.
//   ORION_DATA        node data dir (shares ledger.db with the node, WAL mode)
//   ORION_CHAIN_RPC   Robinhood Chain RPC
//   ORION_VAULT       OrionVault address
//   ORION_SETTLER_KEY file holding the node wallet private key (the vault's `node`)
//   ORION_SETTLE_MIN  smallest amount worth a transaction (default 0.05 USDG); an account with a refund pending is settled at any amount
//   ORION_SETTLE_EVERY seconds between routine runs (default 600); refund-pending accounts are checked every 20 s
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ethers } from "ethers";
import { openLedger } from "../server/ledger.js";

const env = process.env;
const ABI = [
  "function settleMany(bytes20[] accts, uint256[] amounts, bytes32[] usage)",
  "function accounts(bytes20) view returns (uint128 balance, address payer, uint64 refundAt, uint128 refundAmount, uint64 day, uint128 settledToday)",
  "function node() view returns (address)",
];
const log = (s) => console.log(new Date().toISOString(), s);

export function createSettler({ ledger, vault, wallet, min = 50_000n, batch = 20 }) {
  const c = new ethers.Contract(vault, ABI, wallet);
  let busy = false;
  async function run(urgentOnly = false) {
    if (busy) return 0; busy = true;
    try {
      const rows = ledger.unsettled(100);
      const pick = [];
      for (const r of rows) {
        const a = ledger.account(r.account);
        if (urgentOnly && !a.frozen) continue;
        if (!a.frozen && r.amount < min) continue;
        // never ask for more than the vault actually holds for the account
        const onchain = await c.accounts(r.account.slice(0, 42));
        const amt = r.amount > onchain.balance ? onchain.balance : r.amount;
        if (amt > 0n) pick.push({ account: r.account, amount: amt });
        if (pick.length >= batch) break;
      }
      if (!pick.length) return 0;
      const usage = pick.map((p) => ethers.id(`${p.account}:${p.amount}:${Date.now()}`));
      const tx = await c.settleMany(pick.map((p) => p.account), pick.map((p) => p.amount), usage);
      const rc = await tx.wait();
      if (rc.status !== 1) throw new Error("settle reverted " + tx.hash);
      for (const p of pick) ledger.settled(p.account, p.amount, tx.hash);
      log(`settled ${pick.length} account(s), ${ethers.formatUnits(pick.reduce((s, p) => s + p.amount, 0n), 6)} USDG, tx ${tx.hash}`);
      return pick.length;
    } catch (e) { log("settle: " + (e.shortMessage || e.message)); return 0; }
    finally { busy = false; }
  }
  return { run };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("settler.mjs")) {
  const ledger = openLedger(join(resolve(env.ORION_DATA || "data"), "ledger.db"));
  const provider = new ethers.JsonRpcProvider(env.ORION_CHAIN_RPC || "https://rpc.mainnet.chain.robinhood.com");
  const pk = readFileSync(env.ORION_SETTLER_KEY, "utf8").trim();
  const wallet = new ethers.Wallet(pk, provider);
  const vault = env.ORION_VAULT;
  const onNode = await new ethers.Contract(vault, ABI, provider).node();
  if (onNode.toLowerCase() !== wallet.address.toLowerCase()) log(`warning: this key ${wallet.address} is not the vault's node ${onNode}; settles will revert`);
  const s = createSettler({ ledger, vault, wallet, min: ethers.parseUnits(env.ORION_SETTLE_MIN || "0.05", 6) });
  log(`settler ${wallet.address} for vault ${vault}`);
  setInterval(() => s.run(true), 20_000);
  setInterval(() => s.run(false), Number(env.ORION_SETTLE_EVERY || 600) * 1000);
  s.run(false);
}
