// Play real shuffled games using only public controls. Fix randomness, not state.
'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
async function match(browser,seed,width,height) {
 const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.addInitScript(seed=>{const t=setTimeout; window.setTimeout=(f,n,...a)=>t(f,n===450?10:n,...a); Math.random=()=>(seed-.5)/1e6;localStorage.setItem('megabank.sound','off');},seed);
  await page.goto(pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  await page.evaluate(()=>{window.beats=[];const live=document.querySelector('.cb-feedback-live');
   new MutationObserver(()=>{if(live.textContent)window.beats.push(live.textContent);}).observe(live,{childList:true,subtree:true});});
  let riskSeen=false,clicks=0,turns=0;
  while(!(await page.locator('#result-modal').evaluate(el=>el.open))){
    await page.waitForFunction(()=>document.querySelector('#result-modal').open || !document.querySelector('#end-turn').disabled);
    if(await page.locator('#result-modal').evaluate(el=>el.open))break;
    const hand=page.locator('#my-hand button:not(.unplayable)'),labels=await hand.locator('.card-title').allTextContents();
    if(!labels.length){await page.locator('#end-turn').click();assert(++turns<40);continue;}
    const credit=Number(await page.locator('[data-metric="shared:credit"]').textContent());
    let idx=labels.findIndex(x=>x.includes('全面再起動')&&credit<=2||x.includes('当部門の所管外')&&credit<=1);
    if(idx<0)idx=labels.findIndex(x=>x.includes('旧行システムの迂回'));if(idx<0)idx=0;
    await hand.nth(idx).click();
    if(await page.locator('[data-collapse-risk]').count()){riskSeen=true;assert.match(await page.locator('[data-collapse-risk]').textContent(),/信用が0.*全派閥/);}
    await page.locator('#detail .d-play:not(:disabled)').first().click();assert(++clicks<200);
  }
  const verdict=await page.locator('.res-last-play').innerText(), log=await page.locator('#log').textContent();
  const last=log.split('\n').filter(x=>x.includes(' が 《')).pop(), play=last&&last.match(/([ABC])派）? が 《([^》]+)》/);
  assert(play,'A played card must precede this ending');
  assert(verdict.includes(play[1]+'派の《'+play[2]+'》'));
  if(seed===1) {
    const winner=(await page.locator('.res-row.winner .res-name').textContent()).match(/([ABC])派/)[1];
    assert.notEqual(play[1],winner);assert(verdict.includes('復旧は'+play[1]+'派、勝利は'+winner+'派'));
    if(process.env.BANK_PREVIEW) await page.screenshot({path:process.env.BANK_PREVIEW});
  } else {
    assert.match(verdict,/復旧したのに、信用はゼロ/);assert.match(verdict,/信用 2 → 0/);
  }
  assert.equal(riskSeen,seed===14577);
  assert.equal(await page.locator('.cb-feedback').isVisible(),false);
  const beats=await page.evaluate(()=>window.beats);
  assert(beats.some(x=>/復旧は.派、責任は.派|単独首位が/.test(x)));
  assert((await page.locator('#log').textContent()).includes('◆ '));
  const modal=await page.locator('#result-modal').boundingBox();assert(modal && modal.x>=-1 && modal.x+modal.width<=width+1);
  await page.locator('#result-replay').click();
  await page.waitForFunction(()=>!document.querySelector('#result-modal').open && !document.querySelector('#end-turn').disabled && document.querySelector('#turn-badge').textContent.includes('R 1/'));
  assert.equal(await page.locator('.cb-feedback-live').textContent(),'');
  assert.equal((await page.locator('#log').textContent()).includes('◆ '),false);
  assert.equal(await page.locator('#end-turn').isEnabled(),true);
  assert.deepEqual(errors,[]);console.log({seed,width,height,turns,clicks,beats:beats.length,riskSeen,verdict});
 }finally{await page.close();}
}
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});try{
 await Promise.all([match(browser,1,390,844),match(browser,14577,1363,936)]);
} finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
