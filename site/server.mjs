// Orion site server: the website (web/index.html), the private owner panel (/owner-<key>) and the $ORION token engine
// (post the CA, buy back & burn for dollars, dev burn all). It never holds a key: every transaction is signed by the owner's wallet.
// The compute node (server/main.js) is a separate process on its own host.
//   PORT 8790 · DATA ./data · RPC_URL · CHAIN_ID 4663 · ETH_USD (override) · BURN_MAX_USD 5000 · SECURE_COOKIE=1 behind https
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";
import { createToken } from "./token.mjs";
import { createExtras } from "./extras.mjs";
import { createProof } from "./proof.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const DATA = path.resolve(process.env.DATA || path.join(HERE, "data"));
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const token = createToken({ dataDir: DATA });
const extras = createExtras({ token, dataDir: DATA });
const PORT = Number(process.env.PORT || 8790), HOST = process.env.HOST || "127.0.0.1";
// ---------- the USDG vault (deployed from the panel by the owner's wallet) ----------
const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", VAULT_FILE = path.join(DATA, "vault.json"), VAULT_ENV = path.join(DATA, "vault.env");
const RPC_PUBLIC = process.env.NODE_CHAIN_RPC || "https://rpc.mainnet.chain.robinhood.com";
const vaultInfo = () => { try { return JSON.parse(fs.readFileSync(VAULT_FILE, "utf8")); } catch { return null; } };
const ART = JSON.parse(fs.readFileSync(path.join(HERE, "vault-artifact.json"), "utf8"));
// the settler's EVM address (its key lives only on the node host): the vault's `node`
const SETTLER = (() => { try { return ethers.getAddress(fs.readFileSync(process.env.SETTLER_ADDR_FILE || path.join(DATA, "settler.addr"), "utf8").trim()); } catch { return null; } })();
const VAULT_BPS = Number(process.env.VAULT_TREASURY_BPS || 3000), VAULT_CAP = String(process.env.ORION_DAILY_CAP || "5");
async function saveVault(hash) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(hash || ""))) throw fail("Send the deploy transaction hash.");
  const old = vaultInfo();
  if (old?.tx && old.tx.toLowerCase() === String(hash).toLowerCase()) return old;   // same deploy sent twice
  // once a vault is live, the node's ledger holds balances backed by it; a new vault may only replace it while the old
  // one holds no user money at all (otherwise those balances would become spendable with nothing behind them)
  if (old?.vault) {
    let held = null;
    try { held = await new ethers.Contract(old.vault, ["function totalBalance() view returns (uint256)"], token.provider).totalBalance(); } catch {}
    if (held == null) throw fail("Could not read the live vault's balances from the chain, so it was not replaced. Try again in a minute.", 503);
    if (held > 0n) throw fail(`A vault is already live (${old.vault}) and still holds ${ethers.formatUnits(held, 6)} USDG of user balances. It cannot be replaced until every balance is settled or refunded.`, 409);
  }
  let rc = null; for (let i = 0; i < 40 && !rc; i++) { rc = await token.provider.getTransactionReceipt(hash).catch(() => null); if (!rc) await new Promise((r) => setTimeout(r, 1500)); }
  if (!rc || rc.status !== 1 || !rc.contractAddress) throw fail("That transaction did not deploy a contract.");
  const tx = await token.provider.getTransaction(hash);
  if (!tx || String(tx.data).toLowerCase().slice(0, ART.bytecode.length) !== ART.bytecode.toLowerCase()) throw fail("That contract is not the Orion vault.");
  const v = new ethers.Contract(rc.contractAddress, ART.abi, token.provider);
  const [tk, admin, nodeAddr, treasury, buyback, bps, cap] = await Promise.all([v.token(), v.admin(), v.node(), v.treasury(), v.buyback(), v.treasuryBps(), v.dailyCap()]);
  if (tk.toLowerCase() !== USDG.toLowerCase()) throw fail("That vault does not take USDG.");
  if (SETTLER && nodeAddr.toLowerCase() !== SETTLER.toLowerCase()) throw fail("That vault's node is not this server's settler address.");
  const info = { chainId: token.chainId, vault: ethers.getAddress(rc.contractAddress), token: USDG, admin, node: nodeAddr, treasury, buyback, treasuryBps: Number(bps),
    dailyCap: ethers.formatUnits(cap, 6), block: rc.blockNumber, tx: hash, at: new Date().toISOString() };
  const w = (f, txt) => { const t = f + ".tmp"; fs.writeFileSync(t, txt, { mode: 0o600 }); fs.renameSync(t, f); };
  w(VAULT_FILE, JSON.stringify(info, null, 1));
  // read by orion-node (EnvironmentFile); writing it restarts the node through orion-vault.path
  w(VAULT_ENV, [`ORION_CHAIN_RPC=${RPC_PUBLIC}`, `ORION_CHAIN_ID=${info.chainId}`, `ORION_VAULT=${info.vault}`, `ORION_VAULT_FROM=${info.block}`, `ORION_TOKEN=${USDG}`, `ORION_DAILY_CAP=${info.dailyCap}`, ""].join("\n"));
  return info;
}
// links shown on the site (set at launch): GITHUB_URL, X_HANDLE
const GITHUB = process.env.GITHUB_URL || "https://github.com/orion-compute/orion", XH = (process.env.X_HANDLE || "").replace(/^@/, "");
let pageCache = { at: 0, v: null };
const page = () => {
  const st = fs.statSync(path.join(ROOT, "web", "index.html")).mtimeMs, vi = vaultInfo(), c = token.config(), h = extras.holderConfig();
  const cfg = { rate: process.env.ORION_RATE || "0.0004", chainId: token.chainId, usdg: USDG,
    vault: vi?.vault || null, treasury: vi?.treasury || null, buyback: vi?.buyback || null, settler: SETTLER, treasuryBps: vi?.treasuryBps ?? VAULT_BPS, dailyCap: vi?.dailyCap ?? VAULT_CAP,
    ca: c.ca || null, symbol: c.symbol || "ORION", tiers: h.tiers, npm: "orion-compute", github: GITHUB, x: XH ? "https://x.com/" + XH : "" };
  if (process.env.NODE_PUBLIC) cfg.node = process.env.NODE_PUBLIC;   // otherwise same origin: nginx (or the dev proxy) serves /v1 next to the site
  const key = st + ":" + JSON.stringify(cfg);
  if (pageCache.at === key) return pageCache.v;
  let html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
  html = html.replace("/*__CFG__*/null", JSON.stringify(cfg).split("<").join("\u003c"))
    .split("__GITHUB__").join(GITHUB).split("__XURL__").join(XH ? "https://x.com/" + XH : "#").split("__XHANDLE__").join(XH ? "@" + XH : "soon")
    .split("__XLINK__").join(XH ? `<a href="https://x.com/${XH}" target="_blank" rel="noopener">X · @${XH}</a>` : "<span class=\"mute\">X · soon</span>");
  if (vi?.vault) {
    const ex = "https://robinhoodchain.blockscout.com/address/" + vi.vault, sh = vi.vault.slice(0, 6) + "…" + vi.vault.slice(-4);
    html = html.replace(">Vault opens at launch · trial runs live now<", ">Live on Robinhood Chain · settled in USDG<")
      .replace('<span id="hero-vault">From launch</span>', '<span id="hero-vault">Then</span>')
      .replace("Owner withdraw paths in the vault code, which deploys at launch. The node can only charge metered usage.",
        `Owner withdraw paths for your deposit in the live vault contract <a href="${ex}?tab=contract" target="_blank" rel="noopener">${sh}</a> (verified source). The node can only charge metered usage, capped per account per day.`);
  }
  return (pageCache = { at: key, v: html }).v;
};

