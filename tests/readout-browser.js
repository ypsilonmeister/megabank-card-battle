// Real local HTTP entry point; no state injection. Seeds select reproducible hands.
// CPU animation waits are shortened, never game resolution.
'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
 if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return;}
 const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml'};
 res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);
});
async function run(b,url,seed,width,mode){
 const page=await b.newPage({viewport:{width,height:width===390?844:936},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.addInitScript(seed=>{Math.random=()=>(seed-.5)/1e6;const timer=window.setTimeout.bind(window);window.setTimeout=(fn,t,...args)=>timer(fn,t===450?10:t,...args);},seed);
  await page.goto(url);
  if(mode==='refile'){
   assert.match(await page.locator('.hand-counter').innerText(),/満杯のため補充なし.*再稟議可/);
   await page.locator('#my-hand button').filter({hasText:'責任の所在'}).click();assert.match(await page.locator('.dreason').innerText(),/実復旧が0／必要1/);
   await page.locator('#d-refile').click();
   assert.equal(await page.locator('#my-hand button').count(),5);assert.match(await page.locator('#my-hand .card-title').last().innerText(),/恒久対応/);
   assert.match(await page.locator('#log').textContent(),/再稟議の費用：A派の発言力 3 → 2/);
   await page.locator('#my-hand button').filter({hasText:'議事録の修正'}).click();
   assert.equal(await page.locator('#d-refile').count(),0);await page.locator('#detail .d-play').first().click();
   assert.match(await page.locator('#panel-A .cb-readout').innerText(),/議事録・待機/);
  }
  let seen=0,checked=0;
  for(let i=0;i<220;i++){
   await page.waitForFunction(()=>document.querySelector('#result-modal').open||!document.querySelector('#end-turn').disabled);
   if(await page.locator('#result-modal').evaluate(el=>el.open))break;
   const hand=page.locator('#my-hand button:not(.unplayable)'),labels=await hand.locator('.card-title').allTextContents();
   if(!labels.length){await page.locator('#end-turn').click();continue;}
   const credit=Number(await page.locator('[data-metric="shared:credit"]').textContent());
   let idx=labels.findIndex(x=>(x.includes('全面再起動')&&credit<=2)||(x.includes('当部門の所管外')&&credit<=1));
   if(idx<0)idx=labels.findIndex(x=>x.includes('旧行システムの迂回'));if(idx<0)idx=0;
   await hand.nth(idx).click(); const goals=await page.locator('#card-outlook .target-preview:first-child .cb-readout__change').evaluateAll(els=>els.map(el=>[el.querySelector('.cb-readout__label').textContent,Number(el.querySelector('.cb-readout__values').textContent.split('→')[1])]));
   await page.locator('.d-play:not(:disabled)').first().click();
   for(const [label,expect] of goals){const k=label==='信用'?'shared:credit':label==='障害度'?'shared:severity':label[0]+':'+(label.endsWith('責任')?'resp':'score');assert.equal(Number(await page.locator('[data-metric="'+k+'"]').textContent()),expect,label);checked++;}
   const beat=page.locator('#feedback-wire .cb-feedback:not([hidden])');
   if(await beat.count()){
    const pos=await beat.boundingBox(),metrics=await page.locator('#shared').boundingBox();assert(pos.y>=metrics.y+metrics.height-1);seen++;
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  assert(await page.locator('#result-modal').evaluate(el=>el.open));
  assert(checked>0);
  if(mode==='ledger') assert.match(await page.locator('.res-ledger').allTextContents().then(x=>x.join(' ')),/主担当への責任集中.*復旧量が最多かつ4以上.*責任.*得点/);
  if(process.env.BANK_REVIEW_PREVIEW && mode==='ledger')await page.screenshot({path:process.env.BANK_REVIEW_PREVIEW});
  assert.deepEqual(errors,[]);console.log({mode,width,seed,checked,inlineBeats:seen,result:await page.locator('#result-title').innerText(),settlement:await page.locator('.res-ledger').allTextContents()});
 }finally{await page.close();}
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));let b;try{b=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});const url='http://127.0.0.1:'+server.address().port+'/';await Promise.all([run(b,url,2229,390,'refile'),run(b,url,600,1363,'ledger')]);}finally{if(b)await b.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
