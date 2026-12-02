// Ledger: accounts, held funds, sessions, schedules in SQLite (node:sqlite). All money is integer micro-USDG.
// Two kinds of money per account:
//   balance  USDG deposited in the on-chain OrionVault. What sessions spend from it becomes `unsettled` until the
//            settler charges it on chain (OrionVault.settle). Only this money is ever settled.
//   free     free credit (new-account trial, daily holder seconds). Spent first, never settled, never refundable.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DAY = () => new Date().toISOString().slice(0, 10);

export function openLedger(file) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, pub TEXT NOT NULL, balance INTEGER NOT NULL DEFAULT 0, held INTEGER NOT NULL DEFAULT 0,
      created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS credits (
      n INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, account TEXT NOT NULL, worker TEXT NOT NULL, rate INTEGER NOT NULL, budget INTEGER NOT NULL,
      opened INTEGER NOT NULL, closed INTEGER, seconds INTEGER, paid INTEGER, status TEXT NOT NULL, receipt TEXT);
    CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account, status);
    CREATE TABLE IF NOT EXISTS deposits (
      id TEXT PRIMARY KEY, account TEXT NOT NULL, sender TEXT NOT NULL, amount INTEGER NOT NULL, tx TEXT NOT NULL, block INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS chain_events (id TEXT PRIMARY KEY, kind TEXT NOT NULL, account TEXT NOT NULL, amount INTEGER NOT NULL, tx TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settlements (
      n INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, amount INTEGER NOT NULL, tx TEXT, status TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT PRIMARY KEY, account TEXT NOT NULL, name TEXT NOT NULL, worker TEXT NOT NULL, cmd TEXT NOT NULL,
      every_min INTEGER NOT NULL, until_at INTEGER, budget INTEGER NOT NULL, cap INTEGER NOT NULL,
      day TEXT, spent_day INTEGER NOT NULL DEFAULT 0, runs INTEGER NOT NULL DEFAULT 0, runs_day INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL, why TEXT, next_at INTEGER NOT NULL, last_session TEXT, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS schedules_due ON schedules(state, next_at);
    CREATE TABLE IF NOT EXISTS links (wallet TEXT PRIMARY KEY, account TEXT NOT NULL, at INTEGER NOT NULL);
  `);
  // columns added on top of the Qliphoth-era schema (safe to run on an old file)
  const add = (t, c) => { try { db.exec(`ALTER TABLE ${t} ADD COLUMN ${c}`); } catch {} };
  add("accounts", "free INTEGER NOT NULL DEFAULT 0");
  add("accounts", "unsettled INTEGER NOT NULL DEFAULT 0");
  add("accounts", "frozen INTEGER NOT NULL DEFAULT 0");
  add("accounts", "wallet TEXT");
  add("accounts", "holder_day TEXT");
  add("sessions", "hold_free INTEGER NOT NULL DEFAULT 0");
  add("sessions", "hold_vault INTEGER NOT NULL DEFAULT 0");
  add("sessions", "paid_vault INTEGER NOT NULL DEFAULT 0");
  add("sessions", "source TEXT NOT NULL DEFAULT 'api'");

  const q = {
    get: db.prepare("SELECT * FROM accounts WHERE id = ?"),
    ins: db.prepare("INSERT OR IGNORE INTO accounts (id, pub, created) VALUES (?, ?, ?)"),
    setPub: db.prepare("UPDATE accounts SET pub = ? WHERE id = ? AND pub = ''"),
    credit: db.prepare("UPDATE accounts SET balance = balance + ? WHERE id = ?"),
    creditFree: db.prepare("UPDATE accounts SET free = free + ? WHERE id = ?"),
    creditLog: db.prepare("INSERT INTO credits (account, amount, note, at) VALUES (?, ?, ?, ?)"),
    sIns: db.prepare("INSERT INTO sessions (id, account, worker, rate, budget, opened, status, hold_free, hold_vault, source) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)"),
    sGet: db.prepare("SELECT * FROM sessions WHERE id = ?"),
    sOpen: db.prepare("SELECT * FROM sessions WHERE status = 'open'"),
    sCount: db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account = ? AND status = 'open'"),
    sClose: db.prepare("UPDATE sessions SET closed = ?, seconds = ?, paid = ?, paid_vault = ?, status = ?, receipt = ? WHERE id = ? AND status = 'open'"),
    vaultToday: db.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'open' THEN hold_vault ELSE paid_vault END), 0) AS s FROM sessions WHERE account = ? AND opened >= ?"),
    dGet: db.prepare("SELECT 1 FROM deposits WHERE id = ?"),
    dIns: db.prepare("INSERT INTO deposits (id, account, sender, amount, tx, block, at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    dList: db.prepare("SELECT amount, tx, block, at FROM deposits WHERE account = ? ORDER BY block DESC LIMIT ?"),
    eGet: db.prepare("SELECT 1 FROM chain_events WHERE id = ?"),
    eIns: db.prepare("INSERT INTO chain_events (id, kind, account, amount, tx, at) VALUES (?, ?, ?, ?, ?, ?)"),
    mGet: db.prepare("SELECT v FROM meta WHERE k = ?"),
    mSet: db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v"),
    tGiven: db.prepare("SELECT 1 FROM credits WHERE account = ? AND note LIKE 'trial%' LIMIT 1"),
    tDay: db.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM credits WHERE note LIKE 'trial%' AND at > ?"),
    tIp: db.prepare("SELECT COUNT(*) AS n FROM credits WHERE note = ? AND at > ?"),
    stS: db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(seconds), 0) AS secs, COALESCE(SUM(paid), 0) AS paid FROM sessions WHERE status != 'open'"),
    stToday: db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(seconds), 0) AS secs FROM sessions WHERE status != 'open' AND closed >= ?"),
    stD: db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM deposits"),
    stA: db.prepare("SELECT COUNT(*) AS n FROM accounts"),
    stSet: db.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM settlements WHERE status = 'done'"),
    stSch: db.prepare("SELECT COUNT(*) AS n FROM schedules WHERE state = 'running'"),
    stHold: db.prepare("SELECT COUNT(*) AS n FROM links"),
    stR: db.prepare("SELECT id, worker, seconds, paid, paid_vault, closed, source FROM sessions WHERE status != 'open' AND seconds > 0 ORDER BY closed DESC LIMIT ?"),
    sList: db.prepare("SELECT id, worker, opened, closed, seconds, paid, status, source FROM sessions WHERE account = ? ORDER BY opened DESC LIMIT ?"),
    unsettled: db.prepare("SELECT id, unsettled FROM accounts WHERE unsettled > 0 ORDER BY frozen DESC, unsettled DESC LIMIT ?"),
    setIns: db.prepare("INSERT INTO settlements (account, amount, tx, status, at) VALUES (?, ?, ?, ?, ?)"),
    setList: db.prepare("SELECT account, amount, tx, at FROM settlements WHERE status = 'done' ORDER BY n DESC LIMIT ?"),
    // schedules
    schIns: db.prepare("INSERT INTO schedules (id, account, name, worker, cmd, every_min, until_at, budget, cap, day, state, next_at, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, ?)"),
    schGet: db.prepare("SELECT * FROM schedules WHERE id = ?"),
    schList: db.prepare("SELECT * FROM schedules WHERE account = ? ORDER BY created DESC"),
    schDue: db.prepare("SELECT * FROM schedules WHERE state = 'running' AND next_at <= ? ORDER BY next_at LIMIT ?"),
    schCount: db.prepare("SELECT COUNT(*) AS n FROM schedules WHERE account = ? AND state != 'deleted'"),
    schState: db.prepare("UPDATE schedules SET state = ?, why = ?, next_at = ? WHERE id = ?"),
    schRan: db.prepare("UPDATE schedules SET day = ?, spent_day = ?, runs = runs + 1, runs_day = ?, last_session = ?, next_at = ? WHERE id = ?"),
    schDel: db.prepare("DELETE FROM schedules WHERE id = ?"),
    // holders
    lGet: db.prepare("SELECT * FROM links WHERE wallet = ?"),
    lSet: db.prepare("INSERT INTO links (wallet, account, at) VALUES (?, ?, ?) ON CONFLICT(wallet) DO UPDATE SET account = excluded.account, at = excluded.at"),
    lAll: db.prepare("SELECT wallet, account FROM links"),
    unlinkAcct: db.prepare("UPDATE accounts SET wallet = NULL WHERE wallet = ? AND id != ?"),
    setWallet: db.prepare("UPDATE accounts SET wallet = ? WHERE id = ?"),
  };
  const tx_ = (fn) => { db.exec("BEGIN IMMEDIATE"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } };
  const big = (r) => r && { ...r, balance: BigInt(r.balance), held: BigInt(r.held), free: BigInt(r.free), unsettled: BigInt(r.unsettled), frozen: !!r.frozen };
  const startOfDay = () => Date.parse(DAY() + "T00:00:00Z");
  const err = (status, m) => Object.assign(new Error(m), { status });

  return {
    account: (id) => big(q.get.get(id)),
    /** A one-time free trial for a new account, capped per client (hashed address) and per day across the node. Goes to `free`. */
    trial(id, amount, client, { perClient = 2, dayCap = 0n } = {}) {
      return tx_(() => {
        if (q.tGiven.get(id)) return 0n;
        const since = Date.now() - 864e5, note = "trial " + client;
        if (dayCap && BigInt(q.tDay.get(since).s) + amount > dayCap) return 0n;
        if (q.tIp.get(note, since).n >= perClient) return 0n;
        q.creditFree.run(amount, id); q.creditLog.run(id, amount, note, Date.now());
        return amount;
      });
    },
    stats(recent = 8) {
      const s = q.stS.get(), d = q.stD.get(), t = q.stToday.get(startOfDay());
      return { sessions: s.n, seconds: s.secs, paid: BigInt(s.paid), deposits: d.n, deposited: BigInt(d.s), accounts: q.stA.get().n,
        today: { sessions: t.n, seconds: t.secs }, settled: BigInt(q.stSet.get().s), schedules: q.stSch.get().n, holders: q.stHold.get().n,
        recent: q.stR.all(recent) };
    },
    ensure: (id, pub) => { q.ins.run(id, pub, Date.now()); if (pub) q.setPub.run(pub, id); return big(q.get.get(id)); },
    /** Operator credit (tests, manual top-up). Free money: never settled on chain. */
    credit(id, amount, note = "") {
      return tx_(() => {
        if (!q.get.get(id)) throw new Error("unknown account (it is created on its first request)");
        q.creditFree.run(amount, id); q.creditLog.run(id, amount, note, Date.now());
        return big(q.get.get(id));
      });
    },
    /**
     * Holds `budget`: free credit first, the rest from the vault balance. Refuses when the account has a refund pending,
     * when the vault part is short, or when it would push today's vault spending above `dailyCap` (the on-chain settle cap).
     */
    openSession({ id, account, worker, rate, budget, opened, source = "api", dailyCap = 0n }) {
      return tx_(() => {
        const a = big(q.get.get(account));
        if (!a) throw err(404, "unknown account");
        if (a.frozen) throw err(423, "a refund is pending for this account; new sessions start again after it completes");
        const takeFree = a.free < budget ? a.free : budget, takeVault = budget - takeFree;
        if (takeVault > a.balance) throw err(402, "balance too low for that budget");
        if (takeVault > 0n && dailyCap > 0n && BigInt(q.vaultToday.get(account, startOfDay()).s) + takeVault > dailyCap)
          throw err(402, "daily vault spending cap reached for this account; it resets at 00:00 UTC");
        db.prepare("UPDATE accounts SET free = free - ?, balance = balance - ?, held = held + ? WHERE id = ?").run(takeFree, takeVault, budget, account);
        q.sIns.run(id, account, worker, rate, budget, opened, takeFree, takeVault, source);
        return q.sGet.get(id);
      });
    },
    /** Releases the hold: what was paid comes out of the free part first; the vault part paid becomes unsettled. Idempotent. */
    closeSession(id, { closed, seconds, paid, status, receipt }) {
      return tx_(() => {
        const s = q.sGet.get(id);
        if (!s || s.status !== "open") return s;
        const hf = BigInt(s.hold_free), hv = BigInt(s.hold_vault);
        const pf = paid < hf ? paid : hf, pv = paid - pf;
        db.prepare("UPDATE accounts SET held = held - ?, free = free + ?, balance = balance + ?, unsettled = unsettled + ? WHERE id = ?")
          .run(hf + hv, hf - pf, hv - pv, pv, s.account);
        q.sClose.run(closed, seconds, paid, pv, status, receipt, id);
        return q.sGet.get(id);
      });
    },
    // An on-chain deposit, credited once per (tx, log index) even if the watcher sees it again.
    deposit({ id, account, sender, amount, tx, block }) {
      return tx_(() => {
        if (q.dGet.get(id)) return false;
        q.ins.run(account, "", Date.now());
        q.credit.run(amount, account);
        q.dIns.run(id, account, sender, amount, tx, block, Date.now());
        q.creditLog.run(account, amount, "deposit " + tx, Date.now());
        return true;
      });
    },
    /** RefundRequested on chain: stop new sessions so the settler can charge what already ran before the refund executes. */
    refundRequested({ id, account, tx }) {
      return tx_(() => {
        if (q.eGet.get(id)) return false;
        q.ins.run(account, "", Date.now());
        db.prepare("UPDATE accounts SET frozen = 1 WHERE id = ?").run(account);
        q.eIns.run(id, "refund_requested", account, 0, tx, Date.now());
        return true;
      });
    },
    /** Refund executed on chain: take it out of the balance; anything the settler missed is written off (the user keeps it). */
    refunded({ id, account, amount, tx }) {
      return tx_(() => {
        if (q.eGet.get(id)) return false;
        const a = big(q.get.get(account));
        if (a) {
          let bal = a.balance - amount, uns = a.unsettled;
          if (bal < 0n) { uns = uns + bal > 0n ? uns + bal : 0n; bal = 0n; }
          db.prepare("UPDATE accounts SET balance = ?, unsettled = ?, frozen = 0 WHERE id = ?").run(bal, uns, account);
        }
        q.eIns.run(id, "refund", account, amount, tx, Date.now());
        return true;
      });
    },
    // settler
    unsettled: (limit = 20) => q.unsettled.all(limit).map((r) => ({ account: r.id, amount: BigInt(r.unsettled) })),
    settled(account, amount, txHash) {
      return tx_(() => {
        db.prepare("UPDATE accounts SET unsettled = MAX(0, unsettled - ?) WHERE id = ?").run(amount, account);
        q.setIns.run(account, amount, txHash, "done", Date.now());
      });
    },
    settlements: (limit = 20) => q.setList.all(limit),
    // schedules
    addSchedule({ id, account, name, worker, cmd, everyMin, untilAt, budget, cap, maxPerAccount = 10 }) {
      return tx_(() => {
        if (q.schCount.get(account).n >= maxPerAccount) throw err(429, `at most ${maxPerAccount} schedules per account`);
        const now = Date.now();
        q.schIns.run(id, account, name, worker, cmd, everyMin, untilAt ?? null, budget, cap, DAY(), now, now);
        return q.schGet.get(id);
      });
    },
    schedule: (id) => q.schGet.get(id),
    schedules: (account) => q.schList.all(account),
    dueSchedules: (limit = 10) => q.schDue.all(Date.now(), limit),
    setScheduleState: (id, state, why = null, nextAt = Date.now()) => q.schState.run(state, why, nextAt, id),
    deleteSchedule: (id) => q.schDel.run(id),
    scheduleRan(s, { session, paid, nextAt }) {
      const day = DAY(), same = s.day === day;
      const spent = (same ? BigInt(s.spent_day) : 0n) + paid, runsDay = (same ? s.runs_day : 0) + 1;
      q.schRan.run(day, spent, runsDay, session, nextAt, s.id);
      return { spent, runsDay };
    },
    // holders: one account per wallet; the website verifies the wallet signature before calling link()
    link(wallet, account) {
      return tx_(() => {
        q.ins.run(account, "", Date.now());
        const prev = q.lGet.get(wallet);
        if (prev && prev.account !== account) q.setWallet.run(null, prev.account);
        q.lSet.run(wallet, account, Date.now());
        q.setWallet.run(wallet, account);
        return true;
      });
    },
    links: () => q.lAll.all(),
    /** Sets today's holder free credit to `amount` (top-up, not add), once per UTC day per account. */
    holderDay(account, amount, note) {
      return tx_(() => {
        const a = big(q.get.get(account)), day = DAY();
        if (!a || a.holder_day === day || amount <= 0n) return 0n;
        const add = amount > a.free ? amount - a.free : 0n;   // unused free credit does not pile up day after day
        db.prepare("UPDATE accounts SET free = free + ?, holder_day = ? WHERE id = ?").run(add, day, account);
        if (add) q.creditLog.run(account, add, "holder " + note, Date.now());
        return add;
      });
    },
    deposits: (account, limit = 10) => q.dList.all(account, limit),
    meta: (k) => q.mGet.get(k)?.v ?? null,
    setMeta: (k, v) => q.mSet.run(k, String(v)),
    session: (id) => q.sGet.get(id),
    openSessions: () => q.sOpen.all(),
    countOpen: (account) => q.sCount.get(account).n,
    sessions: (account, limit = 20) => q.sList.all(account, limit),
    close: () => db.close(),
  };
}
