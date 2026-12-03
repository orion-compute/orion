/* ---------- calculator (real rate, real tiers, real split) ---------- */
let cTier=Math.min(2,TIERS.length-1);
$('#c-rate').value=Math.round(RATE*10000);
$('#c-tier').innerHTML=TIERS.map((t,i)=>'<button data-i="'+i+'" aria-pressed="'+(i===cTier)+'">'+t.n+(t.free?' · '+t.free+'s':'')+'</button>').join('');
$('#c-tier').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;cTier=+b.dataset.i;$$('#c-tier button').forEach(x=>x.setAttribute('aria-pressed',x===b));calc()});
const TP=TBPS/100,BP=100-TP;
function calc(){for(const s of ['#c-run','#c-every','#c-rate']){const el=$(s);el.style.setProperty('--p',((el.value-el.min)/(el.max-el.min)*100)+'%')}
 const run=+$('#c-run').value,every=+$('#c-every').value,rate=$('#c-rate').value/10000;
 $('#c-run-v').textContent=run+' s';$('#c-every-v').textContent=every+' min';$('#c-rate-v').textContent=rate.toFixed(4);
 const runs=Math.floor(1440/every),secs=runs*run,free=Math.min(secs,TIERS[cTier].free),bill=secs-free,cost=bill*rate;
 $('#o-cost').textContent=fmt(cost,2)+' USDG';$('#o-runs').textContent=runs;$('#o-secs').textContent=secs.toLocaleString()+' s';
 $('#o-free').textContent='−'+free.toLocaleString()+' s';$('#o-bill').textContent=bill.toLocaleString()+' s';$('#o-month').textContent=fmt(cost*30,2)+' USDG';
 $('#o-tr').style.width=TP+'%';$('#o-bb').style.width=BP+'%';$('#o-split').textContent=TP+'% treasury ('+fmt(cost*TP/100,2)+') · '+BP+'% buyback & burn ('+fmt(cost*BP/100,2)+')'}
['#c-run','#c-every','#c-rate'].forEach(s=>$(s).addEventListener('input',calc));calc();

/* ---------- access tabs ---------- */
const N=CFG.npm;
const ACC=[
 {t:'CLI',f:'terminal',code:'<span class="c"># one-off run in a sealed sandbox, billed per second</span>\n<span class="k">$</span> npx '+N+' run --cloud --budget 0.004 -- python3 agent.py\n\n<span class="c"># every 5 minutes, stop at 1 USDG a day</span>\n<span class="k">$</span> npx '+N+' schedule --every 5 --cap 1 -- python3 -c "print(\'tick\')"\n\n<span class="c"># check a receipt</span>\n<span class="k">$</span> npx '+N+' verify &lt;session id&gt;'},
 {t:'MCP',f:'Claude Code',code:'<span class="k">$</span> claude mcp add orion -- npx -y '+N+' mcp\n\n<span class="c">// tools</span>\n<span class="k">orion_run</span>              code or command, files, budget → output, receipt\n<span class="k">orion_session_open</span>     multi-step sandbox (files persist in /work)\n<span class="k">orion_schedule</span>         command, every_minutes | until, daily_cap\n<span class="k">orion_schedules</span>        state, runs and spend today, next run\n<span class="k">orion_verify</span>           receipt → valid, reason\n<span class="k">orion_account</span>          balance, free seconds, how to fund'},
 {t:'Web',f:'routes',code:'<span class="k">/play</span>     run code on free trial seconds\n<span class="k">/console</span>  vault, schedules, receipts\n<span class="k">/scan</span>     verify any receipt\n<span class="k">/burns</span>    every buyback & burn'}];
let at=0;
function renderAcc(){$('#atabs').innerHTML=ACC.map((a,i)=>'<button role="tab" aria-selected="'+(i===at)+'" data-i="'+i+'">'+a.t+'</button>').join('');$('#atitle').textContent=ACC[at].f;
 const plain=ACC[at].code.replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>');$('#apane').innerHTML='<pre role="tabpanel">'+(NPM_LIVE||ACC[at].t==='Web'?'<button class="cp" data-copy="'+esc(plain)+'"><svg class="i"><use href="#i-copy"/></svg>Copy</button>':'')+'<span id="tw"></span>'+(NPM_LIVE||ACC[at].t==='Web'?'':'<span class="cp soon">available at launch</span>')+'</pre>';
 const tw=$('#tw'),html=ACC[at].code;if(RM){tw.innerHTML=html;return}let i=0;const id=++typeId;
 (function ty(){if(id!==typeId)return;i=Math.min(html.length,i+4);while(i<html.length&&(html[i-1]==='<'||html[i-1]==='&'||(html.lastIndexOf('<',i)>html.lastIndexOf('>',i-1))||(html.lastIndexOf('&',i)>html.lastIndexOf(';',i-1))))i++;tw.innerHTML=html.slice(0,i)+'<span style="color:#9fdcff">▍</span>';if(i<html.length)setTimeout(ty,12);else tw.innerHTML=html})()}
