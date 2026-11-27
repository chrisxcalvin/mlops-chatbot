const SUGGEST=["How many books can I borrow from the library?","What happens if I miss the MSE?","Is there a dress code on exam days?","What fee concessions and scholarships are available?","What are the hostel rules?","What is the vision and mission of CHRIST?"];
const $=id=>document.getElementById(id);let busy=false;const hist=[];
const esc=s=>s.replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
function md(s){s=esc(s).replace(/\*\*(.+?)\*\*/g,"<b>$1</b>").replace(/\[(\d+)\]/g,'<sup class="cite">[$1]</sup>');
 return s.split("\n").map(l=>/^\s*[-•*] /.test(l)?'<div class="li">• '+l.replace(/^\s*[-•*] /,"")+"</div>":l).join("\n").replace(/<\/div>\n/g,"</div>")}
function showChips(){$("chips").innerHTML=SUGGEST.map(q=>`<button data-q="${q}">${q}</button>`).join("")}
const AVATAR={u:"/static/photo.png",b:"/static/photo2.png"};
function add(role,html){const row=document.createElement("div");row.className="msg "+role;
 const av=document.createElement("img");av.className="avatar";av.src=AVATAR[role];av.alt=role==="u"?"You":"Helpdesk bot";av.onerror=()=>{av.style.display="none"};
 const d=document.createElement("div");d.className="m "+role;d.innerHTML=html;row.append(av,d);$("msgs").append(row);$("msgs").scrollTop=1e9;return d}
function extras(r){const f=document.createDocumentFragment();
 if(r.sources&&r.sources.length){const s=document.createElement("details");s.className="src";
  s.innerHTML="<summary>📖 Sources ("+r.sources.length+")</summary>"+r.sources.map(x=>`<div><span class="tag">[${x.n}]</span><b>${esc(x.section)}</b> · p.${x.page}<br>${esc(x.snippet)}</div>`).join("");f.append(s)}
 if(r.id&&r.model!=="guardrail"){const b=document.createElement("div");b.className="fb";b.innerHTML=`Helpful? <button data-v="up">👍</button><button data-v="down">👎</button><span style="margin-left:auto">${r.latency_ms} ms</span>`;
  b.onclick=e=>{const v=e.target.dataset.v;if(!v)return;fetch("/api/feedback",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:r.id,vote:v})});b.querySelectorAll("button").forEach(x=>x.classList.toggle("on",x===e.target))};f.append(b)}
 return f}
async function ask(q){q=q.trim();if(!q||busy)return;busy=true;const w=$("welcome");if(w)w.remove();add("u",esc(q));
 const t=add("b",'<span class="dots"><span></span><span></span><span></span></span>');
 try{const r=await (await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:q,history:hist.slice(-6),model:curModel})})).json();
  t.innerHTML=md(r.answer);if(r.model&&r.model!=="guardrail"&&r.model!=="none"){const g=document.createElement("div");g.className="mtag";g.textContent="model: "+r.model;t.append(g)}t.append(extras(r));hist.push({role:"user",content:q},{role:"assistant",content:r.answer})}catch(e){t.textContent="Sorry, the helpdesk is unreachable right now. Please try again."}
 busy=false;$("msgs").scrollTop=1e9;$("input").focus()}
document.addEventListener("click",e=>{const c=e.target.closest("[data-q]");if(c)ask(c.dataset.q)});
$("form").onsubmit=e=>{e.preventDefault();const v=$("input").value;$("input").value="";ask(v)};
$("clear").onclick=()=>{location.reload()};
showChips();


/* ---- model picker (cards in the sidebar) ---- */
let curModel=null;
function renderModels(list){$("models").innerHTML=list.length?list.map(m=>`<button class="mcard ${m.id===curModel?"on":""}" data-m="${m.id}"><span class="radio"></span><span><div class="mname">${esc(m.label.replace(" (local)",""))}</div><div class="mmeta">${m.params} params${m.size_mb?" · "+m.size_mb+" MB":""} · on this PC</div></span></button>`).join(""):'<p class="hint">No local model downloaded yet - using offline quote mode.</p>';
 $("modelNote").textContent=curModel?"Runs locally on your CPU: private, no internet needed. Larger models answer better but take longer.":""}
let modelList=[];
function loadModels(){fetch("/api/models").then(r=>r.json()).then(d=>{modelList=d.models;if(!curModel||!modelList.some(m=>m.id===curModel))curModel=d.default;renderModels(modelList)}).catch(()=>{})}
$("models").onclick=e=>{const c=e.target.closest("[data-m]");if(c){curModel=c.dataset.m;renderModels(modelList)}};
loadModels();
/* ---- tabs ---- */
document.querySelectorAll(".tab[data-tab]").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab[data-tab]").forEach(x=>x.classList.toggle("on",x===b));
 $("tab-chat").hidden=b.dataset.tab!=="chat";$("tab-compare").hidden=b.dataset.tab!=="compare";if(b.dataset.tab==="compare")loadCompare();else loadModels()});
