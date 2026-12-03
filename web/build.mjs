// Builds web/index.html from the ORION design (orion.template.html) with the live engine wired in:
// the template's visual code (stars, hero, router, story, WebGL, rail, boot) is kept; every simulated data part is
// replaced by live.part.js + app.part.js (real node, real vault, real receipts, real burns).
//   node web/build.mjs
// Launch switches (default off): set to 1 and rebuild once the public thing exists, nothing else to change.
//   ORION_GITHUB_LIVE=1  github.com/orion-compute/orion is public: navbar icon, hero button, vault source, docs and footer links
//   ORION_NPM_LIVE=1     `orion-compute` is on npm: navbar icon, copy-to-run buttons for npx, footer link
//   e.g.  ORION_GITHUB_LIVE=1 ORION_NPM_LIVE=1 node web/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GH_LIVE = process.env.ORION_GITHUB_LIVE === "1", NPM_LIVE = process.env.ORION_NPM_LIVE === "1";
const SITE = "https://orionagents.cloud";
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
// story: the latest real receipt from the node (no made-up ids, hashes or tx); only when the node has no runs yet
// does it fall back to a clearly labelled example
visual = must(visual, "async function primeStory(){storyR={id:'rcpt_'+rnd(6),ms:6420,in:await sha('agent input'),out:await sha('agent output'),sig:rnd(64),burn:'0x'+rnd(32)};\n $('#rwt').textContent=storyR.id+' · node-01';$('#rf-id').textContent=storyR.id;$('#rf-in').textContent=short(storyR.in);$('#rf-out').textContent=short(storyR.out);$('#rf-burn').textContent=short(storyR.burn)}",
  "async function primeStory(){let r=null,x=null;try{const s=await api(CFG.node+'/v1/stats');x=(s.recent||[])[0];if(x)r=await api(CFG.node+x.receipt)}catch{}\n" +
  " const hx=s=>String(s||'').replace(/^sha256:/,''),sx=b=>Array.from(unb64(b),v=>v.toString(16).padStart(2,'0')).join('');\n" +
  " if(r){storyR={paid:parseFloat(r.paid),trial:!!x.free,id:r.session,ms:Math.max(1,r.seconds)*1000,in:hx(r.execs&&r.execs[0]&&r.execs[0].sha256),out:hx(r.output),sig:sx(r.sig)};$('#rwt').textContent='latest real receipt · '+short(r.session);$('#rf-id').innerHTML='<a href=\"/scan/'+r.session+'\">'+short(r.session)+'</a>'}\n" +
  " else{storyR={id:'example',ms:6420,in:await sha('agent input'),out:await sha('agent output'),sig:rnd(64)};$('#rwt').textContent='example run · no runs on the node yet';$('#rf-id').textContent='example'}\n" +
  " $('#rf-in').textContent=short(storyR.in);$('#rf-out').textContent=short(storyR.out);$('#rf-burn').textContent=CFG.vault?'on chain, in the next settlement':'none yet: the vault opens at launch'}");
visual = must(visual, " const fr=Math.min(ms/1000,3);$('#sv-free').textContent=fmt(fr,2)+' s from holder free seconds · '+fmt(Math.max(0,ms/1000-3),2)+' s billed';\n $('#rf-ms').textContent=ms;const cost=Math.max(0,ms/1000-3)*RATE;$('#rf-cost').textContent=cost.toFixed(6);",
  " const secs=Math.ceil(ms/1000),cost=storyR.paid!=null?storyR.paid*Math.min(1,ms/storyR.ms):secs*RATE;$('#sv-free').textContent=fmt(secs,0)+' s × '+RATE+' USDG'+(storyR.trial?' · paid from trial seconds':'');\n $('#rf-ms').textContent=secs;$('#rf-cost').textContent=cost.toFixed(6)+' USDG';");
