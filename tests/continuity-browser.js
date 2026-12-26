'use strict';
// Shuffled seed=1; no state injection. Show a real conditional payoff on the
// smallest board and verify the live cue never obscures hand/actions/metrics.
const {chromium}=require('playwright'), assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
 try{
 for(const width of [360,390,1363]){
 const p=await b.newPage({viewport:{width,height:width===360?740:width===390?844:936},reducedMotion:width===360?'reduce':'no-preference'});const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{Math.random=()=>.0000005;const t=setTimeout;window.setTimeout=(f,n,...a)=>t(f,n===450?10:n,...a);});await p.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
 assert.equal(await p.evaluate(async()=>{return(await Promise.all(['A9','A10','B12','B13','C7','C8'].map(async id=>{let img=new Image();img.src='assets/cards/'+id+'.svg';await img.decode();return img.naturalWidth===640;}))).every(Boolean);}),true);
 const sightings=new Set();let turns=0;
 for(let i=0;i<180;i++){
  await p.waitForFunction(()=>document.querySelector('#result-modal').open||!document.querySelector('#end-turn').disabled);
  if(await p.locator('#result-modal').evaluate(e=>e.open))break;
  const hand=p.locator('#my-hand button:not(.unplayable)'),ls=await hand.locator('.card-title').allTextContents();
  if(!ls.length){await p.locator('#end-turn').click();turns++;continue;}
  const credit=Number(await p.locator('[data-metric="shared:credit"]').textContent());
  let j=ls.findIndex(x=>x.includes('全面再起動')&&credit<=2||x.includes('当部門の所管外')&&credit<=1);
  if(j<0)j=ls.findIndex(x=>x.includes('旧行システムの迂回'));if(j<0)j=0;
  await hand.nth(j).click();await p.locator('#detail .d-play:not(:disabled)').first().click();
  // Capture the short-lived cue and its geometry atomically: the 3.6s expiry
  // can legitimately fall between two independent Playwright locator queries.
  const cue=await p.evaluate(()=>{
    const el=document.querySelector('#moment-wire .cb-moment:not([hidden])');
    if(!el || document.querySelector('#result-modal').open)return null;
    const a=el.getBoundingClientRect(), title=el.querySelector('.cb-moment__title').textContent;
    return {kind:el.dataset.kind,motion:el.dataset.motion,title,logged:document.querySelector('#log').textContent.includes(title.split(' × ')[0]),
      feedback:!!document.querySelector('#feedback-wire .cb-feedback:not([hidden])'),
      overlap:['#shared','#my-hand','#end-turn'].filter(sel=>{const c=document.querySelector(sel).getBoundingClientRect();return c.width>0&&c.height>0&&a.x+a.width>c.x+1&&c.x+c.width>a.x+1&&a.y+a.height>c.y+1&&c.y+c.height>a.y+1;})};
  });
  if(cue){
   sightings.add(cue.kind);if(width===360)assert.equal(cue.motion,'false');
   if(cue.kind==='combo'){
    assert(cue.logged,cue.title);assert.equal(cue.feedback,false);assert.deepEqual(cue.overlap,[]);
    if(process.env.BANK_PACK_SHOT&&width===360)await p.screenshot({path:process.env.BANK_PACK_SHOT});
   }
  }
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 assert(sightings.has('combo'));assert(await p.locator('#result-modal').evaluate(e=>e.open));assert.deepEqual(errors,[]);
 console.log({width,turns,sightings:[...sightings],result:await p.locator('#result-title').innerText()});await p.close();
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