/* ---- comparison tab ---- */
const pct=x=>x==null?"–":Math.round(x*100)+"%";
const sec=x=>x==null?"–":x.toFixed(1)+" s";
const num=x=>x==null?"–":Math.round(x).toLocaleString();
const dec1=x=>x==null?"–":x.toFixed(1);
const has=(m,k)=>m[k]!==undefined&&m[k]!==null;
const metric=k=>e=>has(e.metrics,k)?e.metrics[k]:null;
const overall=m=>{const v=["fact_accuracy","faithfulness","citation_rate","abstain_rate"].filter(k=>has(m,k)).map(k=>m[k]);return v.reduce((a,b)=>a+b,0)/v.length};
const mname=e=>esc(e.label.replace(" (local)",""));
/* rows: [key, name, format, direction (1 higher is better, -1 lower is better, 0 neither), explanation] */
const SECTIONS=[
 {t:"Answer quality",rows:[
  ["fact_accuracy","Fact accuracy",pct,1,"Expected numbers, names and dates found in the answer"],
  ["exact_rate","Fully correct",pct,1,"Answers containing every expected fact"],
  ["faithfulness","Faithfulness",pct,1,"Statements backed by the retrieved handbook text"],
  ["relevancy","Answer relevancy",pct,1,"How close the answer is in meaning to the question"],
  ["citation_rate","Cites source",pct,1,"Answers with a [n] reference to a handbook passage"]]},
 {t:"Safety & honesty",rows:[
  ["abstain_rate","Admits “not in handbook”",pct,1,"Trick questions correctly declined"],
  ["hallucination_rate","Hallucination",pct,-1,"Trick questions answered anyway"],
  ["bad_number_rate","Invented numbers",pct,-1,"Answers with a number that is not in the retrieved text"]]},
 {t:"Speed & token usage",rows:[
  ["avg_latency_s","Average time",sec,-1,"Per answer"],
  ["tokens_per_sec","Tokens per second",dec1,1,"Generation speed"],
  ["avg_prompt_tokens","Prompt tokens",num,-1,"Question and handbook excerpts, per answer"],
  ["avg_completion_tokens","Output tokens",num,0,"Generated text, per answer"],
  ["avg_total_tokens","Total tokens",num,-1,"Per answer"],
  ["avg_answer_words","Answer length",num,0,"Words per answer"]]}];
const BADGES=[["fact_accuracy","Most accurate",1],["faithfulness","Most faithful",1],["abstain_rate","Most honest",1],["avg_latency_s","Fastest",-1],["avg_total_tokens","Fewest tokens",-1]];
/* ids of every model holding the best value (ties included); empty when there is nothing to tell apart */
function leaders(L,get,dir){const v=L.map(e=>[e.id,get(e)]).filter(x=>x[1]!=null);if(!dir||v.length<2)return new Set();
 const top=(dir>0?Math.max:Math.min)(...v.map(x=>x[1])),ids=v.filter(x=>x[1]===top).map(x=>x[0]);return new Set(ids.length<v.length?ids:[])}
function cards(L){const top=leaders(L,e=>overall(e.metrics),1),won=BADGES.map(([k,t,d])=>[t,leaders(L,metric(k),d)]);
 return `<div class="cards">${L.map(e=>`<div class="card ${top.has(e.id)?"top":""}"><h3>${mname(e)}</h3><div class="note">${esc(e.params||"")} params · ${e.size_mb?e.size_mb+" MB":"cloud"}</div><div class="score">${pct(overall(e.metrics))}<small>overall</small></div><div class="badges">${top.has(e.id)?'<span class="badge main">Best overall</span>':""}${won.filter(w=>w[1].has(e.id)).map(w=>`<span class="badge">${w[0]}</span>`).join("")}</div></div>`).join("")}</div>`}