const STORY_T=[['<span class="t" id="rwt">rcpt_— · node-01</span>', '<span class="t" id="rwt">latest receipt</span>'],["<dt>id</dt><dd data-s=\"0\" id=\"rf-id\"></dd><dt>duration_ms</dt><dd data-s=\"1\" id=\"rf-ms\"></dd><dt>cost_usdg</dt><dd data-s=\"1\" id=\"rf-cost\"></dd>", "<dt>session</dt><dd data-s=\"0\" id=\"rf-id\"></dd><dt>seconds</dt><dd data-s=\"1\" id=\"rf-ms\"></dd><dt>paid</dt><dd data-s=\"1\" id=\"rf-cost\"></dd>"],
  ["<dt>input_hash</dt><dd data-s=\"2\" id=\"rf-in\"></dd><dt>output_hash</dt><dd data-s=\"2\" id=\"rf-out\"></dd><dt>signature</dt>", "<dt>execs[0].sha256</dt><dd data-s=\"2\" id=\"rf-in\"></dd><dt>output</dt><dd data-s=\"2\" id=\"rf-out\"></dd><dt>sig</dt>"]];
// story is an illustration of one run: price it with the real rate and split
visual = must(visual, "$('#sv-bal').textContent=fmt(124.5-cost*pl,6)+' USDG'", "$('#sv-bal').textContent=fmt(10-cost*pl,6)+' USDG'");
visual = must(visual, "$('#sv-tr').style.width=(bp*50)+'%';$('#sv-bb').style.width=(bp*50)+'%';$('#sv-burn').textContent=Math.round(bp*cost*.5*1000*1000).toLocaleString()",
  "$('#sv-tr').style.width=(bp*TP)+'%';$('#sv-bb').style.width=(bp*BP)+'%';$('#sv-burn').textContent=fmt(bp*cost*BP/100,6)+' USDG'");
boot = must(boot, "const boot=$('#boot'),stg=$('#bstage'),lg=$('#blogo'),keyP=initKey();", "const boot=$('#boot'),stg=$('#bstage'),lg=$('#blogo'),keyP=loadKey().catch(()=>{ED_OK=false});");
boot = must(boot, " for(let i=0;i<4;i++)await heroRun();setInterval(()=>{if(!document.hidden)heroRun()},RM?6000:2400)})();",
  " poll();setInterval(()=>{if(!document.hidden&&cur==='home')poll()},4000);renderBurnsQuiet()})();\napi(CFG.node+'/v1/node').then(n=>{NODE=n;renderAddrs()}).catch(()=>renderAddrs());renderAddrs();\n// path URLs (/play, /scan/0x…) open the matching view\n{const m=/^\\/(console|scan|burns|play|docs)(?:\\/(0x[0-9a-f]{64}))?\\/?$/i.exec(location.pathname);if(m){if(m[2])pendingId=m[2].toLowerCase();history.replaceState(null,'','/#'+m[1].toLowerCase())}}\nasync function renderBurnsQuiet(){try{const b=await api('/api/burns');if(b.live){S.burned=Math.round(b.burned||0);paintStats(S.stats)}}catch{}}");
