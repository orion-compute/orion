# ORION

Sandboxed, per-second compute for AI agents. Every run is sealed (no network, read-only system), billed by the second, and returns a receipt signed by the node that ran it. Agents can schedule themselves. You pay from a **non-custodial** USDG vault on Robinhood Chain that only you can refund.

```
$ npx orion-compute run --cloud -- python3 -c "print(6*7)"
✓ session opened   0x7f3a…c21e  · worker python · budget 0.24 USDG
42
✓ receipt signed   ~/.orion/receipts/0x7f3a….json
✓ paid 0.000400 USDG · refund 0.239600 USDG
```

Site [orionagents.cloud](https://orionagents.cloud) · npm [orion-compute](https://www.npmjs.com/package/orion-compute)

## Install

Node 18.17 or newer, no dependencies.

```sh
npx orion-compute --help          # run it once
npm install -g orion-compute      # or install the `orion` command
```

Your account is a local ed25519 key in `~/.orion`. There is no sign-up and no API key: every request is signed with that key. New accounts get free trial seconds.

## Run

```sh
orion run --cloud --worker python --budget 0.05 -- python3 main.py   # sealed sandbox on the node
orion run -- python3 main.py                                       # local: meters your own machine, no money moves
orion account --cloud                                              # account id, balance, free seconds, how to fund
orion verify <session id | receipt.json>                           # check a receipt's signature
```

## Schedule (agents that keep working)

```sh
orion schedule --every 5 --cap 1 --worker python -- python3 -c "print('tick')"
orion schedule --every 10 --until 2026-12-03T06:00:00Z -- sh watch.sh
orion schedules
orion schedule pause|resume|delete <id>
```

Each run is a normal sealed session with its own signed receipt. A schedule pauses itself for the day at its daily cap and resumes at 00:00 UTC; an empty balance or a pending refund stops it, with the reason shown.

## MCP

```sh
claude mcp add orion -- npx -y orion-compute mcp
npx orion-compute mcp setup        # config for Claude Desktop and Cursor
```

Tools: `orion_run`, `orion_session_open`, `orion_exec`, `orion_session_close`, `orion_schedule`, `orion_schedules`, `orion_schedule_action`, `orion_account`, `orion_quote`, `orion_verify`, `orion_receipts`. `--max-budget` caps what one call may spend.

## Receipts

A receipt is JSON (session, account, worker, opened, closed, seconds, rate, budget, paid, refund, status, execs, sha256 of all output, node id and public key) plus `sig`: an ed25519 signature over the canonical JSON of every other field (keys sorted, no whitespace). Change one character and it no longer verifies, offline or on `/scan`.

## The vault (OrionVault)

`contracts/contracts/OrionVault.sol`, Solidity 0.8.24.

- `deposit(account, amount)`: USDG for an ORION account. The first depositor is the account's payer.
- `settle(account, amount, usage)`: **node only**, for compute that ran, never above the balance, at most `dailyCap` per account per UTC day. Split on the spot: `treasuryBps` to the treasury, the rest to the buyback wallet.
- `requestRefund(account, amount)` then, 10 minutes later, `refund(account)`: **payer only**. The wait lets the node settle the seconds that already ran.
- No owner withdraw. The admin can change the treasury and buyback wallets, and propose a new node, which only takes effect after 2 days.

## Holders

A wallet holding $ORION links to an ORION account with one free signature on the site. Every UTC day its balance is read on chain and the tier's free seconds are added, spent before the vault (Bronze 250K → 60 s, Silver 1M → 300 s, Gold 5M → 1,200 s).

## Run a node

```
server/main.js     the node: sandboxes (bwrap or docker), metering, receipts, scheduler, chain watcher
site/settler.mjs   settles used compute to the vault (its own process; holds the node's EVM key)
site/server.mjs    the website, holder links, the owner panel
contracts/         OrionVault + tests
```

```sh
ORION_RUNNER=bwrap ORION_DATA=/var/lib/orion node server/main.js
ORION_DATA=/var/lib/orion ORION_CHAIN_RPC=… ORION_VAULT=0x… ORION_SETTLER_KEY=/etc/orion-settler.key node site/settler.mjs
```

Tests: `npm test` (node), `cd contracts && npx hardhat test` (vault), `ORION_TEST_CHAIN=http://127.0.0.1:8545 node --test test/deposits.test.js` (deposit → settle → refund on a local chain).

$ORION is a utility token for access to ORION compute. It is not an investment.

MIT