let typeId=0;
$('#atabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b){at=+b.dataset.i;renderAcc()}});renderAcc();

/* ---------- addresses ---------- */
function renderAddrs(){const pend='<span class="mute">set at launch</span>';
 const ADDR=[['$'+SYM+' contract',CFG.ca],['Vault (USDG)',CFG.vault],['Treasury',CFG.treasury],['Buyback wallet',CFG.buyback],['Node settler',CFG.settler],['USDG',CFG.usdg],['Burn address','0x000000000000000000000000000000000000dEaD'],['Node key (ed25519)',NODE&&NODE.node?NODE.node.id:null]];
 const html=ADDR.map(([l,a])=>'<div class="addr"><span>'+l+'</span><span class="row">'+(a?'<code>'+esc(a)+'</code><button data-copy="'+esc(a)+'" aria-label="Copy '+l+'"><svg class="i"><use href="#i-copy"/></svg>Copy</button>'+(/^0x[0-9a-fA-F]{40}$/.test(a)?'<a class="btn" target="_blank" rel="noopener" href="'+EXP('address',a)+'">Explorer<svg class="i ar"><use href="#i-arrow"/></svg></a>':''):pend)+'</span></div>').join('');
 $('#addrs').innerHTML=html;$('#daddrs').innerHTML=html}

/* ---------- wallet (EIP-6963: pick MetaMask, Rabby, OKX…) ---------- */
let W=null;
async function connect(){const w=await getWallet();const a=await pickAccount(w.provider);W=w.provider;S.wallet=a.toLowerCase();
 try{const cid=await W.request({method:'eth_chainId'});if(parseInt(cid,16)!==CFG.chainId){try{await W.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x'+CFG.chainId.toString(16)}]})}catch{}}}catch{}
 W.on?.('accountsChanged',x=>{S.wallet=(x[0]||'').toLowerCase()||null;paintWallet();renderConsole()});paintWallet();return S.wallet}
const paintWallet=()=>{$('#wbtn span').textContent=S.wallet?short(S.wallet):'Connect'};
$('#wbtn').addEventListener('click',async()=>{try{if(S.wallet){forgetWallet();S.wallet=null;W=null;paintWallet();renderConsole();return}await connect();renderConsole()}catch(e){if(cur==='console')$('#v-msg').className='msg bad',$('#v-msg').textContent=e.message||String(e)}});
const pad=(h)=>h.replace(/^0x/,'').toLowerCase().padStart(64,'0');
const amt6=(a)=>BigInt(Math.round(Number(a)*1e6));
async function sendTx(data,to){const tx={from:S.wallet,to,data};const h=await W.request({method:'eth_sendTransaction',params:[tx]});
 for(let i=0;i<90;i++){const rc=await W.request({method:'eth_getTransactionReceipt',params:[h]}).catch(()=>null);if(rc){if(rc.status!=='0x1')throw new Error('The transaction failed on chain.');return h}await wait(1500)}return h}
async function call(to,data){const p=W||null;const body={jsonrpc:'2.0',id:1,method:'eth_call',params:[{to,data},'latest']};
 if(p)return p.request({method:'eth_call',params:[{to,data},'latest']});const r=await fetch('https://rpc.mainnet.chain.robinhood.com',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return (await r.json()).result}

/* ---------- console ---------- */
function renderKpis(){const a=S.acct;
 $('#who').textContent=(KEY?'Account '+short(KEY.id):'')+(S.wallet?' · wallet '+short(S.wallet):' · connect a wallet to deposit, refund or link holder seconds')+(a&&a.refundPending?' · refund pending':'');
 const bal=a?Number(a.balance):0,free=a?Number(a.free):0,fs=Math.floor(free/RATE),tierFree=S.tier?S.tier.seconds:0,cap=Number(CFG.dailyCap);
 countTo($('#k-bal'),bal);$('#k-free').textContent=fs.toLocaleString()+(tierFree?' / '+tierFree+'s':' s');$('#k-freeb').style.width=Math.min(100,tierFree?fs/tierFree*100:fs?100:0)+'%';
 const spent=S.scheds.reduce((s,x)=>s+Number(x.today.spent),0);$('#k-spent').textContent=fmt(spent,4)+' / '+fmt(cap,0);$('#k-capb').style.width=Math.min(100,spent/cap*100)+'%';countTo($('#k-burn'),S.burned,0)}
let vmode='dep';
function setV(m){vmode=m;$('#vt-dep').setAttribute('aria-pressed',m==='dep');$('#vt-ref').setAttribute('aria-pressed',m==='ref');
 const bal=refMax();$('#v-lbl').textContent=m==='dep'?'Amount to deposit, USDG':'Amount to refund, USDG ('+(S.onchain&&S.wallet?'this wallet can refund ':'unused: ')+fmt(bal,4)+')';$('#v-go').textContent=m==='dep'?'Deposit':(S.refundReady?'Complete refund':'Request refund')}
$('#vt-dep').addEventListener('click',()=>{setV('dep');$('#v-msg').textContent=''});$('#vt-ref').addEventListener('click',()=>{setV('ref');$('#v-msg').textContent=''});
$$('.seg-q').forEach(b=>b.addEventListener('click',()=>{$('#v-amt').value=b.dataset.q==='max'?(vmode==='ref'?String(refMax()):'250.00'):b.dataset.q}));
const B20=()=>KEY.id.slice(2).toLowerCase()+'0'.repeat(24);
// on-chain view of this account (balance) and of the connected wallet as its depositor: refund rights are per depositor,
// each wallet can refund up to what it deposited (OrionVault.depositors(account, wallet): credit, refundAt, refundAmount)
async function vaultAcct(){if(!CFG.vault||!KEY)return null;const r=await call(CFG.vault,'0xc1e28f41'+B20()).catch(()=>null);if(!r||r.length<2+64*6)return null;
 const w=(x,i)=>x.slice(2+64*i,2+64*(i+1));const v={balance:Number(BigInt('0x'+w(r,0)))/1e6,payer:'0x'+w(r,1).slice(24),credit:0,refundAt:0,refundAmount:0};
 if(S.wallet){const d=await call(CFG.vault,'0x58fa85a1'+B20()+pad(S.wallet)).catch(()=>null);
  if(d&&d.length>=2+64*3){v.credit=Number(BigInt('0x'+w(d,0)))/1e6;v.refundAt=Number(BigInt('0x'+w(d,1)))*1000;v.refundAmount=Number(BigInt('0x'+w(d,2)))/1e6}}
 S.onchain=v;S.refundAt=v.refundAt||0;S.refundReady=!!v.refundAt&&(await chainNow())>=v.refundAt;return v}
// the most the connected wallet can refund: its own deposits still unused
function refMax(){const bal=S.acct?Number(S.acct.balance):0;return S.onchain&&S.wallet?Math.min(S.onchain.credit,S.onchain.balance):bal}
// the vault compares against block time, so the page does too
async function chainNow(){try{const b=W?await W.request({method:"eth_getBlockByNumber",params:["latest",false]}):(await (await fetch("https://rpc.mainnet.chain.robinhood.com",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_getBlockByNumber",params:["latest",false]})})).json()).result;return parseInt(b.timestamp,16)*1000}catch{return Date.now()}}
$('#v-go').addEventListener('click',async()=>{const m=$('#v-msg'),a=parseFloat($('#v-amt').value);m.className='msg';
 if(!CFG.vault){m.className='msg bad';m.textContent='The vault opens at launch. Until then use the free trial seconds on /play.';return}
 try{if(!S.wallet)await connect()}catch(e){m.className='msg bad';m.textContent=e.message;return}
 await loadKey();const b=$('#v-go');b.disabled=true;
 try{
  if(vmode==='dep'){if(!(a>0))throw new Error('Enter an amount above 0.');const v=amt6(a);
   const allow=BigInt(await call(CFG.usdg,'0xdd62ed3e'+pad(S.wallet)+pad(CFG.vault))||'0x0');
   if(allow<v){m.textContent='Approve USDG for the vault in your wallet…';await sendTx('0x095ea7b3'+pad(CFG.vault)+v.toString(16).padStart(64,'0'),CFG.usdg)}
   m.textContent='Confirm the deposit in your wallet…';const h=await sendTx('0x'+DEP_SEL+B20()+v.toString(16).padStart(64,'0'),CFG.vault);
   S.vlog.unshift({k:'Deposit',a,tx:h,t:Date.now(),n:1});m.className='msg ok';m.textContent='Deposited '+fmt(a,2)+' USDG ✓ It shows in your balance after 3 confirmations (under a minute).'}
  else{
   const oc=await vaultAcct();if(!oc)throw new Error('Could not read the vault. Try again in a moment.');
   if(!(oc.credit>0))throw new Error('This wallet has no deposit in this account. Each wallet can refund up to what it deposited.');
   const most=Math.min(oc.credit,oc.balance);if(!S.refundAt&&a>most+1e-9)throw new Error('This wallet can refund at most '+fmt(most,4)+' USDG (its own deposits still unused).');
   if(S.refundAt&&!S.refundReady)throw new Error('Your refund unlocks at '+new Date(S.refundAt).toISOString().slice(11,16)+' UTC.');
   if(S.refundReady){m.textContent='Confirm the refund in your wallet…';const h=await sendTx('0x'+REF_SEL+B20(),CFG.vault);S.vlog.unshift({k:'Refund',a:S.refundAmt||0,tx:h,t:Date.now(),n:1});S.refundReady=false;m.className='msg ok';m.textContent='Refund sent to your wallet ✓'}
   else{const v=a>0?amt6(Math.min(a,most)):amt6(most);m.textContent='Confirm the refund request in your wallet…';
    const h=await sendTx('0x'+REQ_SEL+B20()+v.toString(16).padStart(64,'0'),CFG.vault);
    S.vlog.unshift({k:'Refund request',a:a>0?Math.min(a,most):most,tx:h,t:Date.now(),n:1});S.refundAmt=a>0?Math.min(a,most):most;await vaultAcct();
    m.className='msg ok';m.textContent='Requested ✓ In 10 minutes the node has charged the last seconds it ran; then press "Complete refund".'}}
 }catch(e){m.className='msg bad';m.textContent=e.code===4001?'You declined in the wallet. Nothing was sent.':(e.message||String(e))}
 finally{b.disabled=false;setTimeout(()=>{loadAccount().then(renderConsole)},4000)}});
const DEP_SEL='6503126e',REQ_SEL='8ec35108',REF_SEL='5a8f9b81';
setInterval(async()=>{if(S.refundAt&&!S.refundReady&&(await chainNow())>=S.refundAt){S.refundReady=true;if(cur==='console'){setV('ref');$('#v-msg').className='msg ok';$('#v-msg').textContent='Your refund is ready: press "Complete refund".'}}},5000);
function renderVlog(){const dep=(S.acct&&S.acct.deposits||[]).map(d=>({k:'Deposit',a:+d.amount,tx:d.tx,t:Date.parse(d.at)}));const rows=S.vlog.concat(dep.filter(d=>!S.vlog.some(v=>v.tx===d.tx)));
 $('#v-log').innerHTML=rows.length?rows.slice(0,8).map(v=>{const c=v.n?' class="new"':'';v.n=0;return '<tr'+c+'><td>'+v.k+'</td><td class="n">'+(v.k==='Deposit'?'+':'−')+fmt(v.a,2)+'</td><td><a target="_blank" rel="noopener" href="'+EXP('tx',v.tx)+'">'+short(v.tx)+'</a></td><td>'+ago(v.t)+'</td></tr>'}).join(''):'<tr><td colspan="4" style="color:var(--mute);font-family:inherit;white-space:normal">'+(CFG.vault?'No deposits or refunds yet.':'The vault opens at launch.')+'</td></tr>'}
$('#s-mode').addEventListener('change',e=>{const w=e.target.value==='watch';$('#s-vlbl').textContent=w?'Until (HH:MM, UTC)':'Minutes';$('#s-val').value=w?'21:00':'10'});
$('#s-form').addEventListener('submit',async e=>{e.preventDefault();const name=$('#s-name').value.trim(),cap=$('#s-cap').value.trim(),val=$('#s-val').value.trim(),cmd=$('#s-cmd').value.trim(),m=$('#s-msg');m.className='msg';
 if(!name||!cmd||!val){m.className='msg bad';m.textContent='Give it a name, a command and a time.';return}
 let body={name,cmd,worker:$('#s-worker').value,cap,budget:'0.004'};
 if($('#s-mode').value==='watch'){const mm=/^(\d{1,2}):(\d{2})$/.exec(val);if(!mm){m.className='msg bad';m.textContent='Use HH:MM, e.g. 21:00 (UTC).';return}
  const d=new Date();d.setUTCHours(+mm[1],+mm[2],0,0);if(d<=new Date())d.setUTCDate(d.getUTCDate()+1);body.until=d.toISOString();body.every=5}else body.every=+val;
 try{await sapi('POST','/v1/schedules',body);$('#s-name').value='';m.className='msg ok';m.textContent='Scheduled ✓ First run within a few seconds.';await loadScheds();renderScheds()}catch(x){m.className='msg bad';m.textContent=x.message}});
const ring=p=>{const c=2*Math.PI*18;return '<svg class="ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" fill="none" stroke="#1c2128" stroke-width="4"/><circle cx="22" cy="22" r="18" fill="none" stroke="url(#cg)" stroke-width="4" stroke-linecap="round" stroke-dasharray="'+c+'" stroke-dashoffset="'+c*(1-Math.min(1,p))+'" transform="rotate(-90 22 22)" style="transition:stroke-dashoffset .4s"/></svg>'};
function renderScheds(){const on=S.scheds.filter(s=>s.state==='running').length;$('#s-count').textContent=on+' running · '+S.scheds.length+' total';
 $('#scheds').innerHTML=S.scheds.length?S.scheds.map(s=>{const run=s.state==='running',sp=Number(s.today.spent),cap=Number(s.cap);
  return '<div class="sc'+(run?'':' off')+'"><h4><span>'+esc(s.name)+'</span>'+(run?'<span class="tag live ok"><span class="dot"></span>running</span>':'<span class="tag bad">'+esc(s.state)+'</span>')+'</h4>'+
 '<div class="row" style="flex-wrap:nowrap;gap:14px">'+ring(sp/cap)+'<dl class="kv" style="flex:1"><dt>'+(s.until?'Every '+s.every+' min until':'Every')+'</dt><dd>'+(s.until?esc(s.until.slice(11,16))+' UTC':esc(s.every)+' min')+'</dd><dt>Runs today</dt><dd>'+s.today.runs+'</dd><dt>Spent / cap</dt><dd>'+fmt(sp,4)+' / '+fmt(cap,2)+'</dd><dt>Next</dt><dd>'+(s.next?esc(s.next.slice(11,19))+' UTC':'—')+'</dd></dl></div>'+
 '<p class="note mono" style="overflow-wrap:anywhere">$ '+esc(s.cmd.slice(0,120))+'</p>'+(s.why?'<p class="note">'+(run?'':'Stopped: ')+esc(s.why)+'</p>':'')+
 '<div class="row"><button data-t="'+s.id+'" data-a="'+(s.state==='paused'||s.state==='stopped'?'resume':'pause')+'">'+(s.state==='paused'||s.state==='stopped'?'Resume':'Pause')+'</button><button data-d="'+s.id+'">Delete</button>'+(s.last?'<a class="btn" href="#scan" data-r="'+esc(s.last.split('/').pop())+'">Last receipt</a>':'')+'</div></div>'}).join(''):'<div class="empty">No schedules. Add one above'+(NPM_LIVE?' or run <code>npx '+N+' schedule --every 5 -- …</code>':'')+'.</div>'}
$('#scheds').addEventListener('click',async e=>{const t=e.target.closest('[data-t]'),d=e.target.closest('[data-d]'),r=e.target.closest('[data-r]');
 if(r){pendingId=r.dataset.r;return}
 try{if(t)await sapi('POST','/v1/schedules/'+t.dataset.t+'/'+t.dataset.a);if(d)await sapi('POST','/v1/schedules/'+d.dataset.d+'/delete')}catch(x){$('#s-msg').className='msg bad';$('#s-msg').textContent=x.message}
 await loadScheds();renderScheds()});
function renderReceipts(){const list=(S.acct&&S.acct.sessions||[]).filter(s=>s.status!=='open');
 $('#r-body').innerHTML=list.slice(0,12).map(r=>'<tr><td>'+esc(short(r.id))+'</td><td>'+esc(r.source||'api')+'</td><td class="n">'+(r.seconds??'–')+' s</td><td class="n">'+esc(r.paid??'–')+'</td><td>'+esc(r.status)+'</td><td>'+new Date(r.closed||r.opened).toISOString().slice(11,19)+' UTC</td><td></td><td><a class="btn" style="min-height:34px;font-size:13px;padding:0 12px" href="#scan" data-r="'+esc(r.id)+'">Verify</a></td></tr>').join('')||'<tr><td colspan="8" style="white-space:normal">No runs from this account yet. Try <a href="#play">/play</a>.</td></tr>'}
$('#r-body').addEventListener('click',e=>{const a=e.target.closest('[data-r]');if(a)pendingId=a.dataset.r});
async function renderConsole(){if(!ED_OK)return;await loadKey();await Promise.all([loadAccount(),loadScheds(),vaultAcct()]);
 if(S.wallet&&CFG.ca)api('/api/holder/tier?wallet='+S.wallet).then(t=>{S.tier=t.seconds?t:null;renderKpis()}).catch(()=>{});
 renderKpis();renderVlog();renderScheds();renderReceipts();setV(vmode);
 $('#h-link').hidden=!CFG.ca;$('#h-acct').textContent=short(KEY.id)}
setInterval(()=>{if(cur==='console'&&!document.hidden){loadAccount().then(()=>{renderKpis();renderReceipts()});loadScheds().then(renderScheds)}},8000);
// link this wallet to this account: free holder seconds every day, automatically
$('#h-go').addEventListener('click',async()=>{const m=$('#h-msg');m.className='msg';
 try{if(!S.wallet)await connect();await loadKey();const{ts,message}=await api('/api/holder/message',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account:KEY.id,wallet:S.wallet})});
  m.textContent='Sign the free message in your wallet…';const sig=await W.request({method:'personal_sign',params:[message,S.wallet]});
  const r=await api('/api/holder/link',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account:KEY.id,wallet:S.wallet,ts,signature:sig})});
  m.className='msg ok';m.textContent=r.tier?'Linked ✓ '+r.tier+' tier: '+r.seconds+' free seconds today, refreshed every UTC day.':'Linked ✓ This wallet holds '+r.holding.toLocaleString()+' $'+SYM+'. Free seconds start at '+(CFG.tiers[0]?CFG.tiers[0].min.toLocaleString():'')+'.';renderConsole()}
 catch(e){m.className='msg bad';m.textContent=e.code===4001?'You declined in the wallet.':e.message}});

/* ---------- scan: real receipts from the node ---------- */
let pendingId=null;
const show=r=>JSON.stringify(r,null,2);
async function loadIntoScan(id){try{$('#sc-in').value=show(await receipt(id));await doVerify()}catch(e){$('#sc-out').innerHTML='<p class="msg bad">'+esc(e.message)+'</p>'}}
$('#sc-last').addEventListener('click',async()=>{const st=await loadStats();const r=st&&st.recent&&st.recent[0];if(r)loadIntoScan(r.session);else $('#sc-out').innerHTML='<p class="msg bad">No runs on the node yet.</p>'});
$('#sc-tamper').addEventListener('click',async()=>{let r;try{if(!$('#sc-in').value.trim()){const st=await loadStats(),x=st&&st.recent&&st.recent[0];if(x)$('#sc-in').value=show(await receipt(x.session))}r=JSON.parse($('#sc-in').value)}catch{$('#sc-out').innerHTML='<p class="msg bad">Load a receipt first.</p>';return}
 const was=r.paid;r.paid=(usd(r.paid)+0.0004).toFixed(6)+' USDG';$('#sc-in').value=show(r);await doVerify();
 $('#sc-out').insertAdjacentHTML('afterbegin','<p class="msg bad" style="margin-bottom:10px">Edited one field: paid '+esc(was)+' → '+esc(r.paid)+'. The signature no longer matches.</p>')});
async function doVerify(){let r;const o=$('#sc-out'),raw=$('#sc-in').value.trim();o.classList.remove('holo');
 const id=/^(0x[0-9a-fA-F]{64})$/.exec(raw);if(id){$('#sc-in').value='';return loadIntoScan(id[1].toLowerCase())}
 try{r=JSON.parse(raw)}catch{o.innerHTML='<p class="msg bad">Paste a receipt (JSON) or a session id (0x + 64 hex).</p>';return}
 o.innerHTML='<p class="mute">Checking signature…</p>';await wait(300);
 const v=await verify(r),ok=v.ok;
 o.innerHTML='<dl class="kv">'+['session','worker','seconds','paid','refund','status','settlement','output','closed'].map(k=>'<dt>'+k+'</dt><dd>'+esc(r[k]??'—')+'</dd>').join('')+'<dt>node</dt><dd>'+esc(r.node&&r.node.id||'—')+'</dd></dl><p class="msg '+(ok?'ok':'bad')+'" style="margin-top:10px;padding-right:110px">'+(ok?(v.ours?'Signed by the ORION node. Nothing was edited.':'The signature holds, but the key is not this ORION node.'):'Broken: '+esc(v.reason)+'.')+'</p><span class="stamp" id="sc-stamp" style="color:var(--'+(ok?'ok':'bad')+')">'+(ok?'VALID':'TAMPERED')+'</span>';
 if(ok)o.classList.add('holo');requestAnimationFrame(()=>requestAnimationFrame(()=>$('#sc-stamp').classList.add('on')))}
$('#sc-go').addEventListener('click',doVerify);

/* ---------- burns: read from the chain by the site ---------- */
async function renderBurns(){let b;try{b=await api('/api/burns')}catch{b={live:false}}
 let set=[];try{set=(await api(CFG.node+'/v1/settlements')).settlements}catch{}
 const st=S.stats||await loadStats();const settled=st?Number(st.settled):0;
 countTo($('#b-usd'),settled*BP/100,2);countTo($('#b-tr'),settled*TP/100,2);
 if(!b.live){$('#b-tot').textContent='0';$('#b-n').textContent='0';$('#b-last').textContent='burns start after launch';
  $('#b-body').innerHTML='<tr><td colspan="6" style="white-space:normal">No burns yet. Every buyback & burn of $'+esc(SYM)+' will appear here with its transaction, read straight from the chain.</td></tr>';return}
 S.burned=Math.round(b.burned||0);countTo($('#b-tot'),S.burned,0);$('#b-n').textContent=b.burns.length;$('#b-last').textContent=b.burns[0]?'last '+ago(b.burns[0].at):'';
 $('#b-body').innerHTML=b.burns.map(x=>'<tr><td><a target="_blank" rel="noopener" href="'+EXP('tx',x.tx)+'">'+short(x.tx)+'</a></td><td>'+(x.at?ago(x.at):'')+'</td><td>'+(x.kind==='buyback'?'buyback #'+x.n:x.kind==='dev'?'dev burn':'burn')+'</td><td class="n">'+(x.eth?fmt(x.eth,5)+' ETH':'—')+'</td><td class="n">'+(b.burnedPct&&x===b.burns[0]?esc(b.burnedPct)+'% total':'')+'</td><td class="n"><span class="tag ice"><svg class="i" style="width:13px;height:13px"><use href="#i-flame"/></svg>'+Math.round(x.amount).toLocaleString()+'</span></td></tr>').join('')}

/* ---------- play: a real run on the node, on your free trial seconds ---------- */
const PRE={'Price check':"// no network in the sandbox: data comes in as input\nconst prices = input.prices;\nconst avg = prices.reduce((a, b) => a + b) / prices.length;\nreturn { avg, signal: prices.at(-1) > avg ? 'above' : 'below' };",
 'Summarize':"const words = input.text.split(/\\s+/);\nreturn { words: words.length, first: words.slice(0, 6).join(' ') };",
 'Try the network':"// refused: the sandbox has no network\nawait fetch('https://example.com');\nreturn 'never reached';"};
const INPUT={prices:[101.2,99.8,102.4,103.1,100.9,104.6],text:'ORION meters each sandboxed run per second and signs a receipt for it.'};
$('#p-pre').innerHTML=Object.keys(PRE).map((k,i)=>'<button data-k="'+k+'" aria-pressed="'+(i===0)+'">'+k+'</button>').join('');
$('#p-code').value=PRE['Price check'];
$('#p-pre').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;$$('#p-pre button').forEach(x=>x.setAttribute('aria-pressed',x===b));$('#p-code').value=PRE[b.dataset.k]});
const PIPE=['Open a sealed sandbox · no network · read-only system','Run your code within the time budget','Meter the seconds, free seconds first','Sign the receipt with the node key'];
const TRIAL_WHY={network_limit:'Free trial limit reached on your network today. Link a $'+SYM+' wallet for daily free seconds or deposit USDG.',
 daily_pool_empty:"Today's free trial pool is used up; it refills at 00:00 UTC."};
const noSeconds=why=>TRIAL_WHY[why]||'No free seconds left on this account. Deposit USDG in the console or link a $'+SYM+' wallet for daily free seconds.';
async function setTrial(){const a=await loadAccount();if(!a){$('#p-trial').textContent=S.acctErr||'node unreachable';return}
 const fs=Math.floor(Number(a.free)/RATE),bs=Math.floor(Number(a.balance)/RATE);$('#p-trial').textContent=fs+' free seconds'+(bs?' · '+bs+' s in vault':'');
 const out=$('#p-out');if(!fs&&!bs&&a.trialReason&&TRIAL_WHY[a.trialReason]&&out&&!out.dataset.ran)out.textContent=TRIAL_WHY[a.trialReason]}
$('#p-pipe').innerHTML=PIPE.map(p=>'<li><span class="spin"></span>'+p+'</li>').join('');
$('#p-run').addEventListener('click',async()=>{const btn=$('#p-run'),out=$('#p-out');
 btn.disabled=true;out.dataset.ran=1;$('#p-rcpt').innerHTML='';$('#p-pipe').innerHTML=PIPE.map(p=>'<li><span class="spin"></span>'+p+'</li>').join('');const li=$$('#p-pipe li');
 const budget=Math.min(30,Math.max(2,+$('#p-budget').value||5));let sid=null;
 try{li[0].className='run';
  const s=await sapi('POST','/v1/sessions',{worker:'node',seconds:budget,source:'play'});sid=s.session;li[0].className='done';li[1].className='run';
  const src='const input = '+JSON.stringify(INPUT)+';\n(async () => {\n'+$('#p-code').value+'\n})().then(r => console.log(JSON.stringify(r, null, 2)), e => { console.error((e && e.cause && e.cause.code) ? "NetworkDenied: " + e.cause.code : String(e && e.message || e)); process.exit(1); });';
  const cmd="cat > agent.mjs <<'ORION_EOF'\n"+src+"\nORION_EOF\nnode agent.mjs";
  const r=await signed('POST','/v1/sessions/'+sid+'/exec',{cmd});if(!r.ok){const j=await r.json().catch(()=>({}));throw new Error(j.error||'the node refused the run')}
  out.textContent='';const rd=r.body.getReader(),dec=new TextDecoder();let buf='',code=null;
  for(;;){const{value,done}=await rd.read();if(done)break;buf+=dec.decode(value,{stream:true});let i;while((i=buf.indexOf('\n'))>=0){const line=buf.slice(0,i);buf=buf.slice(i+1);if(!line)continue;const m=JSON.parse(line);
   if(m.t==='exit')code=m.code;else{const t=new TextDecoder().decode(unb64(m.d));const sp=document.createElement('span');if(m.t==='stderr')sp.style.color='#ff9b8f';sp.textContent=t;out.append(sp)}}}
  if(code!==0&&!out.textContent)out.textContent='✗ exited with code '+code;
  li[1].className='done';li[2].className='run';await wait(250);li[2].className='done';li[3].className='run';
  const{receipt:rc}=await sapi('POST','/v1/sessions/'+sid+'/stop');sid=null;const v=await verify(rc);li[3].className='done';rcache.set(rc.session,rc);
  $('#p-rcpt').innerHTML='<div class="slip holo"><dl class="kv"><dt>session</dt><dd>'+esc(short(rc.session))+'</dd><dt>seconds</dt><dd>'+rc.seconds+' s</dd><dt>paid</dt><dd>'+esc(rc.paid)+(usd(rc.paid)>0?'':' · free')+'</dd><dt>refund</dt><dd>'+esc(rc.refund)+'</dd><dt>output</dt><dd>'+esc(String(rc.output).slice(0,24))+'…</dd><dt>signature</dt><dd>'+esc(rc.sig.slice(0,22))+'…</dd></dl><div style="height:34px"></div><span class="stamp" style="color:var(--'+(v.ok?'ok':'bad')+')" id="p-st">'+(v.ok?'SIGNED':'CHECK FAILED')+'</span></div><div class="row" style="margin-top:12px"><a class="btn" href="#scan" id="p-ver"><svg class="i"><use href="#i-shield"/></svg>Verify on /scan<svg class="i ar"><use href="#i-arrow"/></svg></a></div>';
  requestAnimationFrame(()=>requestAnimationFrame(()=>$('#p-st').classList.add('on')));$('#p-ver').addEventListener('click',()=>pendingId=rc.session)}
 catch(e){out.textContent='✗ '+(e.status===402?noSeconds((e.data&&e.data.trialReason)||(S.acct&&S.acct.trialReason)):e.name==='NotSupportedError'?'This browser cannot make an ed25519 key. Update it'+(NPM_LIVE?', or use the CLI: npx '+N+' run --cloud':' and try again.'):e.message);
  $$('#p-pipe li').forEach(l=>{if(l.className==='run')l.className=''});if(sid)sapi('POST','/v1/sessions/'+sid+'/stop').catch(()=>{})}
 finally{btn.disabled=false;setTrial();poll()}});

/* ---------- holder tiers ---------- */
const fmtK=n=>n>=1e6?(n/1e6)+'M':n>=1e3?(n/1e3)+'K':String(n);
$('#tiers').innerHTML=TIERS.map((t,i)=>'<div class="win tier rv'+(i===2?' hi':'')+'" data-t="'+i+'"><div class="tn"><span>'+t.n+'</span>'+(i===2?'<span class="tag ice">most agents</span>':'')+'</div><div class="fs">'+t.free.toLocaleString()+' <small>free s / day</small></div><dl class="kv"><dt>Hold at least</dt><dd>'+fmtK(t.min)+' $'+esc(SYM)+'</dd><dt>≈ runs of 8 s</dt><dd>'+Math.floor(t.free/8)+'</dd><dt>Worth per day</dt><dd>'+fmt(t.free*RATE,3)+' USDG</dd></dl></div>').join('');
$$('#tiers .rv').forEach(el=>revIO.observe(el));
$('#d-tiers').innerHTML=TIERS.slice(1).map(t=>'<tr><td>'+t.n+'</td><td class="n">'+t.min.toLocaleString()+'</td><td class="n">'+t.free.toLocaleString()+'</td></tr>').join('');
$('#chk-f').addEventListener('submit',async e=>{e.preventDefault();const v=$('#chk-in').value.trim(),o=$('#chk-out');$$('.tier').forEach(t=>t.classList.remove('match'));
 if(!/^0x[0-9a-fA-F]{40}$/.test(v)){o.innerHTML='<p class="msg bad">Enter a full 0x address, 42 characters.</p>';return}
 o.innerHTML='<p class="mute">Reading the balance on Robinhood Chain…</p>';
 try{const t=await api('/api/holder/tier?wallet='+v);if(!t.live){o.innerHTML='<p class="mute">Tiers switch on when $'+esc(SYM)+' is live.</p>';return}
  const k=Math.max(0,TIERS.findIndex(x=>x.n===t.tier));
  o.innerHTML='<span class="tag '+(k?'ice':'')+'">'+esc(short(v))+'</span><span>Holds <b>'+t.holding.toLocaleString()+'</b> $'+esc(SYM)+' · tier <b>'+esc(t.tier)+'</b> · '+t.seconds.toLocaleString()+' free seconds a day</span><span class="note">Link it in the console to get them every day.</span>';
  $('.tier[data-t="'+k+'"]')?.classList.add('match')}catch(x){o.innerHTML='<p class="msg bad">'+esc(x.message)+'</p>'}});