// intro: under 0.8 s, first visit of the browser session only, never with reduced motion (the head script hides #boot early)
{
  const i = boot.indexOf(" if(!RM){\n"), j = boot.indexOf(" boot.remove();");
  if (i < 0 || j < i) throw new Error("patch: boot intro");
  boot = boot.slice(0, i) + ` let quick=RM;try{quick=quick||sessionStorage.getItem('orion-boot')==='1';sessionStorage.setItem('orion-boot','1')}catch{}
 if(!quick){
  A($('#sk1'),[{opacity:0,transform:'rotate(-34deg) scaleX(0)'},{opacity:1,transform:'rotate(-34deg) scaleX(1)',offset:.45},{opacity:0,transform:'rotate(-34deg) scaleX(1.1)'}],{duration:420});
  A($('#sk2'),[{opacity:0,transform:'rotate(56deg) scaleX(0)'},{opacity:.8,transform:'rotate(56deg) scaleX(.8)',offset:.45},{opacity:0,transform:'rotate(56deg) scaleX(.9)'}],{duration:420,delay:40});
  A($('#gc'),[{opacity:0,transform:'scale(0) rotate(0)'},{opacity:1,transform:'scale(3.2) rotate(45deg)',offset:.35},{opacity:0,transform:'scale(.4) rotate(90deg)'}],{duration:420,delay:20});
  A(lg,[{opacity:0,transform:'scale(.82) rotate(-10deg)',filter:'blur(10px) brightness(2)'},{opacity:1,transform:'none',filter:'blur(0) brightness(1)'}],{duration:360});
  A($('.bring ellipse'),[{strokeDashoffset:420},{strokeDashoffset:0}],{duration:400,delay:40});
  A($('.shine'),[{backgroundPosition:'120% 0'},{backgroundPosition:'-20% 0'}],{duration:340,delay:120,easing:'cubic-bezier(.5,0,.3,1)'});
  A($('#bw'),[{opacity:0,letterSpacing:'.6em',filter:'blur(4px)'},{opacity:1,letterSpacing:'.32em',filter:'blur(0)'}],{duration:320,delay:80});
  A($('#bsub'),[{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:260,delay:150});
 }
 const bt0=performance.now();await keyP;route();if(!quick){const r=260-(performance.now()-bt0);if(r>0)await new Promise(f=>setTimeout(f,r))}
 const nav=$('#logo0'),tr=nav.getBoundingClientRect(),sr=stg.getBoundingClientRect();
 if(!quick&&tr.width){nav.style.visibility='hidden';
  A($('#bw'),[{opacity:1},{opacity:0,transform:'translateY(-8px)'}],{duration:160});A($('#bsub'),[{opacity:1},{opacity:0}],{duration:140});A($('.bring'),[{opacity:1},{opacity:0}],{duration:180});
  boot.animate([{backgroundColor:'rgba(0,0,0,1)'},{backgroundColor:'rgba(0,0,0,0)'}],{duration:300,fill:'forwards'});
  boot.style.background='transparent';boot.style.backgroundColor='#000';
  const k=tr.width/sr.width;
  await A(stg,[{transform:'none'},{transform:'translate('+(tr.left-sr.left)+'px,'+(tr.top-sr.top)+'px) scale('+k+') rotate(360deg)'}],{duration:250,easing:'cubic-bezier(.7,0,.2,1)'}).finished;
  nav.style.visibility='';nav.animate([{filter:'brightness(3) drop-shadow(0 0 10px #9fdcff)'},{filter:'none'}],{duration:400})}
` + boot.slice(j);
}
// pre-launch honesty + mobile menu
const extra = `/* ---------- launch state ---------- */
if(CFG.vault){$('#hero-vault').textContent='Then';$('#hpill-t').textContent='Live on Robinhood Chain · settled in USDG';$('#spec-vault').textContent='Owner withdraw paths for your deposit in the vault contract. The node can only charge metered usage, capped per account per day.'}
$$('[data-cap]').forEach(e=>e.textContent=String(Number(CFG.dailyCap)||5));
/* ---------- mobile menu ---------- */
{const nb=$('nav.top'),mb=$('#mbtn');const set=o=>{nb.classList.toggle('open',o);mb.setAttribute('aria-expanded',String(o))};
 mb.addEventListener('click',e=>{e.stopPropagation();set(!nb.classList.contains('open'))});
 $('#links').addEventListener('click',e=>{if(e.target.closest('a'))set(false)});
 addEventListener('hashchange',()=>set(false));document.addEventListener('click',e=>{if(!e.target.closest('nav.top'))set(false)});
 addEventListener('keydown',e=>{if(e.key==='Escape')set(false)})}
`;
const script = `<script type="module">\nimport { getWallet, pickAccount, forgetWallet } from "/wallet.js";\nconst NPM_LIVE=${NPM_LIVE},GH_LIVE=${GH_LIVE};\n${helpers}\n${live}\n${terminal}\n${appMain}\n${visual}\n/* ---------- holder tiers ---------- */${appTiers}\n${docs}\n${extra}\n${boot}\n</script>`;
html = html.slice(0, a) + script + html.slice(b + "</script>".length);

