'use strict';
let kind='file', files=[], active, peers='', records=[], ticket, pairingTime;
const kinds={text:'Текст',code:'Код',prompt:'Промпт',link:'Ссылка',file:'Файл'};
async function pair(){
 if(!state?.url)return toast('Нет доступной локальной сети. Перезапустите приложение после подключения к Wi-Fi.');
 ticket=await api('pair',{});
 dialog('Подключить устройство',`<p>Откройте камеру на устройстве в той же сети Wi-Fi и отсканируйте QR-код.</p>
 <img id="qr" src="/api/qr?t=${Date.now()}" alt="QR-код подключения"><div class="pin">${ticket.code.slice(0,4)} ${ticket.code.slice(4)}</div>
 <center><small id="expiry"></small></center>
 <p class="note">Или откройте <b>${esc(state.url)}</b> в Safari и введите код. При предупреждении о локальном сертификате проверьте адрес и отпечаток SHA-256.</p><p id="hash">${esc(state.fingerprint)}</p>
 <button class="full" id="renew">Новый код</button>`);
 pairingTime=Date.now();
 $('renew').onclick=pair;tick()
}
function tick(){
 if(!ticket||!$('expiry'))return;
 const remaining=Math.ceil(ticket.expires-Date.now()/1000);
 $('expiry').textContent=remaining>0?'Осталось '+remaining+' с · одно подключение':'Код истёк';
 if(remaining<=0){$('qr').hidden=true;ticket=null}
}
setInterval(tick,1000);
$('modal').addEventListener('close',()=>{
 if(ticket){ticket=null;api('pair',{cancel:true}).catch(()=>{})}
});
$('address').onclick=pair;
all('.pair').forEach(b=>b.onclick=pair);
$('settings').onclick=()=>{
 if(!state)return toast('Нет связи с ПК');
 const devices=state.devices.filter(x=>x.id!=='pc');
 dialog('Настройки',`<p class="note">${esc(user.name)} · ${esc(state.info.pc)}</p>
 <button id="language" class="full">English / Русский</button>
 <button id="choose" class="full">Настроить виджеты</button>`+
 (user.id==='pc'?`<h3>AirLink</h3><div class="spread"><small>${esc(state.url||na)}</small><button class="link" id="newDevice">Подключить</button></div>
 <button class="full" id="alerts">Пороги уведомлений</button>
 <label>Папка для входящих файлов<input id="folder" value="${esc(state.folder)}"></label><button class="full" id="saveFolder">Сохранить папку</button>
 <h3>Доверенные устройства</h3><p class="note">Автокопирование заменяет содержимое буфера Windows. Включайте только для своих устройств.</p>`+
 devices.map(d=>`<div class="entry"><div class="spread"><button class="link device" data-rename="${d.id}">${esc(d.name)}</button><button class="link" data-revoke="${d.id}">Отключить</button></div><label class="row"><input type="checkbox" data-auto="${d.id}" ${d.auto?'checked':''}>Автокопирование текста</label></div>`).join(''):
 '<p>Чтобы добавить приложение на экран «Домой», в Safari нажмите «Поделиться» и выберите «На экран Домой».</p>'));
 $('language').onclick=()=>{localStorage.setItem('lang',english?'ru':'en');location.reload()};
 $('choose').onclick=$('edit').onclick;
 if(user.id!=='pc')return;
 $('newDevice').onclick=pair;
 $('alerts').onclick=()=>{
  const keys={temp:'Температура GPU, °C',ram:'Занято RAM, %',battery:'Остаток заряда, %',quota:'Остаток Codex, %'};
  dialog('Уведомления Windows','<p>0 отключает оповещение. Повтор через 30 минут.</p>'+Object.entries(keys).map(([k,t])=>'<label class="spread">'+t+'<input type="number" min="0" max="120" id="alert'+k+'" value="'+(state.alerts[k]||0)+'"></label>').join('')+'<button id="applyAlerts" class="primary full">Сохранить</button>');
  $('applyAlerts').onclick=async()=>{await api('settings',{alerts:Object.fromEntries(Object.keys(keys).map(k=>[k,+$('alert'+k).value]))});$('modal').close();poll()}
 };
 $('saveFolder').onclick=async()=>{await api('settings',{folder:$('folder').value});$('modal').close();toast('Папка сохранена');poll()};
 all('[data-rename]').forEach(b=>b.onclick=async()=>{const name=prompt('Имя устройства',b.textContent);if(name){await api('settings',{device:b.dataset.rename,name});$('modal').close();poll()}});
 all('[data-revoke]').forEach(b=>b.onclick=async()=>{
  if(confirm('Отозвать доступ этого устройства?')){
   await api('settings',{device:b.dataset.revoke,revoke:true});$('modal').close();poll()
  }
 });
 all('[data-auto]').forEach(b=>b.onchange=async()=>{
  try{await api('settings',{device:b.dataset.auto,auto:b.checked});toast('Настройка сохранена')}catch(e){b.checked=!b.checked;toast(e.message)}
 })
};
function updateHint(){
 $('destHint').textContent=!$('target').value?'Подключите устройство, чтобы отправить данные.':$('target').value==='pc'?'Файлы сохранятся на ПК. Текст появится в истории AirLink.':'Получатель сможет забрать данные в AirLink, даже если сейчас он не в сети.';
 $('send').disabled=!$('target').value||!!active
}
async function airUpdate(){
 const options=state.devices.filter(x=>x.id!==user.id).map(d=>`<option value="${d.id}">${esc(d.name)} · ${d.online?'в сети':'не в сети'}</option>`).join('');
 if(options!==peers||!$('target').options.length){
   const old=$('target').value;peers=options;$('target').innerHTML=options||'<option value="">Нет устройств</option>';
   if(state.devices.some(d=>d.id===old))$('target').value=old;
   updateHint()
 }
 $('airStatus').textContent=state.url||user.name+' · '+state.info.pc;
 if(ticket&&!state.pairing&&Date.now()-pairingTime>1800){
   ticket=null;$('modal').close();toast('Сопряжение завершено. Проверьте список устройств.')
 }
 if(lastRev!==state.revision){
  const fresh=await api('messages');
  const incoming=fresh[0];
  if(lastRev!==-1&&incoming&&incoming.dst===user.id&&incoming.id!==records[0]?.id){
    if(screenId!=='air')$('badge').hidden=false;
    toast('Получено от '+incoming.sender)
  }
  records=fresh;lastRev=state.revision;showMessages(fresh.length===30)
 }
}
$('target').onchange=updateHint;
$('clear').onclick=async()=>{
 if(confirm('Удалить всю историю AirLink для всех устройств и копии для скачивания? Файлы в папке загрузок Windows останутся.')){
  await api('settings',{clear:true});poll()
 }
};
$('more').onclick=async()=>{
 const batch=await api('messages?before='+records.at(-1).id);records.push(...batch);showMessages(batch.length===30)
};
async function copy(value){
 try{await navigator.clipboard.writeText(value)}
 catch{
  const area=document.createElement('textarea');area.value=value;document.body.appendChild(area);area.select();
  const ok=document.execCommand('copy');area.remove();if(!ok)return toast('Выделите текст в истории и нажмите «Скопировать»')
 }
 toast('Скопировано')
}
function showMessages(more){
 $('more').hidden=!more;$('clear').hidden=!records.length;
 $('messages').innerHTML=records.map((m,i)=>{
  const inbound=m.dst===user.id,file=m.kind==='file';
  return `<div class="entry"><div class="spread"><small>${inbound?'От '+esc(m.sender):'Для '+esc(m.recipient)}</small><small>${date(m.ts)}</small></div>
   <pre class="${m.kind==='code'?'code':''}">${esc(m.content)}</pre>
   <div class="row"><small>${kinds[m.kind]} · ${bytes(m.size)}</small><button data-item="${i}"><i>${icon(file?'file':'copy')}</i>${file?'Скачать':'Копировать'}</button></div></div>`
 }).join('')||`<div class="empty"><i>${icon('air')}</i>Передач пока нет</div>`;
 $('findMessages').oninput();
 all('[data-item]').forEach(b=>b.onclick=()=>{
  const m=records[+b.dataset.item];
  if(m.kind!=='file')return copy(m.content);
  if(active)return toast('Дождитесь завершения передачи');
  if(m.size>96*1024**2){save('/api/file/'+m.id,m.content);toast('Скачивание в браузере');return}
  return transfer(null,m)
 })
}
function save(url,name){
 const link=document.createElement('a');link.href=url;link.download=name;
 document.body.appendChild(link);link.click();link.remove()
}
async function transfer(file,m,dst){
 let digest;
 if(file&&file.size<=32*1024**2&&crypto.subtle){
  const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  digest=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
 }
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest(),start=performance.now(),size=file?file.size:m.size;
  active=xhr;updateHint();$('transfer').hidden=false;
  $('operation').textContent=(file?'Отправка · ':'Загрузка · ')+(file?file.name:m.content);
  const progress=n=>{
    const f=size?n/size:0;
    $('progress').value=f;$('rate').textContent=`${Math.round(f*100)}% · ${bytes(n)} из ${bytes(size)} · ${bytes(n/Math.max(.05,(performance.now()-start)/1000),true)}${n?' · ~'+Math.ceil((size-n)*(performance.now()-start)/1000/n)+' с':''}`
  };
  progress(0);
  xhr.open(file?'POST':'GET',file?'/api/upload/'+dst:'/api/file/'+m.id);
  if(file){
   if(digest)xhr.setRequestHeader('X-SHA256',digest);xhr.setRequestHeader('X-Center','1');xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.setRequestHeader('X-Name',encodeURIComponent(file.name));
   xhr.upload.onprogress=e=>progress(e.loaded)
  }else{xhr.responseType='blob';xhr.onprogress=e=>progress(e.loaded)}
  xhr.onload=()=>{
   if(xhr.status!==200){
     let reason='Файл недоступен';
     if(file)try{reason=JSON.parse(xhr.responseText).error}catch{}
     reject(Error(reason));return
   }
   if(!file){
     const u=URL.createObjectURL(xhr.response);save(u,m.content);setTimeout(()=>URL.revokeObjectURL(u),60000)
   }
   resolve()
  };
  xhr.onerror=()=>reject(Error('Ошибка сети'));xhr.onabort=()=>reject(Error('Передача отменена'));
  xhr.send(file||null)
 }).finally(()=>{active=null;$('transfer').hidden=true;updateHint()})
}
$('cancel').onclick=()=>active?.abort();
all('[data-kind]').forEach(b=>b.onclick=()=>{
 kind=b.dataset.kind;all('[data-kind]').forEach(x=>x.classList.toggle('selected',x===b));
 $('queue').hidden=$('drop').hidden=kind!=='file';$('text').hidden=kind==='file';
 $('text').classList.toggle('code',kind==='code');$('text').placeholder=kind==='link'?'https://':kinds[kind]
});
function selectFiles(list){
 files=[...list];$('queue').textContent=files.map(f=>f.name+' · '+bytes(f.size)).join(', ')
}
$('drop').onclick=()=>$('files').click();
$('files').onchange=e=>{selectFiles(e.target.files);e.target.value=''};
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')};
$('drop').ondragleave=()=>$('drop').classList.remove('over');
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');selectFiles(e.dataTransfer.files)};
$('send').onclick=async()=>{
 const dst=$('target').value;
 if(!dst||active)return;
 if(kind==='file'){
  if(!files.length)return toast('Сначала выберите файлы');
  const batch=files;
  for(const file of [...batch]){
   if(file.size>4*1024**3)throw Error('Размер файла превышает 4 ГБ');
   await transfer(file,null,dst);batch.shift();
   if(files===batch)$('queue').textContent=files.map(f=>f.name+' · '+bytes(f.size)).join(', ')
  }
 }else{
  const content=$('text').value;
  $('send').disabled=true;
  try{await api('text',{dst,kind,content});if($('text').value===content)$('text').value=''}
  finally{updateHint()}
 }
 toast('Отправлено');poll()
};
$('findMessages').oninput=()=>all('#messages .entry').forEach(e=>e.hidden=!e.textContent.toLowerCase().includes($('findMessages').value.toLowerCase()));
boot();
