'use strict';
const $=id=>document.getElementById(id), all=s=>[...document.querySelectorAll(s)];
const paths={
 grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 settings:'M9 4l1-2h4l1 2 2 1 2 .1 2 3.5-1.3 1.8v3l1.3 2-2 3.5-2 .1-2 1-1 2h-4l-1-2-2-1-2-.1-2-3.5 1.3-2v-3L3 8.6l2-3.5L7 5z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
 sliders:'M3 6h4m4 0h10M3 18h4m4 0h10M3 12h10m4 0h4M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
 pc:'M2 4h20v13H2zM12 17v4M8 21h8',
 terminal:'M7 8l4 4-4 4m6 0h4M5 3h14q3 0 3 3v12q0 3-3 3H5q-3 0-3-3V6q0-3 3-3',
 air:'M6 19a10 10 0 1 1 12 0M8 16a6.5 6.5 0 1 1 8 0M10 13a3 3 0 1 1 4 0M12 16l4 6H8z',
 cpu:'M5 5h14v14H5z M9 9h6v6H9z M8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3M19 8h3m-3 4h3m-3 4h3',
 gpu:'M2 5h20v12H2zM5 17v3h12v-3M11 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0M14 9h5m-5 4h5',
 ram:'M2 6h20v11H2zM6 10v3m4-3v3m4-3v3m4-3v3M5 17v2m4-2v2m4-2v2m4-2v2',
 disk:'M2 14l3-10h14l3 10v5H2zM2 14h20M6 17h1m3 0h1',
 net:'M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8 16a6 6 0 0 1 8 0M12 20h.01',
 plus:'M4 12h16M12 4v16',x:'M5 5l14 14M19 5L5 19',arrow:'M9 5l7 7-7 7',
 upload:'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',send:'M2 10L22 2l-8 20-3-9zM11 13L22 2',
 file:'M5 2h9l5 5v15H5zM14 2v6h5M9 13h6m-6 4h6',
 copy:'M8 8h13v13H8zM15 5V2H2v13h3'
};
function icon(k){return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`}
all('[data-i]').forEach(e=>e.innerHTML=icon(e.dataset.i));

const esc=s=>String(s??'').replace(/[<>"'&]/g,k=>`&#${k.charCodeAt(0)};`);
const na=english?'Unavailable':'Недоступно', num=(v,d=1)=>Number(v.toFixed(d)).toLocaleString(english?'en-US':'ru-RU');
const fmt=(v,u='',d=0)=>v==null?na:num(v,d)+u;
const gb=v=>v==null?na:num(v/1073741824,1)+' ГБ';
const at=t=>new Date(t).toLocaleTimeString(english?'en-US':'ru-RU');
const date=t=>new Date(t*1000).toLocaleString(english?'en-US':'ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function bytes(n,unit=false){
 if(n==null)return na;
 const i=Math.min(3,Math.max(0,Math.floor(Math.log2(n||1)/10)));
 return num(n/1024**i,1)+' '+['Б','КБ','МБ','ГБ'][i]+(unit?'/с':'')
}
function countdown(s){
 if(s==null)return na;
 const t=Math.max(0,Math.ceil(s-Date.now()/1000)), pad=x=>String(x).padStart(2,'0');
 return t?(t>=86400?Math.floor(t/86400)+' дн. ':'')+[Math.floor(t/3600)%24,Math.floor(t/60)%60,t%60].map(pad).join(':'):'Ожидаем обновления'
}
let toastId;
function toast(s){
 if($('modal').open){$('modalMsg').textContent=s;return}
 $('toast').textContent=s;$('toast').hidden=false;clearTimeout(toastId);
 toastId=setTimeout(()=>$('toast').hidden=true,3600)
}
window.addEventListener('unhandledrejection',e=>toast(e.reason?.message||'Ошибка запроса'));
function dialog(title,html){
 $('modalTitle').textContent=title;$('body').innerHTML=html;$('modalMsg').textContent='';
 if(!$('modal').open)$('modal').showModal()
}
$('close').onclick=()=>$('modal').close();
let user,state,samples=[],span=60,screenId='home',lastRev=-1,polling=false,online=false;
let hidden=JSON.parse(localStorage.getItem('widgets')||'[]');
async function api(url,body){
 const r=await fetch('/api/'+url,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'X-Center':'1','Content-Type':'application/json'},body:JSON.stringify(body)});
 if(r.status===401){location.reload();throw Error('Подключитесь снова')}
 const result=await r.json().catch(()=>({error:'Ошибка сервера'}));
 if(!r.ok)throw Error(result.error||'Запрос не выполнен');
 return result
}
function page(id){
 screenId=id;all('section').forEach(el=>el.hidden=el.id!==id);
 all('nav button').forEach(el=>el.classList.toggle('selected',el.dataset.go===id));
 if(id==='air')$('badge').hidden=true;
 if(id==='home')draw();if(id==='lab')lab();
 window.scrollTo(0,0)
}
all('nav button').forEach(el=>el.onclick=()=>page(el.dataset.go));
all('[data-span]').forEach(b=>b.onclick=()=>{
 span=+b.dataset.span;samples=[];
 all('[data-span]').forEach(v=>v.classList.toggle('selected',v===b));poll()
});
const specs={
 cpu:['Процессор','#60b6ff',['cpu']],
 gpu:['Видеокарта','#b295ff',['gpu']],
 ram:['Оперативная память','#4de3bd',['ram']],
 disk:['Накопитель','#ffbf71',['read','write'],'#f07f88'],
 net:['Сеть','#64d9ff',['down','up'],'#778dff'],
 terminal:['Codex','#b9acff'],air:['AirLink','#78c3ff']
};
function build(){
 $('panels').innerHTML=Object.entries(specs).filter(([id])=>!hidden.includes(id)).map(([id,[label,color,keys,second]])=>{
 const title=`<div class="title"><i class="tile">${icon(id)}</i><div><h2>${label}</h2><small id="${id}Label"></small></div></div>`;
 return `<article class="card glass ${keys?(['cpu','gpu'].includes(id)?'large':''):'shortcut'}" style="--accent:${color};--second:${second||color}">`+
 (keys?`${title}<div id="${id}Value" class="values"></div><div class="chart"><canvas id="${id}Chart" aria-label="${label}"></canvas><div class="tip" hidden></div></div><div class="bottom" id="${id}Foot"></div>`:
 `<div class="spread">${title}<button class="square" aria-label="Открыть ${label}" data-page="${id==='air'?'air':'codex'}"><i>${icon('arrow')}</i></button></div><div id="${id}Foot"></div>`)+`</article>`
 }).join('');
 const cards=all('.card');
 if(innerWidth>900){
   const small=cards.filter(x=>!x.matches('.large,.shortcut'));
   if(small.length<3)small.forEach(x=>x.style.gridColumn=small.length===1?'1/-1':'span 3');
   for(const cls of ['large','shortcut']){
    const list=cards.filter(x=>x.classList.contains(cls));if(list.length===1)list[0].style.gridColumn='1/-1'
   }
 }else if(cards.length%2)cards.at(-1).style.gridColumn='1/-1';
 all('[data-page]').forEach(b=>b.onclick=()=>page(b.dataset.page));
 all('#panels canvas').forEach(canvas=>{
   canvas.onpointermove=e=>{canvas.cursor=(e.clientX-canvas.getBoundingClientRect().left)/canvas.clientWidth;draw()};
   canvas.onpointerleave=canvas.onpointercancel=()=>{canvas.cursor=null;draw()}
 });
 decorate();if(state)render()
}
$('edit').onclick=()=>{
 dialog('Виджеты',Object.entries(specs).map(([k,[label]])=>`<label class="row"><input type="checkbox" value="${k}" ${hidden.includes(k)?'':'checked'}>${label}</label>`).join('')+'<button class="primary full" id="saveWidgets">Готово</button>');
 $('saveWidgets').onclick=()=>{
   if(!all('#body :checked').length)return toast('Оставьте хотя бы один виджет');
   hidden=all('#body input:not(:checked)').map(x=>x.value);localStorage.setItem('widgets',JSON.stringify(hidden));build();$('modal').close()
 }
};
function draw(now=performance.now()){
 if(typeof now!=='number')now=performance.now();
 if(screenId!=='home'||!samples.length||document.hidden)return;
 const end=span>3600?samples.at(-1).t:Math.min(samples.at(-1).t,anchorTime+now-anchorDraw-1200),width=span*1000;
 let visible=samples;
 if(samples.length>900){
  visible=[];
  const stride=Math.ceil(samples.length/800);
  for(let i=0;i<samples.length-1;i+=stride)visible.push(samples[i]);
  visible.push(samples.at(-1))
 }
 for(const el of all('#panels canvas')){
  const id=el.id.replace('Chart',''), [,a,keys,b]=specs[id], w=el.clientWidth,h=el.clientHeight;
  if(!w||!h)continue;
  const scale=Math.min(2,devicePixelRatio||1),ctx=el.getContext('2d');

  if(el.width!==Math.round(w*scale)||el.height!==Math.round(h*scale)){el.width=Math.round(w*scale);el.height=Math.round(h*scale)}
  ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h);
  ctx.strokeStyle='#c9dfff20';ctx.lineWidth=1;ctx.setLineDash([3,5]);
  for(let i=0;i<4;i++){const y=5+(h-10)*i/3;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}
  ctx.setLineDash([]);
  let max=keys.length>1?1:100;
  if(keys.length>1)for(const d of visible)for(const k of keys)max=Math.max(max,d[k]||0);
  const x=d=>4+(w-9)*(1-(end-d.t)/width);
  keys.forEach((key,i)=>{
   const color=i?b:a,fill=ctx.createLinearGradient(0,0,0,h);
   fill.addColorStop(0,color+'66');fill.addColorStop(1,color+'04');
   let prev,first,px,py;
   function finish(){
    if(!prev)return;
    ctx.lineWidth=2;ctx.strokeStyle=color;ctx.stroke();
    ctx.lineTo(px,h);ctx.lineTo(first,h);ctx.closePath();ctx.fillStyle=fill;ctx.fill();prev=null
   }
   for(const d of visible){
    if(d[key]==null||prev&&d.t-prev.t>(span>3600?190000:Math.max(3200,Math.ceil(samples.length/800)*1600)))finish();
    if(d[key]==null)continue;
    let nx=x(d),ny=h-5-(h-10)*d[key]/max;
    const ahead=nx>w-5;
    if(ahead&&prev){ny=py+(ny-py)*Math.max(0,(w-5-px)/(nx-px));nx=w-5}
    if(prev){const mid=(nx+px)/2;ctx.bezierCurveTo(mid,py,mid,ny,nx,ny)}
    else{ctx.beginPath();ctx.moveTo(nx,ny);first=nx}
    px=nx;py=ny;prev=d;if(ahead)break
   }
   finish();
   if(samples.at(-1)[key]!=null){
    ctx.shadowColor=color;ctx.shadowBlur=0;ctx.fillStyle=color;ctx.beginPath();ctx.arc(px,py,3.2,0,7);ctx.fill();ctx.shadowBlur=0
   }
  });
  const tip=el.nextElementSibling;tip.hidden=el.cursor==null;
  if(!tip.hidden){
   const pos=el.cursor*w,d=samples.reduce((m,p)=>Math.abs(x(p)-pos)<Math.abs(x(m)-pos)?p:m);
   tip.textContent=at(d.t)+'\n'+keys.map(k=>keys.length===1?fmt(d[k],'%',1):bytes(d[k],true)).join(' / ');
   tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x(d)-tip.offsetWidth/2))+'px';
   ctx.fillStyle='#fff7';ctx.fillRect(x(d),0,1,h)
  }
 }
}
const meter=n=>`<div class="line"><span style="width:${Math.min(100,n||0)}%"></span></div>`;
function stat(v){return v==null?`<small>${na}</small>`:`<div class="stat">${num(v)}<em>%</em></div>`}
function dual(one,two,v1,v2){
 return [[one,v1],[two,v2]].map(([k,v])=>`<div><small>${k}</small><div class="stat">${bytes(v,true).replace(' ',' <em>')}${v==null?'':'</em>'}</div></div>`).join('')
}
function render(){
 const s=state.latest||{},info=state.info,q=state.quotas;
 $('host').textContent=info.pc;$('clock').textContent=s.t?at(s.t):'Сбор данных…';
 $('history').textContent=`История с ${samples.length?at(samples[0].t):'…'} · обновление раз в секунду`;
 $('address').textContent=state.url||'Локальная сеть недоступна';
 const card=(id,label,html,foot)=>{
  if(!$(id+'Label'))return;
  if($(id+'Label').textContent!==(label||na))$(id+'Label').textContent=label||na;
  if($(id+'Value'))update($(id+'Value'),html);
  update($(id+'Foot'),foot)
 };
 const spread=(l,r)=>`<div class="spread"><small>${l}</small><b>${r}</b></div>`;
 const ghz=v=>v?fmt(v/1000,' ГГц',2):na;
 card('cpu',info.cpu?.replace(/\(R\)|\(TM\)| CPU @.*/g,''),stat(s.cpu)+`<b title="Частота по данным Windows">${ghz(s.mhz)}</b>`,
 `<div class="cores">${s.cores?.map((v,i)=>`<div><small>CPU ${i}</small>${fmt(v,'%')}${meter(v)}</div>`).join('')||na}</div>`);
 card('gpu',info.gpu,stat(s.gpu)+`<b>${fmt(s.temp,' °C')} &nbsp; <small>${fmt(s.graphics,' МГц')}</small></b>`,
 spread('Видеопамять',gb(s.vram)+' / '+gb(s.capacity))+meter(s.capacity?s.vram/s.capacity*100:0)+`<small>Частота памяти · ${fmt(s.memory,' МГц')}</small>`);
 card('ram',gb(s.total)+' · RAM',stat(s.ram)+`<b>${gb(s.used)}</b>`,spread('Свободно',s.total?gb(s.total-s.used):na));
 card('disk',info.disk,dual('Чтение','Запись',s.read,s.write),spread('Всего',s.read!=null&&s.write!=null?bytes(s.read+s.write,true):na));
 card('net',info.adapter,dual('Приём','Отдача',s.down,s.up),spread('Всего',s.down!=null&&s.up!=null?bytes(s.down+s.up,true):na));
 for(const k of ['disk','net'])$(k+'Value')?.classList.add('dual');
 const slots=[['300','5 часов'],['10080','7 дней']];
 const left=k=>{const v=q.values[k];return v&&(!v.reset||v.reset>Date.now()/1000)?v.left:null};
 card('terminal','Осталось',null,'<div class="row">'+slots.map(([k,t])=>`<div>${spread(t,fmt(left(k),'%',1))}${meter(left(k))}</div>`).join('')+'</div>');
 const others=state.devices.filter(d=>d.id!==user.id);
 card('air',`${others.filter(d=>d.online).length} в сети · ${others.length} подключено`,null,
 `<div class="spread"><small class="clip">${esc(user.id==='pc'?state.url||'Нет подключения':user.name)}</small>`+
 (user.id==='pc'?'<button class="link" id="quickPair">+ Устройство</button>':'<button class="link" id="quickSend">Отправить</button>')+'</div>');
 if($('quickPair'))$('quickPair').onclick=pair;
 if($('quickSend'))$('quickSend').onclick=()=>page('air');
 $('source').textContent=q.manual?'Ручной ввод':q.busy?'Проверяем Codex…':Object.keys(q.values).length?'Codex App Server · '+at(q.updated*1000):'Нет данных Codex · доступен ручной ввод на ПК';
 update($('budgets'),slots.map(([k,t],i)=>{
  const reset=q.values[k]?.reset;
  return `<article class="glass quota" style="--accent:${i?'#b49aff':'#6db5ff'};--pct:${left(k)||0}%"><h3>${t}</h3>
   <div class="ring"><div>${stat(left(k))}<small>осталось</small></div></div><small>До сброса</small><h2>${countdown(reset)}</h2><p class="note">${reset?date(reset):'Дата неизвестна'}</p></article>`
 }).join(''));
 refreshLab();if(span>3600||!animating)draw()
}
$('quotaEdit').onclick=()=>{
 if(!state)return toast('Нет связи с ПК');
 dialog('Источник лимитов',`<button id="auto" class="full">Получить из Codex CLI</button><h3>Ввести вручную</h3><p class="note">Остаток в процентах и местное время сброса. Можно заполнить только одно окно.</p>`+
 [['300','5 часов'],['10080','7 дней']].map(([k,t])=>{
   const v=state.quotas.values[k],d=v?.reset?new Date(v.reset*1000):null;
   const val=d?new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16):'';
   return `<label>${t}</label><div class="row"><input type="number" placeholder="%" min="0" max="100" id="left${k}" value="${v?.left??''}"><input type="datetime-local" id="reset${k}" value="${val}"></div>`
 }).join('')+'<button class="full primary" id="manual">Сохранить</button>');
 async function set(manual){await api('settings',{manual});$('modal').close();poll()}
 $('auto').onclick=()=>set(null);
 $('manual').onclick=()=>{
  const vals={};
  for(const k of ['300','10080']){
   const v=$('left'+k).value,d=$('reset'+k).value;
   if(!v&&!d)continue;
   if(!v||+v<0||+v>100||!d)return toast('Проверьте процент и дату для каждого окна');
   vals[k]={left:+v,reset:Math.floor(+new Date(d)/1000)}
  }
  if(!Object.keys(vals).length)return toast('Заполните хотя бы одно окно');
  return set(vals)
 }
};
async function poll(){
 if(polling||!user||document.hidden)return;
 const sent=performance.now();
 polling=true;
 try{
  const prevSpan=span, since=samples.at(-1)?.t||0;
  const next=await api(`state?span=${span}&since=${since}`);latency=Math.round(performance.now()-sent);
  if(span!==prevSpan)return;
  state=next;samples.push(...state.samples);
  if(next.samples.length){
   const t=samples.at(-1).t;
   if(!anchorTime||Math.abs(t-(anchorTime+performance.now()-anchorDraw))>1300||!since){anchorTime=t;anchorDraw=performance.now()}
  }
  if(span>3600&&!samples.length&&next.latest)samples.push(next.latest);
  if(!animating)requestAnimationFrame(frame);
  if(samples.length){let end=samples.at(-1).t;while(samples.length&&samples[0].t<end-1000*span)samples.shift()}
  online=true;render();await airUpdate()
 }catch(e){online=false;console.warn(e)}
 finally{
  polling=false;$('lost').hidden=online;$('status').textContent=online?'В сети':'Нет связи';$('status').classList.toggle('off',!online)
 }
}
async function boot(){
 const fragment=new URLSearchParams(location.hash.slice(1));
 history.replaceState(null,'',location.pathname);
 try{
  if(fragment.has('pc'))await api('login',{code:fragment.get('pc')});
  const hello=await api('hello');
  if(!hello.me){
   $('welcome').textContent=hello.local?'Откройте приложение через значок в трее или start.bat.':'В Windows откройте AirLink и нажмите «Подключить».';
   if(!hello.local){
     $('loginForm').hidden=false;$('pass').value=fragment.get('pair')||'';
     $('deviceName').value=/iPhone/.test(navigator.userAgent)?'iPhone':navigator.maxTouchPoints>1?'iPad':'Браузер';
     $('loginForm').onsubmit=async e=>{e.preventDefault();await api('login',{code:$('pass').value,name:$('deviceName').value});location.reload()}
   }
   return
  }
  user=hello.me;document.body.classList.toggle('mobile',!hello.local);
  $('startup').hidden=true;$('shell').hidden=false;
  build();await poll();setInterval(poll,1000);document.addEventListener('visibilitychange',poll);
  let resize,breakpoint=innerWidth>900;window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(()=>{if(breakpoint!==(innerWidth>900)){breakpoint=innerWidth>900;build()}else draw()},120)})
 }catch(e){$('welcome').textContent=e.message;$('retry').hidden=false;$('retry').onclick=()=>location.reload()}
}
