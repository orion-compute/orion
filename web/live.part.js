/* ---------- config from the server ---------- */
const CFG=Object.assign({node:location.origin,rate:'0.0004',chainId:4663,usdg:'0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',vault:null,settler:null,treasuryBps:3000,dailyCap:'5',
 ca:null,symbol:'ORION',tiers:[{n:'Bronze',min:250000,seconds:60},{n:'Silver',min:1000000,seconds:300},{n:'Gold',min:5000000,seconds:1200}],
 npm:'orion-compute',github:'',x:'',explorer:'https://robinhoodchain.blockscout.com'},window.ORION_CFG||{});
const RATE=Number(CFG.rate),SYM=CFG.symbol||'ORION',TBPS=Number(CFG.treasuryBps)||3000;
const EXP=(k,a)=>CFG.explorer+'/'+k+'/'+a;
const api=async(p,o)=>{const r=await fetch(p,o);const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j};

/* ---------- your ORION account: an ed25519 key kept in this browser (same scheme as the CLI) ---------- */
const enc=new TextEncoder();
const b64=b=>{const u=new Uint8Array(b);let s='';for(let i=0;i<u.length;i++)s+=String.fromCharCode(u[i]);return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
let KEY=null,ED_OK=true;
async function loadKey(){if(KEY)return KEY;let saved=null;try{saved=localStorage.getItem('orion-key')}catch{}
 if(saved){try{const j=JSON.parse(saved);const priv=await crypto.subtle.importKey('pkcs8',unb64(j.priv),{name:'Ed25519'},false,['sign']);return KEY={priv,pub:j.pub,id:j.id}}catch{}}
 const kp=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);
 const pub=b64(await crypto.subtle.exportKey('spki',kp.publicKey)),priv=b64(await crypto.subtle.exportKey('pkcs8',kp.privateKey));
 const id='0x'+hex(await crypto.subtle.digest('SHA-256',unb64(pub))).slice(0,40);
 try{localStorage.setItem('orion-key',JSON.stringify({pub,priv,id}))}catch{}
 return KEY={priv:kp.privateKey,pub,id}}
async function signed(method,path,obj,signal){const k=await loadKey(),body=obj?JSON.stringify(obj):'';
 const ts=String(Date.now()),nonce=hex(crypto.getRandomValues(new Uint8Array(12)));
 const m=[method,path,ts,nonce,hex(await crypto.subtle.digest('SHA-256',enc.encode(body)))].join('\n');
 const sig=b64(await crypto.subtle.sign('Ed25519',k.priv,enc.encode(m)));
 return fetch(CFG.node+path,{method,signal,body:body||undefined,headers:{'content-type':'application/json','x-orion-key':k.pub,'x-orion-ts':ts,'x-orion-nonce':nonce,'x-orion-sig':sig}})}
const sapi=async(method,path,obj)=>{const r=await signed(method,path,obj);const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.error||('HTTP '+r.status)),{status:r.status,data:j});return j};

/* ---------- receipts: real ed25519 over canonical JSON (same check as `orion verify`) ---------- */
const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v);
let NODE=null;
async function verify(r){if(!r||typeof r!=='object'||!r.sig||!r.node||!r.node.pub)return{ok:false,reason:'not a receipt (needs node and sig)'};
 try{const der=unb64(r.node.pub);const id='0x'+hex(await crypto.subtle.digest('SHA-256',der)).slice(0,40);if(id!==r.node.id)return{ok:false,reason:'node id does not match its public key'};
  const{sig,file,...body}=r;const key=await crypto.subtle.importKey('spki',der,{name:'Ed25519'},false,['verify']);
  const ok=await crypto.subtle.verify({name:'Ed25519'},key,unb64(sig),enc.encode(canon(body)));
  if(!ok)return{ok:false,reason:'signature does not match these fields'};
  return{ok:true,ours:!!(NODE&&NODE.node&&NODE.node.id===r.node.id)}}catch(e){return{ok:false,reason:e&&e.name==='NotSupportedError'?'this browser cannot check ed25519'+(NPM_LIVE?'; use npx '+CFG.npm+' verify':''):'malformed key or signature'}}}
const rcache=new Map();
async function receipt(id){if(rcache.has(id))return rcache.get(id);const r=await api(CFG.node+'/v1/receipts/'+id);rcache.set(id,r);return r}
const usd=s=>Number(String(s||'0').split(' ')[0]);

/* ---------- live stats + account ---------- */
const S={wallet:null,acct:null,scheds:[],vlog:[],burned:0,stats:null,tier:null};
const TIERS=[{n:'None',free:0,min:0}].concat((CFG.tiers||[]).map(t=>({n:t.n,free:t.seconds,min:t.min})));
async function loadStats(){try{S.stats=await api(CFG.node+'/v1/stats')}catch{}return S.stats}
async function loadAccount(){try{S.acct=await sapi('GET','/v1/account')}catch(e){S.acctErr=e.message}return S.acct}
async function loadScheds(){try{S.scheds=(await sapi('GET','/v1/schedules')).schedules}catch{}return S.scheds}

/* ---------- count-up ---------- */
function countTo(el,to,d=2,suf=''){if(RM){el.textContent=fmt(to,d)+suf;return}const from=parseFloat((el.dataset.v||'0'))||0;el.dataset.v=to;const t0=performance.now();
 const f=n=>{const k=Math.min(1,(n-t0)/700),e=1-(1-k)**3;el.textContent=fmt(from+(to-from)*e,d)+suf;if(k<1)requestAnimationFrame(f)};requestAnimationFrame(f)}

