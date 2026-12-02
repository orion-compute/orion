// Builds web/index.html from the ORION design (orion.template.html) with the live engine wired in:
// the template's visual code (stars, hero, router, story, WebGL, rail, boot) is kept; every simulated data part is
// replaced by live.part.js + app.part.js (real node, real vault, real receipts, real burns).
//   node web/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let html = readFileSync(join(here, "orion.template.html"), "utf8");
const live = readFileSync(join(here, "live.part.js"), "utf8");
const app = readFileSync(join(here, "app.part.js"), "utf8");
const [appMain, appTiers] = app.split("/* ---------- holder tiers ---------- */");

// ---- the script ----
const a = html.lastIndexOf("<script>\n{"), b = html.lastIndexOf("</script>");
if (a < 0 || b < a) throw new Error("template script not found");
const src = html.slice(a + "<script>\n".length, b);
const sec = (from, to) => { const i = src.indexOf(from), j = to ? src.indexOf(to) : src.length; if (i < 0 || j < 0) throw new Error("section " + from); return src.slice(i, j); };
const helpers = sec("{\nconst $=", "/* ---------- signing ---------- */").replace(/^\{\n/, "");
const terminal = sec("/* sandbox terminal */", "/* ---------- calculator ---------- */")
  .replace("$ npx [name] run agent.js --budget 10s", "$ npx " + "orion-compute run --cloud -- node agent.js")
  .replace("› sandbox sealed · net=none · mem=[N]MB · fs=ro", "› sandbox sealed · net=none · fs=ro · budget 10 s")
  .replace("✓ 4.218 s metered · receipt rcpt_9f2c1a signed", "✓ 5 s metered · receipt signed (ed25519)");
let visual = sec("/* ---------- router with chrome-star warp ---------- */", "/* ---------- holder tiers ---------- */");
const docs = "/* ---------- docs ---------- */\nconst DSEC=$$('#v-docs .dsec[data-t]');\n$('#dtoc').innerHTML=DSEC.map((x,i)=>'<button data-i=\"'+i+'\">'+x.dataset.t+'</button>').join('');\n$('#dtoc').addEventListener('click',e=>{const b=e.target.closest('button');if(b)DSEC[+b.dataset.i].scrollIntoView({behavior:RM?'auto':'smooth'})});\naddEventListener('scroll',()=>{if(cur!=='docs')return;let k=0;DSEC.forEach((x,i)=>{if(x.getBoundingClientRect().top<innerHeight*.35)k=i});$$('#dtoc button').forEach((b,i)=>b.classList.toggle('on',i===k))},{passive:true});\n";
let boot = sec("/* ---------- boot ---------- */");
boot = boot.replace(/\n\}\s*$/, "\n");
const must = (s, from, to) => { if (!s.includes(from)) throw new Error("patch: " + from.slice(0, 50)); return s.split(from).join(to); };
// router: real views
visual = must(visual, "if(v==='console')renderConsole();if(v==='burns')renderBurns();", "if(v==='console')renderConsole();if(v==='burns')renderBurns();if(v==='play')setTrial();");
visual = must(visual, "if(v==='scan'){const r=pending||S.receipts[0];if(r)$('#sc-in').value=JSON.stringify(r,null,2);pending=null}", "if(v==='scan'&&pendingId){loadIntoScan(pendingId);pendingId=null}");
// story is an illustration of one run: price it with the real rate and split
visual = must(visual, "$('#sv-bal').textContent=fmt(124.5-cost*pl,6)+' USDG'", "$('#sv-bal').textContent=fmt(10-cost*pl,6)+' USDG'");
visual = must(visual, "$('#sv-tr').style.width=(bp*50)+'%';$('#sv-bb').style.width=(bp*50)+'%';$('#sv-burn').textContent=Math.round(bp*cost*.5*1000*1000).toLocaleString()",
  "$('#sv-tr').style.width=(bp*TP)+'%';$('#sv-bb').style.width=(bp*BP)+'%';$('#sv-burn').textContent=fmt(bp*cost*BP/100,6)+' USDG'");