// ---- the page text: no sample data, no placeholders ----
const T = [
  ["<title>ORION — Sandboxed compute for AI agents", "<title>ORION · Sandboxed compute for AI agents"],
  ['npx [name]<button data-copy="npx [name]"', 'npx orion-compute<button data-copy="npx orion-compute"'],
  ['<button data-copy="npx [name]" class="btn"><svg class="i"><use href="#i-copy"/></svg>npx [name]</button>', '<button data-copy="npx orion-compute" class="btn"><svg class="i"><use href="#i-copy"/></svg>npx orion-compute</button>'],
  ["Each run is sealed with no network, billed per second, and returned with an ed25519 receipt anyone can verify. You pay from a USDG vault only you can empty.", "Each run is sealed with no network, billed per second, and returned with an ed25519 receipt anyone can verify. Trial seconds run live today, no wallet needed. <span id=\"hero-vault\">From launch</span> you pay from a USDG vault: the owner can't withdraw your deposit, the node can only charge metered usage (max <span data-cap>5</span> USDG per account per day), and you can refund any time (10 min delay). Agents can schedule themselves and keep working while you sleep."],
  ['<span class="tag live ice in" style="width:max-content"><span class="dot"></span>Live on Robinhood Chain · settled in USDG</span>', '<span class="tag live ice in" style="width:max-content"><span class="dot"></span><span id="hpill-t">Vault opens at launch · trial runs live now</span></span>'],
  ['<div class="spec rv"><b class="chr">0</b><span>Owner withdraw paths for user funds in the vault contract.</span></div>', '<div class="spec rv"><b class="chr">0</b><span id="spec-vault">Owner withdraw paths in the vault code, which deploys at launch. The node can only charge metered usage.</span></div>'],
  ["<span>Deposits, pulls and refunds settle on Robinhood Chain.</span>", "<span>Deposits, settlements and refunds happen on Robinhood Chain.</span>"],
  ['<div><small>Vault</small><b id="sk-bal">124.50</b><i>USDG · refundable</i></div><div><small>Free seconds left</small><b id="sk-free">88</b><i>of 300 today</i></div><div><small>Runs today</small><b id="sk-runs">0</b><i>all receipted</i></div><div><small>Burned</small><b id="sk-burn">418,230</b><i>$[TICKER]</i></div>',
   '<div><small>Deposited</small><b id="sk-bal">—</b><i>USDG · refundable</i></div><div><small>Holders linked</small><b id="sk-free">—</b><i>free seconds daily</i></div><div><small>Runs today</small><b id="sk-runs">—</b><i>all receipted</i></div><div><small>Burned</small><b id="sk-burn">—</b><i>$ORION</i></div>'],
  ['<span class="mute">node-01 /</span>&nbsp;Overview<span class="tag live ok" style="margin-left:auto"><span class="dot"></span>live</span>', '<span class="mute">ORION /</span>&nbsp;Overview<span class="tag" id="sk-tag" style="margin-left:auto">preview · pre-launch</span>'],
  ['<div class="sh-node"><span class="dot"></span>node-01 · healthy</div>', '<div class="sh-node"><span class="dot"></span>live node</div>'],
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
  ["<p class=\"a\">No. The vault has no owner withdraw function for user funds. The node can only pull amounts backed by signed receipts, under a rate limit, and you can refund your unused balance yourself at any time.</p>", "<p class=\"a\">No. The vault has no owner withdraw function. The node can only charge metered usage, capped at <span data-cap>5</span> USDG per account per day, and you can refund your unused balance yourself at any time (10 min delay). A new node address, treasury or buyback wallet only takes effect after a 2-day delay, so you can leave first. Each wallet can refund up to what it deposited.</p>"],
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
  ['<p class="note" style="margin-top:14px">Sample account data, generated in the page. Receipts are signed for real in your browser with a demo node key.</p>', '<p class="note" style="margin-top:14px">Your account is an ed25519 key kept in this browser (the same scheme as the CLI). ' + (NPM_LIVE ? 'Back it up from the CLI side with <code>npx orion-compute whoami</code> if you want one account everywhere.' : 'The CLI (<code>npx orion-compute whoami</code>, available at launch) uses the same key format, so you can keep one account everywhere.') + '</p>'],
  ["Paste a receipt. Orion checks the node's ed25519 signature over its fields. Change one character and it fails.", "Paste a receipt or a session id. ORION checks the node's ed25519 signature over the receipt's canonical JSON. Change one character and it fails."],
  ['<button id="sc-tamper">Tamper: change cost</button>', '<button id="sc-tamper">Tamper: change the price</button>'],
  ['<dt>Node public key</dt><dd class="mono" id="sc-pk" style="white-space:normal;overflow-wrap:anywhere">…</dd><dt>Algorithm</dt><dd id="sc-alg" style="white-space:normal"></dd>', '<dt>Algorithm</dt><dd style="white-space:normal">ed25519 over canonical JSON (keys sorted)</dd><dt>Offline</dt><dd style="white-space:normal">npx orion-compute verify &lt;id&gt;' + (NPM_LIVE ? '' : ' <span class="mute">(CLI available at launch)</span>') + '</dd>'],
  ["Usage fees split between the treasury and a buyback that burns $[TICKER]. Each row links to its transaction.", "Usage fees split 30% to the treasury and 70% to a buyback that burns $ORION. Each row is read from the chain and links to its transaction."],
  ['<div class="win kpi"><small>Total burned, $[TICKER]</small>', '<div class="win kpi"><small>Total burned, $ORION</small>'],
  ['<div class="win kpi"><small>USDG spent on buyback</small>', '<div class="win kpi"><small>Fees to buyback, USDG</small>'],
  ['<th>Tx</th><th>When</th><th class="n">Fees in, USDG</th><th class="n">Treasury</th><th class="n">Buyback</th><th class="n">$[TICKER] burned</th>', '<th>Tx</th><th>When</th><th>Kind</th><th class="n">Spent</th><th class="n">Supply</th><th class="n">$ORION burned</th>'],
  ['<p class="note" style="margin-top:14px">Sample rows. Replace with the burn contract\'s event log after launch.</p>', ''],
  ['<div class="wb"><span class="t">agent.js</span></div>', '<div class="wb"><span class="t">agent.mjs · node</span></div>'],
  ['<div class="wb"><span class="t">Sandbox · node-01</span></div>', '<div class="wb"><span class="t">Sandbox · live node</span></div>'],
  ["<h3>Signed</h3><p>Input and output are hashed, and the node signs", "<h3>Signed</h3><p>Each command and the output are hashed (the receipt keeps the hashes, not your code), and the node signs"],
  ['<input id="p-budget" type="number" min="1" max="30" value="5">', '<input id="p-budget" type="number" min="2" max="30" value="5">'],
  ['<p class="note" style="margin-top:18px">Draft v0.1. Values in brackets are placeholders until launch.</p>', '<p class="note" style="margin-top:18px">v0.1 · matches the live node and the OrionVault contract.</p>'],
];
T.push(
  ['<a href="#play">Play</a><a href="#docs">Docs</a>\n </div>', '<a href="#play">Play</a><a href="#docs">Docs</a><a href="/proof">Proof</a>\n </div>'],
  ['<div><h4>Transparency</h4><a href="#scan">Verify a receipt</a>', '<div><h4>Transparency</h4><a href="/proof">Proof: every claim, checked live</a><a href="#scan">Verify a receipt</a>'],
);
for (const [x, y] of [...T, ...STORY_T]) html = must(html, x, y);
html = html.replace(/<section class="dsec" id="d-quick"[\s\S]*?<section class="dsec" id="d-addr"/, () => readFileSync(join(here, "docs.part.html"), "utf8") + '\n  <section class="dsec" id="d-addr"');
html = must(html, '<a href="https://explorer.example/address/0x[VAULT]">Vault contract</a>', '<a href="#docs" data-vault-link>Vault contract</a>');
html = must(html, '<a href="https://www.npmjs.com/package/[name]">npm · [name]</a><a href="https://github.com/[org]/[repo]">GitHub</a><a href="https://x.com/[handle]">X · @[handle]</a>', '<a href="https://www.npmjs.com/package/orion-compute" target="_blank" rel="noopener">npm · orion-compute</a><a href="__GITHUB__" target="_blank" rel="noopener">GitHub</a><a href="__XURL__" target="_blank" rel="noopener">X · __XHANDLE__</a>');
html = must(html, "<span>© 2026 ORION. $[TICKER] is a utility token, not an investment.</span>\n <span>Template: replace [name], $[TICKER], [handle] and every [addr] before launch.</span>", "<span>© 2026 ORION. $ORION is a utility token for access to ORION compute, not an investment.</span>");
html = html.split("$[TICKER]").join("$ORION");
// GitHub + npm everywhere people look: navbar, hero, contracts, docs
html = must(html, ' <symbol id="i-copy"', ' <symbol id="i-gh" viewBox="0 0 24 24"><path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/></symbol>\n <symbol id="i-pkg" viewBox="0 0 24 24"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96 12 12.01l8.73-5.05M12 22.08V12"/></symbol>\n <symbol id="i-copy"');
html = must(html, ' <button id="wbtn" class="pri">', ' <a class="soc" href="__GITHUB__" target="_blank" rel="noopener" aria-label="ORION on GitHub" title="GitHub"><svg class="i"><use href="#i-gh"/></svg></a><a class="soc" href="https://www.npmjs.com/package/orion-compute" target="_blank" rel="noopener" aria-label="orion-compute on npm" title="npm"><svg class="i"><use href="#i-pkg"/></svg></a>\n <button id="wbtn" class="pri">');
html = must(html, '    <a class="btn" href="#docs">Read the docs</a>\n   </div>', '    <a class="btn" href="#docs">Read the docs</a>\n    <a class="btn" href="__GITHUB__" target="_blank" rel="noopener"><svg class="i"><use href="#i-gh"/></svg>GitHub</a>\n   </div>');
html = must(html, '<div class="head"><h2 class="wr">Every address is public.</h2><a class="btn" href="#burns">', '<div class="head"><h2 class="wr">Every address is public.</h2><span class="row"><a class="btn" href="__GITHUB__/blob/main/contracts/contracts/OrionVault.sol" target="_blank" rel="noopener"><svg class="i"><use href="#i-gh"/></svg>Vault source</a><a class="btn" href="#burns">');
html = must(html, '<svg class="i"><use href="#i-flame"/></svg>Burn log<svg class="i ar"><use href="#i-arrow"/></svg></a></div>', '<svg class="i"><use href="#i-flame"/></svg>Burn log<svg class="i ar"><use href="#i-arrow"/></svg></a></span></div>');
html = must(html, '<a href="__XURL__" target="_blank" rel="noopener">X · __XHANDLE__</a>', '__XLINK__');
html = must(html, "</style>\n<script>new MutationObserver", ".soc{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:999px;color:var(--mute);margin-right:6px;transition:color .2s,background .2s}.soc:hover{color:#fff;background:rgba(255,255,255,.06)}.soc .i{width:19px;height:19px}@media(max-width:600px){.soc{display:none}}\n</style>\n<script>new MutationObserver");
// ---- launch gates: no dead links while the repo is private and the package is unpublished (see the flags at the top) ----
if (!GH_LIVE) {
  html = must(html, '<a class="soc" href="__GITHUB__" target="_blank" rel="noopener" aria-label="ORION on GitHub" title="GitHub"><svg class="i"><use href="#i-gh"/></svg></a>', "");
  html = must(html, '\n    <a class="btn" href="__GITHUB__" target="_blank" rel="noopener"><svg class="i"><use href="#i-gh"/></svg>GitHub</a>', "");
  html = must(html, '<a class="btn" href="__GITHUB__/blob/main/contracts/contracts/OrionVault.sol" target="_blank" rel="noopener"><svg class="i"><use href="#i-gh"/></svg>Vault source</a>', '<span class="soon-l">Vault source opens at launch</span>');
  html = must(html, '<a href="__GITHUB__" target="_blank" rel="noopener">GitHub</a>__XLINK__', '<span class="mute">GitHub · at launch</span>__XLINK__');
  html = must(html, "Everything (node, scheduler, CLI, MCP, the OrionVault contract and its tests) is open source on <a href=\"__GITHUB__\" target=\"_blank\" rel=\"noopener\">GitHub</a>.", "The source (node, scheduler, CLI, MCP, the OrionVault contract and its tests) opens on GitHub at launch.");
  html = must(html, "(Solidity 0.8.24, source on GitHub)", "(Solidity 0.8.24, source opens at launch)");
  if (html.includes("__GITHUB__")) throw new Error("a GitHub link is left while ORION_GITHUB_LIVE is off");
}
if (!NPM_LIVE) {
  html = must(html, '<a class="soc" href="https://www.npmjs.com/package/orion-compute" target="_blank" rel="noopener" aria-label="orion-compute on npm" title="npm"><svg class="i"><use href="#i-pkg"/></svg></a>', "");
  html = must(html, '<a href="https://www.npmjs.com/package/orion-compute" target="_blank" rel="noopener">npm · orion-compute</a>', '<span class="mute">npm · at launch</span>');
  html = must(html, '<button data-copy="npx orion-compute" aria-label="Copy command"><svg class="i"><use href="#i-copy"/></svg>Copy</button>', '<em class="soon">available at launch</em>');
  html = must(html, '<button data-copy="npx orion-compute" class="btn"><svg class="i"><use href="#i-copy"/></svg>npx orion-compute</button>', '<a class="btn" href="#docs">Read the docs</a>');
  html = html.replace(/<button class="cp" data-copy="[^"]*npx [^"]*"><svg class="i"><use href="#i-copy"\/><\/svg>Copy<\/button>([\s\S]*?)<\/pre>/g, '$1<span class="cp soon">available at launch</span></pre>');   // after the code: top right when wide, own line below on phones
  html = must(html, "<li><b>Run from your terminal.</b>", '<li><b>Run from your terminal.</b> <span class="mute">The <code>orion-compute</code> package goes on npm at launch.</span>');
  if (/npmjs\.com|data-copy="[^"]*npx/.test(html)) throw new Error("an npm link or npx copy button is left while ORION_NPM_LIVE is off");
}
// mobile: a compact menu button instead of six links in one row
html = must(html, ' <button id="wbtn" class="pri">', ' <button id="mbtn" class="mbtn" aria-label="Menu" aria-expanded="false" aria-controls="links"><svg class="i" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>\n <button id="wbtn" class="pri">');
html = must(html, "</style>\n<script>new MutationObserver", [
  ".soon,.cmd .soon{font:500 12px var(--disp);font-style:normal;color:var(--mute);white-space:nowrap;padding:0 12px 0 4px}",
  ".cp.soon{display:inline-flex;align-items:center;min-height:0;padding:5px 10px;border-radius:999px;border:1px solid var(--line2);background:var(--bg2);color:var(--mute);font:500 12px var(--disp);cursor:default}",
  "@media(max-width:720px){.cp.soon{position:static;display:table;margin:10px 0 0}}",
  ".soon-l{display:inline-flex;align-items:center;min-height:44px;padding:0 6px;color:var(--mute);font-size:14px}",
  ".fcols div>span.mute{display:block;padding:5px 0}",
  ".hero .row .btn,.cta .row .btn{white-space:nowrap}",
  "@media(max-width:600px){.hero .row{flex-wrap:wrap}.hero .row .btn{flex:1 1 auto}}",
  ".mbtn{display:none}",
  "@media(max-width:720px){nav.top .navbar{position:relative;flex-wrap:nowrap}.brand{margin-right:auto}.mbtn{display:inline-flex;justify-content:center;width:44px;padding:0}.mbtn .i{width:20px;height:20px}",
  " .links{display:none}nav.top.open .links{display:flex;flex-direction:column;flex-wrap:nowrap;gap:0;position:absolute;top:calc(100% + 8px);left:0;right:0;padding:8px;overflow:visible;border-radius:16px;border:1px solid var(--line2);background:rgba(8,10,13,.97);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 18px 40px rgba(0,0,0,.6)}",
  " nav.top.open .links a{padding:13px 14px;font-size:16px}nav.top.open .links a::after{left:auto;right:16px;bottom:auto;top:50%;margin:-4px 0 0}nav.top.open .mbtn{color:#fff}}",
  ".noboot #boot{display:none}",
].join("\n") + "\n</style>\n<script>new MutationObserver");
// long values wrap instead of running into their label (phones, and the real addresses/hashes)
html = must(html, "</style>\n<script>new MutationObserver", ".kv{grid-template-columns:minmax(min-content,auto) minmax(0,1fr)}.kv dd{white-space:normal;overflow-wrap:anywhere}\n</style>\n<script>new MutationObserver");
// one description, and link previews with an image (web/assets/og.png, served at /og.png; redraw it with web/og-card.mjs)
{
  const i = html.indexOf('<link rel="artifact-thumbnail" href="thumb.png">'), j = html.indexOf('<meta name="twitter:card" content="summary_large_image">');
  if (i < 0 || j < i) throw new Error("patch: head meta");
  const DESC = "Sandboxed, per-second compute for AI agents. Every run returns an ed25519-signed receipt. Pay from a USDG vault on Robinhood Chain: the owner can't withdraw your deposit.";
  const TITLE = "ORION · Sandboxed compute for AI agents", OGD = "Metered by the second. Signed every run. Pay in USDG from a vault the owner can't withdraw from; refund any time.";
  html = html.slice(0, i) + [
    `<meta name="description" content="${DESC}">`,
    '<meta name="theme-color" content="#040506">',
    `<link rel="canonical" href="${SITE}/">`,
    '<meta property="og:site_name" content="ORION">',
    `<meta property="og:title" content="${TITLE}">`,
    `<meta property="og:description" content="${OGD}">`,
    '<meta property="og:type" content="website">',
    `<meta property="og:url" content="${SITE}/">`,
    `<meta property="og:image" content="${SITE}/og.png?v=1">`,
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="ORION: sandboxed compute for AI agents, orionagents.cloud">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${TITLE}">`,
    `<meta name="twitter:description" content="${OGD}">`,
    `<meta name="twitter:image" content="${SITE}/og.png?v=1">`,
  ].join("\n") + html.slice(j + '<meta name="twitter:card" content="summary_large_image">'.length);
}
// skip the intro on repeat visits and with reduced motion, before the first paint
html = must(html, "<style>\n/* VOICE:", "<script>try{if(sessionStorage.getItem('orion-boot')==='1'||matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.add('noboot')}catch(e){}</script>\n<style>\n/* VOICE:");
html = must(html, "</head>", '<script>window.ORION_CFG=/*__CFG__*/null;</script>\n<link rel="icon" href="/favicon.png">\n</head>');
const left = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").match(/\[(name|TICKER|handle|cap|at|VAULT|repo|rate|org|open|id|cTier|addr|TREASURY|TOKEN_CA|NODE_PUBKEY|FEE|N|T|X|Y|Z|50)\]/g);
if (left) throw new Error("placeholders left: " + [...new Set(left)].join(" "));
writeFileSync(join(here, "index.html"), html);
console.log("built web/index.html", html.length, "bytes");