/* ---------- hero: tilt, flare per real run ---------- */
const stage=$('#stage'),core=$('#core');
if(FINE&&!RM)stage.addEventListener('pointermove',e=>{const r=stage.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;core.style.transform='rotateY('+x*16+'deg) rotateX('+(-y*16)+'deg)'});
stage.addEventListener('pointerleave',()=>core.style.transform='');
const HG=$$('.hero-lw .lg');
function doFlare(){if(RM)return;const g=HG[Math.floor(Math.random()*HG.length)];g.classList.remove('go');void g.offsetWidth;g.classList.add('go');setTimeout(()=>g.classList.remove('go'),950)}
addEventListener('scroll',()=>{if(cur==='home'&&!RM){stage.style.translate='0 '+Math.min(260,scrollY*.22)+'px';stage.style.opacity=Math.max(0,1-scrollY/900)}},{passive:true});
/* ---------- live runs from the node: ticker, console shot, bento ---------- */
const cells=$('#cells');cells.innerHTML=Array.from({length:120},()=>'<i></i>').join('');
const CE=[...cells.children];let ci=0;
const bars=$('#bbars');bars.innerHTML=Array.from({length:18},()=>'<i style="height:6%"></i>').join('');
const sigs=$('#bsigs');sigs.innerHTML='';
const tl=$('#btl');tl.innerHTML=Array.from({length:32},()=>'<i style="height:0"></i>').join('');
function bump(el,cls){el.classList.remove(cls);void el.offsetWidth;el.classList.add(cls)}
const seen=new Set();let firstPoll=true;
const srcName=r=>r.source==='sched'?'scheduled':r.source==='play'?'play':r.source==='mcp'?'mcp':r.source==='cli'?'cli':'api';
async function showRun(r){
 let rc=null;try{rc=await receipt(r.session)}catch{}
 const free=!!r.free,sig=rc&&rc.sig?hex(unb64(rc.sig)):'';
 const tv=$('#tv');tv.textContent=short(r.session)+' · '+srcName(r)+' · '+r.seconds+' s · '+(free?'free seconds':r.paid+' USDG')+(rc?' · ✓ signed':'');bump(tv,'sw');
 const c=CE[ci%CE.length];ci++;c.className='run';setTimeout(()=>c.className=free?'free':'ok',900);
 const sr=$('#shr'),d=document.createElement('div');d.innerHTML='<em>'+esc(r.session.slice(2,10))+'</em><span>'+esc(srcName(r))+' · '+r.seconds+' s · '+esc(sig.slice(0,14))+'…</span><b>✓ '+(free?'free':esc(r.paid))+'</b>';sr.prepend(d);while(sr.children.length>8)sr.lastChild.remove();
 countTo($('#bmeter'),r.seconds,0,'s');const bi=document.createElement('i');bi.style.height='0';bars.append(bi);bars.firstChild.remove();requestAnimationFrame(()=>bi.style.height=Math.max(6,Math.min(100,r.seconds/30*100))+'%');
 if(sig){const sd=document.createElement('div');sd.innerHTML='<span>'+esc(sig.slice(0,64))+'</span><b>✓ valid</b>';sigs.append(sd);while(sigs.children.length>7)sigs.firstChild.remove();setTimeout(()=>sd.classList.add('v'),500)}
 const T=[...tl.children],x=T[ci%T.length];x.className='n';x.style.height=(20+Math.min(60,r.seconds*2))+'%';setTimeout(()=>x.className='',700);
 doFlare()}
// zero stays a dash: before launch the preview shows no numbers instead of a row of zeros
const nz=(v,s)=>Number(String(v??0).replace(/,/g,''))>0?String(s??v):'—';
function paintStats(st){if(!st)return;
 const runs=st.today?st.today.sessions:0,K=[['#sk-bal',nz(st.deposited)],['#sk-free',nz(st.holders)],['#sk-runs',nz(runs)],['#sk-burn',nz(S.burned,S.burned.toLocaleString())]];
 for(const[q,v]of K){const e=$(q);if(e&&e.textContent!==String(v)){e.textContent=v;bump(e,'fl')}}
 const any=K.some(([,v])=>v!=='—'),tg=$('#sk-tag');if(tg){tg.className='tag '+(any?'live ok':'');tg.innerHTML=any?'<span class="dot"></span>live':'preview · pre-launch'}
 $('#bvb').textContent=nz(st.deposited,fmt(Number(st.deposited||0),2));$('#bburn').textContent=nz(S.burned,S.burned.toLocaleString());
 $('#btls').textContent=st.schedules+' running';$('#bhv').textContent=nz(st.holders);$('#bhr').style.strokeDashoffset=314*(1-Math.min(1,st.holders/50))}
async function poll(){const st=await loadStats();if(!st){$('#tv').textContent='node unreachable, retrying…';return}
 paintStats(st);const fresh=(st.recent||[]).filter(r=>!seen.has(r.session)).reverse();
 if(firstPoll){fresh.slice(-6).forEach(r=>seen.add(r.session));fresh.slice(0,-6).forEach(r=>seen.add(r.session));firstPoll=false;
  if(!st.recent||!st.recent.length){$('#tv').textContent='no runs yet · be the first on /play';return}
  for(const r of fresh.slice(-6))await showRun(r);return}
 for(const r of fresh){seen.add(r.session);await showRun(r)}}