boot = must(boot, "const boot=$('#boot'),stg=$('#bstage'),lg=$('#blogo'),keyP=initKey();", "const boot=$('#boot'),stg=$('#bstage'),lg=$('#blogo'),keyP=loadKey().catch(()=>{ED_OK=false});");
boot = must(boot, " for(let i=0;i<4;i++)await heroRun();setInterval(()=>{if(!document.hidden)heroRun()},RM?6000:2400)})();",
  " poll();setInterval(()=>{if(!document.hidden&&cur==='home')poll()},4000);renderBurnsQuiet()})();\napi(CFG.node+'/v1/node').then(n=>{NODE=n;renderAddrs()}).catch(()=>renderAddrs());renderAddrs();\n// path URLs (/play, /scan/0x…) open the matching view\n{const m=/^\\/(console|scan|burns|play|docs)(?:\\/(0x[0-9a-f]{64}))?\\/?$/i.exec(location.pathname);if(m){if(m[2])pendingId=m[2].toLowerCase();history.replaceState(null,'','/#'+m[1].toLowerCase())}}\nasync function renderBurnsQuiet(){try{const b=await api('/api/burns');if(b.live){S.burned=Math.round(b.burned||0);paintStats(S.stats)}}catch{}}");
const script = `<script type="module">\nimport { getWallet, pickAccount, forgetWallet } from "/wallet.js";\n${helpers}\n${live}\n${terminal}\n${appMain}\n${visual}\n/* ---------- holder tiers ---------- */${appTiers}\n${docs}\n${boot}\n</script>`;
html = html.slice(0, a) + script + html.slice(b + "</script>".length);

