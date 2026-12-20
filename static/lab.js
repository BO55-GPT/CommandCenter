'use strict';
let anchorTime=0,anchorDraw=0,animating=false,lastFrame=0,latency=0,details={},table=[],sortBy=0,reverse=false;
const cache=new WeakMap();
function update(el,html){
 if(cache.get(el)===html)return;
 cache.set(el,html);
 const tpl=document.createElement('template');tpl.innerHTML=html;
 function sync(a,b){
  if(a.nodeType===3){if(a.data!==b.data)a.data=b.data;return}
  if(a.childNodes.length!==b.childNodes.length||[...a.childNodes].some((n,i)=>n.nodeName!==b.childNodes[i].nodeName)){
    a.replaceChildren(...b.childNodes);return
  }
  if(b.attributes)for(const attr of b.attributes)if(a.getAttribute(attr.name)!==attr.value)a.setAttribute(attr.name,attr.value);
  for(let i=0;i<b.childNodes.length;i++)sync(a.childNodes[i],b.childNodes[i])
 }
 sync(el,tpl.content)
}
function frame(t){
 animating=false;
 if(document.hidden||screenId!=='home'||span>3600||!online)return;
 if(t-lastFrame>=(prefs.fps===15?65:15)){draw(t);lastFrame=t}
 animating=true;requestAnimationFrame(frame)
}
const prefs=JSON.parse(localStorage.getItem('display')||'{}');
function appearance(){
 document.documentElement.dataset.theme=prefs.theme||'dark';
 document.documentElement.style.setProperty('--tone',prefs.color||'#79ddcc');
 document.documentElement.style.setProperty('--glass',String(prefs.opacity||.88));
 document.documentElement.style.setProperty('--motion',prefs.fps===15?'0s':'.18s');
 document.body.classList.toggle('dim',!!prefs.dim);
 localStorage.setItem('display',JSON.stringify(prefs))
}
appearance();
const defaults={Standard:[],Gaming:['disk','terminal','air'],Hardware:['terminal','air'],Thermal:['ram','net','disk','terminal','air'],Minimal:['terminal','air','net','disk','ram'],Tablet:['terminal'],Developer:['disk','net'],OLED:[]};
let layout=JSON.parse(localStorage.getItem('layout')||'{}');
function saveLayout(){
 localStorage.setItem('layout',JSON.stringify(layout));localStorage.setItem('widgets',JSON.stringify(hidden))
}
function decorate(){
 for(const card of all('.card')){
  const id=card.querySelector('.title small').id.slice(0,-5);
  card.dataset.key=id;card.style.order=(layout.order||Object.keys(specs)).indexOf(id);
  if(layout.wide?.includes(id))card.style.gridColumn='1/-1';
  const plot=card.querySelector('canvas');
  if(plot){
   plot.tabIndex=0;
   plot.onclick=()=>inspectChart(id);
   plot.onkeydown=e=>{if(e.key==='Enter')inspectChart(id)}
  }
 }
}
const editBase=$('edit').onclick;
$('edit').onclick=()=>{
 editBase();
 $('body').insertAdjacentHTML('afterbegin',`<label>Профиль<select id="profile">${Object.keys(defaults).map(k=>`<option ${layout.name===k?'selected':''}>${k}</option>`).join('')}</select></label><small>Перетащите строки или используйте стрелки. ↔ растягивает виджет на всю ширину.</small><div id="order"></div>`);
 $('body').insertAdjacentHTML('beforeend',`<button id="reset" class="full">Сбросить расположение</button><div class="row"><button id="saveProfile" class="full">Экспорт</button><button id="loadProfile" class="full">Импорт</button><input id="profileFile" type="file" accept=".json" hidden></div><h3>Экран</h3>
 <label>Тема<select id="theme"><option value="dark">Графит</option><option value="oled">OLED</option></select></label>
 <div class="row"><label>Акцент<input type="color" id="color"></label><label>Плотность стекла<input id="opacity" type="range" min="55" max="100"></label></div>
 <label class="row"><input type="checkbox" id="eco">Экономия энергии · 15 кадров/с</label>
 <label class="row"><input type="checkbox" id="dim">Уменьшить яркость</label>
 <button id="tablet" class="full">На весь экран</button>`);
 $('saveProfile').onclick=()=>{
  const data={name:$('profile').value,order:all('#order input').map(f=>f.value),hidden:all('#order input:not(:checked)').map(f=>f.value),wide:[...wide]};
  const u=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));save(u,'Dashboard.json');setTimeout(()=>URL.revokeObjectURL(u),10000)
 };
 $('loadProfile').onclick=()=>$('profileFile').click();
 $('profileFile').onchange=async e=>{
  try{
   const f=e.target.files[0];if(f.size>10000)throw Error();
   const {name,order,hidden:off,wide:large}=JSON.parse(await f.text());
   if(!Object.hasOwn(defaults,name)||![order,off,large].every(a=>Array.isArray(a)&&a.every(x=>typeof x==='string'&&Object.hasOwn(specs,x))&&a.length===new Set(a).size)||order.length!==Object.keys(specs).length||off.length>=order.length)throw Error();
   layout={name,order,hidden:off,wide:large};hidden=off;saveLayout();localStorage.setItem('preset'+name,JSON.stringify(layout));build();$('modal').close()
  }catch{toast('Проверьте файл профиля')}
 };
 const labels=all('#body label.row').filter(l=>l.querySelector('input[value]'));
 const wide=new Set(layout.wide||[]);
 let moving;
 for(const k of layout.order||Object.keys(specs)){
  const l=labels.find(l=>l.firstElementChild.value===k);if(!l)continue;
  $('order').append(l);l.draggable=true;
  l.ondragstart=()=>moving=l;l.ondragover=e=>e.preventDefault();
  l.ondrop=e=>{e.preventDefault();if(moving)$('order').insertBefore(moving,l)};
  for(const [text,fn] of [['↑',()=>{if(l.previousElementSibling)l.before(l.previousElementSibling,l)}],['↓',()=>{if(l.nextElementSibling)l.nextElementSibling.after(l)}],['↔',b=>{if(wide.has(k))wide.delete(k);else wide.add(k);b.classList.toggle('wide',wide.has(k))}]]){
   const b=document.createElement('button');b.textContent=text;b.className='square'+(text==='↔'&&wide.has(k)?' wide':'');
   b.onclick=e=>{e.preventDefault();if(text==='↑'&&l.previousElementSibling)l.previousElementSibling.before(l);else fn(b)};l.append(b)
  }
 }
 $('profile').onchange=()=>{
  const name=$('profile').value;
  layout=JSON.parse(localStorage.getItem('preset'+name)||'null')||{name,hidden:defaults[name]};
  hidden=layout.hidden;prefs.theme=name==='OLED'?'oled':'dark';appearance();saveLayout();build();$('edit').onclick()
 };
 $('saveWidgets').onclick=()=>{
  const fields=all('#order input');
  if(!fields.some(f=>f.checked))return toast('Выберите виджет');
  hidden=fields.filter(f=>!f.checked).map(f=>f.value);
  layout={name:$('profile').value,order:fields.map(f=>f.value),wide:[...wide],hidden};
  localStorage.setItem('preset'+layout.name,JSON.stringify(layout));saveLayout();build();$('modal').close()
 };
 $('reset').onclick=()=>{localStorage.removeItem('preset'+$('profile').value);layout={};hidden=[];saveLayout();build();$('modal').close()};
 $('theme').value=prefs.theme||'dark';$('color').value=prefs.color||'#79ddcc';$('opacity').value=(prefs.opacity||.88)*100;
 $('eco').checked=prefs.fps===15;$('dim').checked=!!prefs.dim;
 for(const k of ['theme','color','opacity','eco','dim'])$(k).oninput=()=>{
  Object.assign(prefs,{theme:$('theme').value,color:$('color').value,opacity:+$('opacity').value/100,fps:$('eco').checked?15:60,dim:$('dim').checked});appearance()
 };
 $('tablet').onclick=async()=>{
  $('modal').close();
  if(document.fullscreenElement)await document.exitFullscreen();
  else if(document.fullscreenEnabled)await document.documentElement.requestFullscreen();
  else return toast('В Safari добавьте страницу на экран «Домой»');
  if(document.fullscreenElement&&navigator.wakeLock)await navigator.wakeLock.request('screen').catch(()=>{})
 }
};
function plot(series,unit){
 $('summary').textContent=na;$('reading').textContent='';
 const canvas=$('detail'),ctx=canvas.getContext('2d');
 canvas.width=1000;canvas.height=320;
 const vals=series.map(v=>v[1]).filter(x=>x!=null);
 if(!vals.length)return;
 const high=Math.max(...vals),low=Math.min(...vals);
 $('summary').textContent=`Мин. ${num(low)} · Среднее ${num(vals.reduce((a,b)=>a+b)/vals.length)} · Макс. ${num(high)} ${unit}`;
 ctx.strokeStyle='#79ddcc';ctx.lineWidth=3;ctx.beginPath();
 const start=series[0][0],duration=series.at(-1)[0]-start||1;
 let prev;
 for(const [t,v] of series){
  if(v==null){prev=null;continue}
  const x=8+984*(t-start)/duration,y=305-290*(v-low)/(high-low||1);
  if(!prev||t-prev>Math.max(3500,2*duration/series.length))ctx.moveTo(x,y);else ctx.lineTo(x,y);prev=t
 }
 ctx.stroke();
 canvas.onpointermove=e=>{
  const time=start+duration*e.offsetX/canvas.clientWidth;
  const [t,v]=series.reduce((a,b)=>Math.abs(a[0]-time)<Math.abs(b[0]-time)?a:b);
  $('reading').textContent=at(t)+' · '+fmt(v,unit,2)
 };
 $('reading').textContent=at(start)+' — '+at(start+duration)
}
function inspectChart(id){
 const keys=specs[id][2];
 dialog(specs[id][0],`<select id="series">${keys.map(k=>`<option value="${k}">${labels[k]?.[0]||k}</option>`).join('')}</select><p id="summary"></p><canvas id="detail"></canvas><small id="reading"></small><button class="full" id="csv">Сохранить CSV</button>`);
 const refresh=()=>{const k=$('series').value;plot(samples.map(s=>[s.t,s[k]]),labels[k]?.[1]||'')};
 $('series').onchange=refresh;refresh();
 $('csv').onclick=()=>downloadCSV([['Time',...keys],...samples.map(s=>[new Date(s.t).toISOString(),...keys.map(k=>s[k])])])
}
function downloadCSV(rows){
 const data=rows.map(r=>r.map(v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n');
 const url=URL.createObjectURL(new Blob(['\ufeff'+data],{type:'text/csv'}));save(url,'CommandCenter.csv');setTimeout(()=>URL.revokeObjectURL(url),20000)
}
const labels={
 cpu:['Процессор','%'],gpu:['Графика','%'],temp:['Температура GPU','°C'],ram:['Память','%'],mhz:['Частота CPU',' МГц'],graphics:['Ядро GPU',' МГц'],memory:['Память GPU',' МГц'],vram:['VRAM',' Б'],watts:['Мощность GPU',' Вт'],fan:['Вентилятор GPU','%'],encoder:['Кодирование','%'],decoder:['Декодирование','%'],throttle:['Термолимит GPU',''],swap:['Подкачка',' Б'],processes:['Процессы',''],read:['Чтение',' Б/с'],write:['Запись',' Б/с'],down:['Приём',' Б/с'],up:['Отдача',' Б/с']
};
const units={Temperature:' °C',Power:' Вт',Voltage:' В',Clock:' МГц',Load:'%',Fan:' об/мин',Control:'%'};
function renderTable(head,rows){
 const q=$('filter').value.toLowerCase();
 rows=rows.filter(r=>r.join(' ').toLowerCase().includes(q));
 rows.sort((a,b)=>String(a[sortBy]??'').localeCompare(String(b[sortBy]??''),'ru',{numeric:true})*(reverse?-1:1));
 table=[head,...rows];
 update($('rows'),`<table><thead><tr>${head.map((h,i)=>`<th><button data-sort="${i}">${esc(h)}${sortBy===i?reverse?' ↓':' ↑':''}</button></th>`).join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(v=>`<td>${esc(v??na)}</td>`).join('')+'</tr>').join('')}</tbody></table>`+(rows.length?'':'<p>Нет доступных показаний</p>'));
 all('[data-sort]').forEach(b=>b.onclick=()=>{reverse=sortBy===+b.dataset.sort&&!reverse;sortBy=+b.dataset.sort;lab()})
}
let lastFetch=0;
async function lab(){
 if(screenId!=='lab'||!state)return;
 const m=$('mode').selectedIndex;
 if(m>=3&&user.id!=='pc')return;
 if(m>=3&&m<=5&&performance.now()-lastFetch>1800){lastFetch=performance.now();details=await api('inspector');if(m!==$('mode').selectedIndex)return}
 if(!$('rows'))$('labContent').innerHTML='<div id="tools"></div><div id="rows"></div>';
 const s=state.latest||{},info=state.info;
 if(m<=2){
  const rows=[];
  for(const [k,[name,u]] of Object.entries(labels)){
   if(m===1&&k!=='temp'||m===2&&!['watts','fan'].includes(k))continue;
   const values=samples.map(v=>v[k]).filter(v=>v!=null);
   const show=v=>v==null?na:u===' Б'?gb(v):u===' Б/с'?bytes(v,true):fmt(v,u,1);
   rows.push([name,show(s[k]),show(values.length?Math.min(...values):null),show(values.length?values.reduce((a,b)=>a+b)/values.length:null),show(values.length?Math.max(...values):null),['temp','graphics','memory','vram','gpu','encoder','decoder','throttle','watts','fan'].includes(k)?'NVML':k==='mhz'?'Windows':'psutil',s.t?at(s.t):na])
  }
  for(const [name,v] of Object.entries(state.extra)){
   if(m===1&&v.kind!=='Temperature'||m===2&&!['Power','Fan','Voltage','Control'].includes(v.kind))continue;
   rows.push([name,fmt(v.value,units[v.kind],2),'—','—','—',v.kind,at(v.time*1000)])
  }
  update($('tools'),`<p class="note">Статистика за выбранный период на экране «Обзор». ${Object.keys(state.extra).length?'':'Нет показаний WMI от LibreHardwareMonitor, OpenHardwareMonitor или накопителей.'}</p>`);
  if(m===1||m===2){
   const key=m===1?'temp':'watts';
   if(!$(key+'History'))$('tools').insertAdjacentHTML('beforeend','<button class="full" id="'+key+'History">GPU · '+labels[key][0]+'</button>');
   $(key+'History').onclick=()=>{dialog(labels[key][0],'<p id="summary"></p><canvas id="detail"></canvas><small id="reading"></small>');plot(samples.map(s=>[s.t,s[key]]),labels[key][1])}
  }
  renderTable(['Показатель','Сейчас','Мин.','Среднее','Макс.','Источник / тип','Время'],rows)
 }else if(m===3){
  const rows=[];
  for(const [group,items] of Object.entries(details.inventory||{}))for(const item of [items].flat())for(const [k,v] of Object.entries(item||{}))if(v!=null)rows.push([group,k,v]);
  for(const [path,total,free] of state.volumes)rows.push(['Диск',path,gb(free)+' свободно из '+gb(total)]);
  renderTable(['Узел','Характеристика','Значение'],rows);
  update($('tools'),`<p>${info.physical} ядер · ${info.logical} потоков · ${Math.floor((Date.now()/1000-info.boot)/3600)} ч с запуска</p>`)
 }else if(m===4){
  renderTable(['Процесс','PID','CPU %','RAM МиБ','Ввод-вывод Б/с','Время, с'],(details.processes||[]).map(p=>[p.name,p.pid,p.cpu,Math.round(p.ram/1048576),p.io,p.seconds]))
 }else if(m===5){
  const sessions=details.sessions||[],point=details.current?.points?.at(-1);
  update($('tools'),`<p>${esc(details.status)} ${point?point.fps+' FPS · '+point.ms+' мс':''}</p>`+(details.available?'<button id="record" class="full">'+(details.running?'Остановить':'Выбрать процесс')+'</button>':'')+sessions.map((r,i)=>`<button class="full" data-report="${i}">${esc(r.name)} · ${date(r.start)}</button>`).join(''));
  if($('record'))$('record').onclick=async()=>{
   if(details.running)return api('capture',{pid:null});
   dialog('Запись PresentMon','<select id="game">'+details.processes.map(p=>`<option value="${p.pid}">${esc(p.name)} · ${p.pid}</option>`).join('')+'</select><button class="primary full" id="begin">Начать</button>');
   $('begin').onclick=async()=>{await api('capture',{pid:+$('game').value});$('modal').close()}
  };
  all('[data-report]').forEach(b=>b.onclick=async()=>{
   const r=await api('report/'+b.dataset.report);
   dialog(r.name,'<select id="measure"><option>fps</option><option>ms</option><option>cpu</option><option>gpu</option><option>temp</option><option>watts</option></select><p id="summary"></p><canvas id="detail"></canvas><small id="reading"></small><button class="full" id="csv">CSV</button>');
   $('measure').onchange=()=>plot(r.points.map(p=>[p.t*1000,p[$('measure').value]]),$('measure').value);$('measure').onchange();
   $('csv').onclick=()=>downloadCSV([Object.keys(r.points[0]||{}),...r.points.map(Object.values)])
  });
  renderTable(['Игра','Секунды','Средний FPS','Мин.','Макс.','1% low','0,1% low'],sessions.map(r=>[r.name,r.duration,r.avg,r.minimum,r.maximum,r.low,r.rare]))
 }else if(m===7){
  const devices=await api('batteries');
  if($('mode').selectedIndex!==7)return;
  update($('tools'),'<button id="batteryKey" class="full">Ключ для «Команд» iOS</button>'+devices.map((d,i)=>'<button class="link" data-bat="'+i+'">'+esc(d.name)+' · история и доступ</button>').join(''));
  $('batteryKey').onclick=async()=>{
   const name=prompt('Имя устройства. Повторный выпуск заменит прежний ключ.');
   if(!name)return;
   const {key}=await api('battery-key',{name});
   dialog('Отправка заряда','<p>В «Командах» отправляйте POST на '+esc(state.url)+'/api/battery с полем JSON level (0–100). Значение заголовка Authorization показано один раз.</p><input readonly value="Bearer '+esc(key)+'">')
  };
  all('[data-bat]').forEach(b=>b.onclick=()=>{
   const d=devices[+b.dataset.bat];
   dialog(d.name,'<p id="summary"></p><canvas id="detail"></canvas><small id="reading"></small><button class="full" id="removeKey">Отозвать ключ</button>');
   plot(d.history.map(([t,v])=>[t*1000,v]),'%');
   $('removeKey').onclick=async()=>{await api('battery-key',{name:d.name,remove:true});$('modal').close()}
  });
  renderTable(['Устройство','Заряд','Заряжается','Обновлено'],devices.map(d=>{
   const [t,v,on]=d.history.at(-1)||[];
   return [d.name,fmt(v,'%'),on==null?na:on?'Да':'Нет',t?date(t):na]
  }))
 }else{
  update($('tools'),`<p>Ответ панели за ${latency} мс</p>`);
  renderTable(['Адаптер','Приём','Отдача','Получено','Отправлено'],Object.entries(state.network).map(([k,a])=>[k,...a.map((n,i)=>bytes(n,i<2))]))
 }
}
$('mode').onchange=()=>{sortBy=0;reverse=false;lastFetch=-Infinity;$('filter').value='';$('labContent').replaceChildren();lab()};
$('filter').oninput=lab;$('export').onclick=()=>downloadCSV(table);
function refreshLab(){
 if(screenId==='lab')lab();
 if(screenId==='codex')update($('usage'),state.quotasHistory.slice().reverse().map(([t,q])=>`<p class="note">${at(t*1000)} · использовано ${['300','10080'].map(k=>q[k]?fmt(100-q[k].left,'%'):na).join(' / ')}</p>`).join(''));
}
