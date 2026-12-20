(async function(){
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const browser=await chromium.launch({channel:'msedge',args:['--no-proxy-server']});
const errors=[];
async function setup(width,height,phone=false){
 const ctx=await browser.newContext({viewport:{width,height},ignoreHTTPSErrors:phone,isMobile:phone,hasTouch:phone});
 const p=await ctx.newPage();p.setDefaultTimeout(16000);
 p.on('pageerror',err=>{errors.push(err.message);console.log(err.message)});
 p.on('console',msg=>{if(msg.type()==='warning'||msg.type()==='error')console.log(msg.text().slice(0,200))});
 return p
}
async function shot(p,n){
 const width=await p.evaluate(()=>document.documentElement.scrollWidth);
 console.log(n,width,p.viewportSize().width);
 await p.screenshot({path:'.qa/'+n+'.png',fullPage:true});
 assert(width<=p.viewportSize().width)
}
try{
 const pc=await setup(1360,940);
 await pc.goto('http://127.0.0.1:18765/#pc='+process.env.TEST_PC);
 await pc.waitForSelector('#cpuChart');await pc.waitForTimeout(3600);
 await shot(pc,'desktop');
 await pc.addStyleTag({content:'#home .sub,.shortcut,footer{display:none!important}'});
 await pc.screenshot({path:'.qa/public.png',clip:{x:0,y:0,width:1360,height:792}});
 await pc.click('#cpuChart');await pc.waitForSelector('#detail');await pc.click('#close');
 await pc.click('[data-go="lab"]');await pc.waitForSelector('#rows tbody tr');
 await pc.selectOption('#mode',{index:1});await pc.waitForSelector('#rows tbody tr');
 await pc.selectOption('#mode',{index:3});await pc.waitForSelector('#rows tbody tr');
 await pc.selectOption('#mode',{index:4});await pc.waitForSelector('#rows tbody tr');
 await pc.selectOption('#mode',{index:5});await pc.waitForSelector('#tools p');
 await pc.selectOption('#mode',{index:7});await pc.waitForSelector('#batteryKey');
 await pc.click('[data-go="home"]');
 await pc.click('[data-span="300"]');await pc.click('#edit');await pc.click('input[value="net"]');await pc.click('#saveWidgets');
 assert.equal(await pc.locator('#netChart').count(),0);
 await pc.click('#edit');await pc.click('input[value="net"]');await pc.click('#saveWidgets');await pc.click('[data-span="60"]');
 await pc.click('nav [data-go="codex"]');await shot(pc,'codex');
 await pc.click('#quotaEdit');await pc.click('#close');
 await pc.click('nav [data-go="air"]');await pc.click('.pair');
 const code=(await pc.locator('.pin').textContent()).replaceAll(' ','');
 await pc.waitForFunction(()=>document.querySelector('#qr').naturalWidth>0);
 const mob=await setup(390,844,true);
 await mob.goto(process.env.TEST_LAN+'/#pair='+code);
 await mob.fill('#deviceName','iPhone QA');await mob.click('#loginForm button');await mob.waitForSelector('#cpuChart');
 await mob.waitForTimeout(1600);await shot(mob,'iphone');
 await mob.setViewportSize({width:1080,height:810});await mob.waitForTimeout(500);await mob.addStyleTag({content:'#home .sub,.shortcut,footer{display:none!important}'});
 await mob.evaluate(()=>{document.querySelector('#host').style.visibility='hidden';document.querySelector('#airFoot').style.visibility='hidden';document.querySelector('#terminalFoot').style.visibility='hidden';document.querySelector('#clock').style.visibility='hidden'});await mob.waitForTimeout(300);await shot(mob,'ipad');
 await mob.setViewportSize({width:375,height:812});
 await mob.click('[data-go="air"]');await mob.click('[data-kind="code"]');await mob.fill('#text','<b>1</b>\nпривет!');
 await mob.click('#send');await pc.waitForSelector('#messages pre');
 assert.equal(await pc.locator('#messages pre').first().textContent(),'<b>1</b>\nпривет!');
 await pc.waitForSelector('#modal',{state:'hidden'});
 await pc.click('[data-kind="prompt"]');await pc.fill('#text','QA Windows');await pc.click('#send');
 await mob.getByText('QA Windows',{exact:true}).waitFor();
 const bytes=Buffer.alloc(68157440,123);
 for(const [a,b,name] of [[pc,mob,'windows.txt'],[mob,pc,'с телефона.txt']]){
  await a.click('[data-kind="file"]');
  const staging=require('path').join(process.env.TEST_DIR,name);
  require('fs').writeFileSync(staging,bytes);
  await a.setInputFiles('#files',staging);await a.click('#send');
  const msg=b.locator('.entry').filter({hasText:name});await msg.waitFor();
  const promise=b.waitForEvent('download');await msg.locator('button').click();const download=await promise;
  const path=await download.path();assert.deepEqual(require('fs').readFileSync(path),bytes);console.log('verified transfer',name)
 }
 await shot(mob,'mobileAir');await shot(pc,'air');
 await pc.click('#settings');await pc.check('[data-auto]');await pc.locator('#modalMsg').waitFor();
 pc.on('dialog',d=>d.accept());await pc.click('[data-revoke]');
 await mob.waitForSelector('#loginForm');
 await pc.click('#settings');await pc.click('#language');
 await pc.getByText('System overview',{exact:true}).waitFor();
 await pc.click('#edit');await pc.waitForSelector('#profile');await pc.selectOption('#profile','Gaming');
 await pc.click('#saveWidgets');assert.equal(await pc.locator('#netChart').count(),1);
 await pc.click('[data-span="86400"]');await pc.waitForTimeout(1200);
 assert.deepEqual(errors,[]);console.log('BROWSER OK')
}finally{await browser.close()}
})().catch(err=>{console.error(err.message.replace(/#pc=[^ "]+/g,'#pc=...'));process.exitCode=1})