// ---- the page text: no sample data, no placeholders ----
const T = [
  ["<title>ORION — Sandboxed compute for AI agents", "<title>ORION · Sandboxed compute for AI agents"],
  ['npx [name]<button data-copy="npx [name]"', 'npx orion-compute<button data-copy="npx orion-compute"'],
  ['<button data-copy="npx [name]" class="btn"><svg class="i"><use href="#i-copy"/></svg>npx [name]</button>', '<button data-copy="npx orion-compute" class="btn"><svg class="i"><use href="#i-copy"/></svg>npx orion-compute</button>'],
  ["Each run is sealed with no network, billed per second, and returned with an ed25519 receipt anyone can verify. You pay from a USDG vault only you can empty.", "Each run is sealed with no network, billed per second, and returned with an ed25519 receipt anyone can verify. You pay from a USDG vault only you can refund. Agents can schedule themselves and keep working while you sleep."],
  ["<span>Deposits, pulls and refunds settle on Robinhood Chain.</span>", "<span>Deposits, settlements and refunds happen on Robinhood Chain.</span>"],
  ['<div><small>Vault</small><b id="sk-bal">124.50</b><i>USDG · refundable</i></div><div><small>Free seconds left</small><b id="sk-free">88</b><i>of 300 today</i></div><div><small>Runs today</small><b id="sk-runs">0</b><i>all receipted</i></div><div><small>Burned</small><b id="sk-burn">418,230</b><i>$[TICKER]</i></div>',
   '<div><small>Deposited</small><b id="sk-bal">0</b><i>USDG · refundable</i></div><div><small>Holders linked</small><b id="sk-free">0</b><i>free seconds daily</i></div><div><small>Runs today</small><b id="sk-runs">0</b><i>all receipted</i></div><div><small>Burned</small><b id="sk-burn">0</b><i>$ORION</i></div>'],
  ['<div class="sh-node"><span class="dot"></span>node-01 · healthy</div>', '<div class="sh-node"><span class="dot"></span>live node</div>'],
  ['<span class="mute">node-01 /</span>&nbsp;Overview', '<span class="mute">ORION /</span>&nbsp;Overview'],
  ['<h5>Sandboxes <span class="mute">last 120 runs</span></h5>', '<h5>Sandboxes <span class="mute">latest runs</span></h5>'],
  ['<p class="note" style="text-align:center;margin-top:18px">Demo data generated in the page. Signatures are real ed25519 from a demo key.</p>', '<p class="note" style="text-align:center;margin-top:18px">Live from the node: every run here is real, and its receipt verifies on /scan.</p>'],
  ['<span class="chip">mem ≤ [N] MB</span>', '<span class="chip">memory cap</span>'],
  ['<p>The vault pays only what the signed receipt says, under a rate limit. Your unused balance stays refundable.</p>', '<p>The node settles only compute that ran, capped per account per day. Your unused balance stays refundable.</p>'],
  ['<span>pulled by node · signed amount only</span>', '<span>settled by the node · compute that ran</span>'],
  ['<div class="lbl"><span>treasury [50]%</span><span>buyback & burn [50]%</span></div><div style="text-align:center;margin-top:6px"><span class="huge chr" id="sv-burn" style="font-size:clamp(28px,4vw,44px)">0</span><div class="note">$[TICKER] burned from this run (sample)</div>',
   '<div class="lbl"><span>treasury 30%</span><span>buyback & burn 70%</span></div><div style="text-align:center;margin-top:6px"><span class="huge chr" id="sv-burn" style="font-size:clamp(28px,4vw,44px)">0</span><div class="note">to the buyback & burn from this example run</div>'],
  ["<dt>paid_by</dt><dd data-s=\"3\">vault · after free seconds</dd><dt>burn_tx</dt><dd data-s=\"4\" id=\"rf-burn\"></dd>", "<dt>paid_by</dt><dd data-s=\"3\">free seconds, then vault</dd><dt>settle_tx</dt><dd data-s=\"4\" id=\"rf-burn\"></dd>"],
  ['<b id="bvb" class="chr">124.50</b>', '<b id="bvb" class="chr">0.00</b>'],
  ["<h3>Vault</h3><p>USDG per wallet. The node pulls only receipt-backed amounts, under a rate limit.</p>", "<h3>Vault</h3><p>USDG per account, refundable by you. The node settles only compute that ran, capped per day.</p>"],
  ['<div class="hc"><b id="bhv">0</b><small>of 300 free s</small></div>', '<div class="hc"><b id="bhv">0</b><small>holders linked</small></div>'],
  ["<p>$[TICKER] balance read on chain. Free seconds by tier, spent before the vault.</p>", "<p>$ORION balance read on chain. Link once; free seconds by tier every day, spent before the vault.</p>"],
  ['<div class="lbl"><span>treasury [50]%</span><span>buyback &amp; burn [50]%</span></div><div class="burnc"><svg class="i"><use href="#i-flame"/></svg><b id="bburn" class="chr">418,230</b><small>$[TICKER] burned</small></div>',
   '<div class="lbl"><span>treasury 30%</span><span>buyback &amp; burn 70%</span></div><div class="burnc"><svg class="i"><use href="#i-flame"/></svg><b id="bburn" class="chr">0</b><small>$ORION burned</small></div>'],
  ['<div class="split" style="height:12px;width:100%"><i style="background:#c9ced6;width:50%"></i><i style="background:var(--ice);width:50%"></i></div>', '<div class="split" style="height:12px;width:100%"><i style="background:#c9ced6;width:30%"></i><i style="background:var(--ice);width:70%"></i></div>'],
  ['<p class="note">Rate and tiers are placeholders until the fee schedule is final.</p>', '<p class="note">Rate and tiers come from the live node and site.</p>'],
  ['<span class="tag">demo · reads a sample balance</span>', '<span class="tag">reads Robinhood Chain</span>'],
  ['<tr><td>Who can move it</td><td>The provider</td><td class="o">Only receipt-backed pulls, rate-limited</td></tr>', '<tr><td>Who can move it</td><td>The provider</td><td class="o">Only settlements for compute that ran, capped daily</td></tr>'],
  ['<tr><td>Where fees go</td><td>Revenue</td><td class="o">Treasury plus public buyback &amp; burn</td></tr>', '<tr><td>Where fees go</td><td>Revenue</td><td class="o">30% treasury, 70% public buyback &amp; burn</td></tr><tr><td>Agents on a schedule</td><td>Cron jobs on your own server</td><td class="o">Scheduled runs on the node, each receipted, auto-stop at a daily cap</td></tr>'],
  ["<p class=\"a\">No. The vault has no owner withdraw function for user funds. The node can only pull amounts backed by signed receipts, under a rate limit, and you can refund your unused balance yourself at any time.</p>", "<p class=\"a\">No. The vault has no owner withdraw function. The node can only settle compute that ran, capped per account per day, and you can refund your unused balance yourself at any time. A new node address only takes effect after a 2-day delay, so you can leave first.</p>"],
  ["<details><summary>What stops a node from overbilling?</summary><p class=\"a\">Each pull must match a receipt signed by the node key, carrying duration, cost and input/output hashes. Receipts are public and verifiable on /scan; a changed field fails the signature check.</p></details>", "<details><summary>What stops a node from overbilling?</summary><p class=\"a\">Every run has a receipt signed by the node key with its seconds, price and an output hash, public and verifiable on /scan. Settlements are capped per account per day by the contract, and your balance on chain is always readable.</p></details>"],
  ["<p class=\"a\">Your $[TICKER] balance is read on chain. Each tier gets free seconds per day, used automatically before your vault balance, with a daily cap.</p>", "<p class=\"a\">Link your wallet to your ORION account once (a free signature). Every UTC day your $ORION balance is read on chain and your tier's free seconds are added automatically, used before your vault balance.</p>"],
  ["<details><summary>Where do usage fees go?</summary><p class=\"a\">They split between the treasury and a buyback that burns $[TICKER]. Every burn is listed on /burns with its transaction.</p></details>", "<details><summary>Where do usage fees go?</summary><p class=\"a\">The vault splits every settlement on the spot: 30% to the treasury, 70% to the buyback wallet that buys and burns $ORION. Every burn is listed on /burns with its transaction.</p></details><details><summary>Can my agent run while I'm away?</summary><p class=\"a\">Yes. Schedule a command every N minutes or until a set time from the console, the CLI or MCP. Each run is a normal sealed session with its own receipt, and the schedule stops itself at its daily cap or an empty balance.</p></details>"],
  ['<span class="tag live ok"><span class="dot"></span>node-01 online</span>', '<span class="tag live ok"><span class="dot"></span>live node</span>'],
  ['<div class="win kpi"><small>Spent today / daily cap</small>', '<div class="win kpi"><small>Schedules spent today / cap</small>'],
  ["<div class=\"win\"><div class=\"wb\"><span class=\"t\">Vault · 0x[VAULT]</span></div>", "<div class=\"win\"><div class=\"wb\"><span class=\"t\">Vault · USDG on Robinhood Chain</span></div>"],
  ["<dl class=\"kv\"><dt>Node can pull</dt><dd>signed receipts only · ≤ [N]/min</dd><dt>Owner withdraw</dt><dd>none for user funds</dd></dl>", "<dl class=\"kv\"><dt>Node can settle</dt><dd>compute that ran · capped per day</dd><dt>Owner withdraw</dt><dd>none</dd><dt>Refund</dt><dd>request, wait 10 min, complete</dd></dl>\n   <div class=\"win\" id=\"h-link\" style=\"margin-top:14px;padding:14px\"><b>Holder seconds</b><p class=\"note\">Link this wallet to account <span id=\"h-acct\" class=\"mono\"></span> once. Free seconds by tier, every UTC day.</p><div class=\"row\"><button id=\"h-go\">Link wallet</button></div><p class=\"msg\" id=\"h-msg\" aria-live=\"polite\"></p></div>"],
  ['<div><label for="s-cap">Daily cap, USDG</label><input id="s-cap" required value="2.00" inputmode="decimal"></div>',
   '<div><label for="s-cap">Daily cap, USDG</label><input id="s-cap" required value="0.50" inputmode="decimal"></div>\n    <div><label for="s-worker">Worker</label><select id="s-worker"><option value="python">python</option><option value="node">node</option><option value="shell">shell</option></select></div>\n    <div style="grid-column:1/-1"><label for="s-cmd">Command</label><input id="s-cmd" required placeholder="python3 -c &quot;print(\'tick\')&quot;" spellcheck="false" autocomplete="off"></div>'],
  ['<button class="pri" type="submit">Add schedule</button>\n   </form>', '<button class="pri" type="submit">Add schedule</button>\n   </form>\n   <p class="msg" id="s-msg" aria-live="polite"></p>'],
  ['<th>Receipt</th><th>Source</th><th class="n">Duration</th><th class="n">Cost</th><th>Paid by</th><th>Input → output</th><th>Signature</th><th></th>', '<th>Session</th><th>Source</th><th class="n">Seconds</th><th class="n">Paid</th><th>Status</th><th>Closed</th><th></th><th></th>'],
  ['<p class="note" style="margin-top:14px">Sample account data, generated in the page. Receipts are signed for real in your browser with a demo node key.</p>', '<p class="note" style="margin-top:14px">Your account is an ed25519 key kept in this browser (the same scheme as the CLI). Back it up from the CLI side with <code>npx orion-compute whoami</code> if you want one account everywhere.</p>'],
  ["Paste a receipt. Orion checks the node's ed25519 signature over its fields. Change one character and it fails.", "Paste a receipt or a session id. ORION checks the node's ed25519 signature over the receipt's canonical JSON. Change one character and it fails."],
  ['<button id="sc-tamper">Tamper: change cost</button>', '<button id="sc-tamper">Tamper: change the price</button>'],
  ['<dt>Node public key</dt><dd class="mono" id="sc-pk" style="white-space:normal;overflow-wrap:anywhere">…</dd><dt>Algorithm</dt><dd id="sc-alg" style="white-space:normal"></dd>', '<dt>Algorithm</dt><dd style="white-space:normal">ed25519 over canonical JSON (keys sorted)</dd><dt>Offline</dt><dd style="white-space:normal">npx orion-compute verify &lt;id&gt;</dd>'],
  ["Usage fees split between the treasury and a buyback that burns $[TICKER]. Each row links to its transaction.", "Usage fees split 30% to the treasury and 70% to a buyback that burns $ORION. Each row is read from the chain and links to its transaction."],
  ['<div class="win kpi"><small>Total burned, $[TICKER]</small>', '<div class="win kpi"><small>Total burned, $ORION</small>'],
  ['<div class="win kpi"><small>USDG spent on buyback</small>', '<div class="win kpi"><small>Fees to buyback, USDG</small>'],
  ['<th>Tx</th><th>When</th><th class="n">Fees in, USDG</th><th class="n">Treasury</th><th class="n">Buyback</th><th class="n">$[TICKER] burned</th>', '<th>Tx</th><th>When</th><th>Kind</th><th class="n">Spent</th><th class="n">Supply</th><th class="n">$ORION burned</th>'],
  ['<p class="note" style="margin-top:14px">Sample rows. Replace with the burn contract\'s event log after launch.</p>', ''],
  ['<div class="wb"><span class="t">agent.js</span></div>', '<div class="wb"><span class="t">agent.mjs · node</span></div>'],
  ['<div class="wb"><span class="t">Sandbox · node-01</span></div>', '<div class="wb"><span class="t">Sandbox · live node</span></div>'],
  ['<input id="p-budget" type="number" min="1" max="30" value="5">', '<input id="p-budget" type="number" min="2" max="30" value="5">'],
  ['<p class="note" style="margin-top:18px">Draft v0.1. Values in brackets are placeholders until launch.</p>', '<p class="note" style="margin-top:18px">v0.1 · matches the live node and the OrionVault contract.</p>'],
];
for (const [x, y] of T) html = must(html, x, y);
html = html.replace(/<section class="dsec" id="d-quick"[\s\S]*?<section class="dsec" id="d-addr"/, () => readFileSync(join(here, "docs.part.html"), "utf8") + '\n  <section class="dsec" id="d-addr"');
html = must(html, '<a href="https://explorer.example/address/0x[VAULT]">Vault contract</a>', '<a href="#docs" data-vault-link>Vault contract</a>');
html = must(html, '<a href="https://www.npmjs.com/package/[name]">npm · [name]</a><a href="https://github.com/[org]/[repo]">GitHub</a><a href="https://x.com/[handle]">X · @[handle]</a>', '<a href="https://www.npmjs.com/package/orion-compute" target="_blank" rel="noopener">npm · orion-compute</a><a href="__GITHUB__" target="_blank" rel="noopener">GitHub</a><a href="__XURL__" target="_blank" rel="noopener">X · __XHANDLE__</a>');
html = must(html, "<span>© 2026 ORION. $[TICKER] is a utility token, not an investment.</span>\n <span>Template: replace [name], $[TICKER], [handle] and every [addr] before launch.</span>", "<span>© 2026 ORION. $ORION is a utility token for access to ORION compute, not an investment.</span>");
html = html.split("$[TICKER]").join("$ORION");
// long values wrap instead of running into their label (phones, and the real addresses/hashes)
html = must(html, "</style>\n<script>new MutationObserver", ".kv{grid-template-columns:minmax(min-content,auto) minmax(0,1fr)}.kv dd{white-space:normal;overflow-wrap:anywhere}\n</style>\n<script>new MutationObserver");
html = must(html, "</head>", '<script>window.ORION_CFG=/*__CFG__*/null;</script>\n<meta name="description" content="Sandboxed, per-second compute for AI agents. Signed receipts, scheduled agents, a non-custodial USDG vault on Robinhood Chain.">\n<link rel="icon" href="/favicon.png">\n</head>');
const left = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").match(/\[(name|TICKER|handle|cap|at|VAULT|repo|rate|org|open|id|cTier|addr|TREASURY|TOKEN_CA|NODE_PUBKEY|FEE|N|T|X|Y|Z|50)\]/g);
if (left) throw new Error("placeholders left: " + [...new Set(left)].join(" "));
writeFileSync(join(here, "index.html"), html);
console.log("built web/index.html", html.length, "bytes");