// ---------- wallet sign-in (a signed message, no transaction) ----------
const COOKIE = "q_s", nonces = new Map();
const SESS_FILE = path.join(DATA, "sessions.json");
const sessions = new Map(Object.entries((() => { try { return JSON.parse(fs.readFileSync(SESS_FILE, "utf8")); } catch { return {}; } })()));
const saveSessions = () => { const now = Date.now(), o = {}; for (const [k, v] of sessions) if (v.exp > now) o[k] = v; const tmp = SESS_FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(o), { mode: 0o600 }); fs.renameSync(tmp, SESS_FILE); };
const hash = (t) => crypto.createHash("sha256").update(t).digest("hex");
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
function nonce(wallet) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(String(wallet || ""))) throw fail("Connect a wallet first.");
  const n = crypto.randomBytes(16).toString("hex"), w = wallet.toLowerCase();
  const message = `Orion owner panel\n\nSign to sign in. This is free and sends nothing.\n\nWallet: ${w}\nNonce: ${n}`;
  for (const [k, v] of nonces) if (v.exp < Date.now()) nonces.delete(k);
  nonces.set(n, { w, message, exp: Date.now() + 5 * 60_000 });
  return { nonce: n, message };
}
function verify(wallet, n, sig) {
  const r = nonces.get(String(n)); nonces.delete(String(n));
  if (!r || r.exp < Date.now() || r.w !== String(wallet).toLowerCase()) throw fail("Sign-in expired. Try again.", 401);
  let who; try { who = ethers.verifyMessage(r.message, String(sig)).toLowerCase(); } catch { who = ""; }
  if (who !== r.w) throw fail("That signature is not from this wallet.", 401);
  const t = crypto.randomBytes(32).toString("hex"); sessions.set(hash(t), { w: who, exp: Date.now() + 30 * 864e5 }); saveSessions();
  return t;
}
// ---------- panel owners ----------
// ORION_OWNER_WALLETS (comma-separated) is the allowlist. Without it, the first wallet that signs in on the private panel
// address becomes the owner (kept in DATA/panel-owner.json) and every other wallet is refused.
const OWNER_FILE = path.join(DATA, "panel-owner.json");
const isW = (a) => /^0x[0-9a-f]{40}$/.test(a);
const envOwners = () => (process.env.ORION_OWNER_WALLETS || "").split(",").map((s) => s.trim().toLowerCase()).filter(isW);
const savedOwner = () => { try { const o = JSON.parse(fs.readFileSync(OWNER_FILE, "utf8")).wallet; return isW(o) ? o : null; } catch { return null; } };
const ownerList = () => { const e = envOwners(); if (e.length) return e; const s = savedOwner(); return s ? [s] : []; };
function panelOwner(wallet, keyOk) {
  if (!keyOk || !wallet) return false;
  const list = ownerList();
  if (list.length) return list.includes(wallet);
  const t = OWNER_FILE + ".tmp";   // first signed-in wallet with the key claims the panel, once
  fs.writeFileSync(t, JSON.stringify({ wallet, at: new Date().toISOString() }), { mode: 0o600 }); fs.renameSync(t, OWNER_FILE);
  console.log(`panel owner set to ${wallet} (first sign-in with the panel key)`);
  return true;
}
// the settler pays gas for every settlement: show its ETH in the panel and warn when it runs low
const SETTLER_MIN_ETH = ethers.parseEther(process.env.ORION_SETTLER_MIN_ETH || "0.0005");
let gasCache = { at: 0, v: null };
async function settlerGas() {
  if (!SETTLER) return null;
  if (Date.now() - gasCache.at < 60_000 && gasCache.v) return gasCache.v;
  try { const b = await token.provider.getBalance(SETTLER); gasCache = { at: Date.now(), v: { address: SETTLER, eth: ethers.formatEther(b), low: b < SETTLER_MIN_ETH } }; }
  catch { return { address: SETTLER, eth: null, low: null }; }
  return gasCache.v;
}
const tokenOf = (req) => (new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`).exec(req.headers.cookie || "") || [])[1];
const who = (req) => { const t = tokenOf(req), s = t && sessions.get(hash(t)); return s && s.exp > Date.now() ? s.w : null; };

// ---------- http ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" };
const send = (res, status, obj, headers = {}) => { res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers }); res.end(JSON.stringify(obj)); };
const SEC = { "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "x-frame-options": "DENY", "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()" };
// pages: inline scripts and styles are part of the single-file design; everything else is pinned to this origin, the fonts and the chain RPC
const CSP = ["default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:", "connect-src 'self' https://rpc.mainnet.chain.robinhood.com",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join("; ");
const PAGE = { ...SEC, "content-security-policy": CSP };
const NOT_FOUND = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not found · ORION</title><meta name="robots" content="noindex"><link rel="icon" href="/favicon.png">
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;1,300&family=Manrope:wght@400;500&family=JetBrains+Mono:wght@400&display=swap" rel="stylesheet">
<style>html,body{margin:0;height:100%;background:radial-gradient(60% 60% at 50% 40%,#121922 0%,#06080b 70%);color:#e9edf2;font:400 15px/1.6 Manrope,system-ui,sans-serif}
main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box}
img{width:120px;height:120px;border-radius:50%;filter:brightness(.55) saturate(.6) drop-shadow(0 20px 40px rgba(0,0,0,.9))}
.k{margin-top:30px;font:400 13px "JetBrains Mono",monospace;letter-spacing:.3em;color:#7d8794}
h1{margin:10px 0 0;font:300 clamp(44px,8vw,76px)/1 "Cormorant Garamond",serif}h1 em{color:#c9d1da}
p{color:#a3adb8;max-width:26em;margin:18px 0 0}a{display:inline-block;margin-top:28px;padding:12px 24px;border-radius:999px;background:linear-gradient(180deg,#f3f5f8,#b9c1cb);color:#0b0e12;font-weight:600;text-decoration:none}</style></head>
<body><main><img src="/logo.png" alt="" style="border-radius:0;filter:drop-shadow(0 20px 40px rgba(0,0,0,.9))"><div class="k">404</div><h1>Nothing in this <em>orbit</em></h1><p>Nothing lives at this address. The page may have moved, or the link was mistyped.</p><a href="/">Back to ORION</a></main></body></html>`;
const notFound = (res) => { res.writeHead(404, { "content-type": "text/html; charset=utf-8", ...PAGE }); res.end(NOT_FOUND); };
function file(res, p, extra = {}) {
  fs.readFile(p, (e, buf) => {
    if (e) return notFound(res);
    res.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream", "cache-control": "no-cache", ...SEC, ...extra }); res.end(buf);
  });
}
const body = (req) => new Promise((ok, no) => { let n = 0, d = ""; req.on("data", (c) => { n += c.length; if (n > 16_384) { no(fail("Body too large.", 413)); req.destroy(); } else d += c; }); req.on("end", () => { try { ok(d ? JSON.parse(d) : {}); } catch { no(fail("Body must be JSON.")); } }); });

// per-address request budget for the API
const hits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60_000).unref();
// behind nginx (loopback) the client is the right-most X-Forwarded-For entry: our nginx sets it to $client_ip, and a
// proxy that appends puts the address it saw last, while anything to its left came from the client and can be forged.
// (X-Real-IP is not trusted: our nginx does not set it, so a client could send its own.)
const ipOf = (req) => {
  const ra = req.socket.remoteAddress || "";
  if (!/^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(ra)) return ra;
  const xff = String(req.headers["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
  return xff[xff.length - 1] || ra;
};
const limited = (req) => { const k = ipOf(req), now = Date.now(); let h = hits.get(k); if (!h || h.reset < now) hits.set(k, (h = { n: 0, reset: now + 60_000 })); return ++h.n > 120; };

// dev only (PROXY_NODE=1): forward /v1 to the local node the way nginx does in production, client address in X-Forwarded-For
const NODE_LOCAL = new URL(process.env.ORION_NODE_LOCAL || "http://127.0.0.1:8787");
function proxyNode(req, res, url) {
  const up = http.request({ host: NODE_LOCAL.hostname, port: NODE_LOCAL.port, method: req.method, path: url.pathname + url.search,
    headers: { ...req.headers, host: NODE_LOCAL.host, "x-forwarded-for": ipOf(req) } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on("error", () => { if (!res.headersSent) send(res, 502, { error: "The node did not answer." }); else res.end(); });
  req.pipe(up);
}
const SITE_URL = process.env.SITE_URL || "https://orionagents.cloud";
const proof = createProof({ nodeUrl: NODE_LOCAL.origin, site: SITE_URL, vaultInfo, tokenConfig: () => token.config(), holderConfig: () => extras.holderConfig(),
  settler: SETTLER, github: GITHUB, npm: "orion-compute", usdg: USDG,
  chain: async (addr) => {   // the live vault, read from Robinhood Chain on every proof refresh
    const V = new ethers.Contract(addr, ["function node() view returns(address)", "function token() view returns(address)", "function admin() view returns(address)", "function totalBalance() view returns(uint256)", "function totalSettled() view returns(uint256)"], token.provider);
    const [code, node, tk, admin, tb, ts] = await Promise.all([token.provider.getCode(addr), V.node(), V.token(), V.admin(), V.totalBalance(), V.totalSettled()]);
    return { codeBytes: (code.length - 2) / 2, node, token: tk, admin, totalBalance: ethers.formatUnits(tb, 6), totalSettled: ethers.formatUnits(ts, 6) };
  } });
const LLMS = () => `# ORION

> Sandboxed, per-second compute for AI agents. Every run is sealed (no network), metered by the second and returned with an ed25519-signed receipt anyone can verify. Payments in USDG on Robinhood Chain; $ORION holders get free seconds.

${vaultInfo()?.vault ? `- [OrionVault (USDG, live, verified source) ${vaultInfo().vault}](https://robinhoodchain.blockscout.com/address/${vaultInfo().vault}?tab=contract)
` : ""}- [Proof: every claim with live evidence](${SITE_URL}/proof)
- [Proof as JSON](${SITE_URL}/proof.json)
- [Node info, sandbox limits](${SITE_URL}/v1/node)
- [Live stats and latest receipts](${SITE_URL}/v1/stats)
- [Playground: run code free](${SITE_URL}/play)
- [Verify a receipt](${SITE_URL}/scan)
- [Docs](${SITE_URL}/docs)
`;
const server = http.createServer(async (req, res) => {
  let url, p; try { url = new URL(req.url, "http://x"); p = decodeURIComponent(url.pathname); } catch { return notFound(res); }
  const k = `${req.method} ${p}`;
  try {
    // pages
    if (req.method === "GET" && (p === "/" || p === "/index.html" || /^\/(console|docs|scan|play|burns)(\/[\w-]+)?\/?$/.test(p))) { res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-cache", ...PAGE }); return res.end(page()); }
    if (req.method === "GET" && p === "/owner-" + token.panelKey()) return file(res, path.join(HERE, "panel.html"), { "x-robots-tag": "noindex", "content-security-policy": CSP });
    if (req.method === "GET" && p === "/wallet.js") return file(res, path.join(HERE, "wallet.js"));
    if (req.method === "GET" && p === "/favicon.png") return file(res, path.join(ROOT, "web", "assets", "favicon-64.png"));
    if (p.startsWith("/v1/") && process.env.PROXY_NODE === "1") return proxyNode(req, res, url);
    if (req.method === "GET" && p === "/logo.png") return file(res, path.join(ROOT, "web", "assets", "orion-logo.png"), { "cache-control": "public, max-age=86400" });
    if (req.method === "GET" && /^\/assets\/[\w.-]+\.(png|webp)$/.test(p)) return file(res, path.join(ROOT, "web", "assets", path.basename(p)), { "cache-control": url.searchParams.has("v") ? "public, max-age=31536000, immutable" : "public, max-age=86400" });
    if (req.method === "GET" && p === "/og.png") return file(res, path.join(ROOT, "web", "assets", "og.png"), { "cache-control": "public, max-age=86400" });
    if (req.method === "GET" && (p === "/apple-touch-icon.png" || p === "/favicon.ico")) return file(res, path.join(ROOT, "web", "assets", p === "/favicon.ico" ? "favicon-64.png" : "apple-touch-icon.png"));
    if (req.method === "GET" && (p === "/proof" || p === "/proof/")) { const h = await proof.html(); res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-cache", ...PAGE }); return res.end(h); }
    if (req.method === "GET" && p === "/proof.json") { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "access-control-allow-origin": "*", ...SEC }); return res.end(JSON.stringify(await proof.json(), null, 2)); }
    if (req.method === "GET" && p === "/llms.txt") { res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); return res.end(LLMS()); }
    if (req.method === "GET" && p === "/sitemap.xml") { res.writeHead(200, { "content-type": "application/xml" }); return res.end(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["/", "/proof", "/play", "/scan", "/docs", "/burns"].map((u) => `<url><loc>${SITE_URL}${u}</loc></url>`).join("")}</urlset>`); }
    if (req.method === "GET" && p === "/robots.txt") { res.writeHead(200, { "content-type": "text/plain" }); return res.end(`User-agent: *\nDisallow: /owner-\nSitemap: ${SITE_URL}/sitemap.xml\n`); }
    if (!p.startsWith("/api/")) return notFound(res);

    // api
    if (limited(req)) return send(res, 429, { error: "Too many requests. Slow down." });
    if (k === "GET /api/burns") return send(res, 200, await extras.burns().catch(() => ({ live: false, error: "The chain did not answer. Try again shortly." })));
    if (k === "GET /api/holder") return send(res, 200, extras.holderConfig());
    if (k === "GET /api/holder/tier") return send(res, 200, await extras.tier(url.searchParams.get("wallet")));
    if (k === "POST /api/holder/message") { const b = await body(req), ts = Date.now(); return send(res, 200, { ts, message: extras.holderMessage(String(b.account || "").toLowerCase(), String(b.wallet || "").toLowerCase(), ts) }); }
    if (k === "POST /api/holder/link") return send(res, 200, await extras.link(await body(req)));
    if (k === "GET /api/token") return send(res, 200, await token.publicView().catch(() => ({ live: false })));
    if (k === "POST /api/auth/nonce") return send(res, 200, nonce((await body(req)).wallet));
    if (k === "POST /api/auth/verify") { const b = await body(req), t = verify(b.wallet, b.nonce, b.signature); return send(res, 200, { ok: true }, { "set-cookie": `${COOKIE}=${t}; Path=/; Max-Age=${30 * 86400}; HttpOnly; SameSite=Strict${req.headers["x-forwarded-proto"] === "https" || process.env.SECURE_COOKIE === "1" ? "; Secure" : ""}` }); }
    if (k === "POST /api/auth/logout") { const t = tokenOf(req); if (t) { sessions.delete(hash(t)); saveSessions(); } return send(res, 200, { ok: true }, { "set-cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict` }); }
    if (k.startsWith("GET /api/panel/") || k.startsWith("POST /api/panel/")) {
      const w = who(req);
      if (!w && k === "GET /api/panel/me") return send(res, 200, { wallet: null });   // not signed in yet: the panel shows its gate
      if (!w) return send(res, 401, { error: "Sign in with your wallet first." });
      const b = req.method === "POST" ? await body(req) : {};
      // owner = the private panel address (key) AND a wallet on the owner allowlist (see panelOwner)
      const owner = panelOwner(w, String(req.headers["x-panel-key"] || "") === token.panelKey());
      if (k === "GET /api/panel/me") { const c = token.config(); return send(res, 200, { wallet: w, owner, claimable: false, ownersSet: ownerList().length > 0, chainId: token.chainId, ca: c.ca || null, symbol: c.symbol, route: c.route || null, practice: false, vault: vaultInfo(), settler: owner ? await settlerGas() : null }); }
      if (!owner) return send(res, 403, { error: "This wallet is not an owner of the panel." });
      if (k === "POST /api/panel/ca") return send(res, 200, await token.setCa(b.ca, w));
      if (k === "POST /api/panel/quote") return send(res, 200, await token.quote(b.usd, w));
      if (k === "POST /api/panel/devburn") return send(res, 200, await token.devBurnTx(w));
      if (k === "POST /api/panel/record") return send(res, 200, await token.recordBurn(b.hash));
      if (k === "GET /api/panel/vault-bytecode") {
        if (!SETTLER) return send(res, 503, { error: "The settler address is not set up on the server yet (settler.addr)." });
        const dailyCap = ethers.parseUnits(VAULT_CAP, 6).toString();
        // some wallets (OKX on Robinhood Chain) fail their own gas estimate for a contract creation: estimate here, +25%
        let gas = null;
        try {
          const tr = (url.searchParams.get("treasury") || w).toLowerCase(), bb = (url.searchParams.get("buyback") || w).toLowerCase();
          if (/^0x[0-9a-f]{40}$/.test(tr) && /^0x[0-9a-f]{40}$/.test(bb)) {
            const data = new ethers.ContractFactory(ART.abi, ART.bytecode).interface.encodeDeploy([USDG, w, SETTLER, tr, bb, VAULT_BPS, dailyCap]);
            const est = await token.provider.estimateGas({ from: w, data: ART.bytecode + data.slice(2) });
            gas = "0x" + (est * 125n / 100n).toString(16);
          }
        } catch (e) { console.error("vault gas estimate:", e.shortMessage || e.message); }
        return send(res, 200, { bytecode: ART.bytecode, token: USDG, node: SETTLER, treasuryBps: VAULT_BPS, dailyCap, dailyCapUsd: VAULT_CAP, gas });
      }
      if (k === "POST /api/panel/vault") return send(res, 200, await saveVault(b.hash));
      return send(res, 404, { error: "Not found." });
    }
    return send(res, 404, { error: "Not found." });
  } catch (e) {
    if (!e.status) console.error(e);
    return send(res, e.status || 500, { error: e.status ? e.message : "Server error." });
  }
});
server.listen(PORT, HOST, () => console.log(`orion site on http://${HOST}:${PORT} · panel /owner-<key> (key in ${path.join(DATA, "token", "panel.json")})`));