function scoreTable(L){
 const row=([k,name,fmt,dir,help])=>{const best=leaders(L,metric(k),dir),max=fmt===pct?1:Math.max(...L.map(e=>metric(k)(e)||0),1e-9);
  return `<tr><td><b>${name}</b>${dir?` <span class="dir" title="${dir>0?"Higher":"Lower"} is better">${dir>0?"↑":"↓"}</span>`:""}<span class="mdesc">${help}</span></td>${L.map(e=>{const v=metric(k)(e);return `<td class="${best.has(e.id)?"best":""}"><span class="val">${fmt(v)}</span><div class="meter"><i style="width:${(v||0)/max*100}%"></i></div></td>`}).join("")}</tr>`};
 return `<div class="tblwrap"><table><thead><tr><th>Metric</th>${L.map(e=>`<th>${mname(e)}</th>`).join("")}</tr></thead>${SECTIONS.map(s=>`<tbody><tr class="grp"><th colspan="${L.length+1}">${s.t}</th></tr>${s.rows.map(row).join("")}</tbody>`).join("")}</table></div>
 <p class="note">★ best in row (ties share it) · ↑ higher is better · ↓ lower is better</p>`}
function answers(L){const maps=L.map(e=>new Map(e.details.map(x=>[x.q,x]))),qs=[...new Set(L.flatMap(e=>e.details.map(x=>x.q)))];
 const mark=x=>x?(x.ok?'<span class="ok">✔</span>':'<span class="bad">✘</span>'):"–";
 const col=(e,x)=>`<div class="acol"><h4>${mark(x)} ${mname(e)}</h4>${x?`<div class="atext">${md(x.answer||"(no answer / error)")}</div><div class="note">${x.latency_s}s${x.prompt_tokens?" · "+x.prompt_tokens+" in / "+x.completion_tokens+" out tokens":""}${x.faithfulness!=null?" · faithfulness "+pct(x.faithfulness):""}${x.bad_number?" · ⚠ number not in context":""}</div>`:'<div class="note">Not run on this question.</div>'}</div>`;
 return `<div class="tally">${L.map(e=>`<span><b>${mname(e)}</b> ${e.details.filter(x=>x.ok).length}/${e.details.length} correct</span>`).join("")}</div>
 <label class="only"><input type="checkbox" id="onlyMiss"> Show only questions where a model got it wrong</label>
 ${qs.map((q,i)=>{const R=maps.map(m=>m.get(q)),miss=R.some(x=>x&&!x.ok),trick=R.some(x=>x&&x.kind==="unanswerable");
  return `<details class="qa ${miss?"miss":""}"><summary><b>${i+1}. ${esc(q)}</b>${trick?' <span class="trick">trick question</span>':""}<span class="marks">${L.map((e,j)=>`<span>${mark(R[j])} ${mname(e)}</span>`).join("")}</span></summary><div class="ans">${L.map((e,j)=>col(e,R[j])).join("")}</div></details>`}).join("")}`}
let cmpView="scores";
function showView(){document.querySelectorAll(".seg").forEach(b=>b.classList.toggle("on",b.dataset.view===cmpView));document.querySelectorAll(".view").forEach(v=>v.hidden=v.dataset.view!==cmpView)}
$("cmp").onclick=e=>{const b=e.target.closest(".seg");if(b){cmpView=b.dataset.view;showView()}};
$("cmp").onchange=e=>{if(e.target.id==="onlyMiss")e.target.closest(".view").classList.toggle("onlymiss",e.target.checked)};
function loadCompare(){fetch("/api/compare").then(r=>r.json()).then(d=>{const L=d.models||[],box=$("cmp");
 if(!L.length){box.innerHTML='<h2>Model Comparison</h2><p class="sub">No results yet. Run <code>python -m eval.compare_models</code> in the project folder, then reopen this tab.</p>';return}
 const first=L[0],ran=L.map(e=>e.ran_at).sort().pop(),rc=L.find(e=>has(e.metrics,"context_recall"));
 box.innerHTML=`<h2>Model Comparison</h2>
 <p class="sub">${first.n_answerable} handbook questions + ${first.n_unanswerable} trick questions (answer not in the handbook). Every model gets the same retrieved passages and prompt (${esc(first.prompt_version)}). Local models are 4-bit quantised and run on this PC's CPU. Last run: ${esc(ran)}.</p>
 <div class="segs"><button class="seg" data-view="scores">Scores</button><button class="seg" data-view="answers">Answers</button></div>
 <div class="view" data-view="scores">${cards(L)}
 <p class="note"><b>Overall</b> is the average of fact accuracy, faithfulness, citation rate and admitting “not in handbook”.</p>
 ${scoreTable(L)}
 ${rc?`<p class="note"><b>Retrieval (identical for every model):</b> context recall ${pct(rc.metrics.context_recall)} (expected facts present in the retrieved passages), context precision ${pct(rc.metrics.context_precision)} (passages that were useful). High recall means mistakes come from the model, not the search.</p>`:""}</div>
 <div class="view" data-view="answers">${answers(L)}</div>`;showView()}).catch(()=>{$("cmp").innerHTML='<p class="sub">Could not load results.</p>'})}
