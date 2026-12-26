// Public, immediate card preview. Run the real resolver on an isolated board.
// No deck order, unseen hand, RNG state, delayed queue or past log is copied.
(function(root) {
  'use strict';
  function preview(engine, rules, live, p, instance, target) {
    if (!live.canPlay(p,instance).ok) return {changes:[],notes:[]};
    const copy = engine.createGame({rules:rules.buildRules([],[],live.rules.config),
      cardDefs:live.cardDefs,players:live.state.players.map(x=>({id:x.id})),seed:1});
    const st=copy.state;
    st.turn=live.state.turn; st.currentPlayerIndex=live.state.currentPlayerIndex;
    Object.assign(st.shared.resources,live.state.shared.resources);
    for(const x of live.state.players) {
      const y=copy.playerById(x.id);
      Object.assign(y.resources,x.resources);
      y.states=x.states.map(e=>({...e}));
      y.zones.field=x.zones.field.map(c=>({...c,meta:{...c.meta}}));
    }
    const card=copy.giveCard(p.id,instance.defId,'hand');
    copy.playCard(p.id,card.uid,{targetPlayerId:target});
    const changes=[], notes=[];
    const delta=(label,before,after)=>{if(before!==after)changes.push({label,before,after})};
    for (const [key,label] of [['severity','障害度'],['credit','信用']])
      delta(label,live.state.shared.resources[key],st.shared.resources[key]);
    for(const x of live.state.players){
      const y=copy.playerById(x.id);
      delta(x.id+'派責任',x.resources.resp,y.resources.resp);
      delta(x.id+'派得点',rules.scoreOf(x),rules.scoreOf(y));
    }
    for(const x of live.state.players) {
      const projected=copy.playerById(x.id).zones.field;
      const removed=x.zones.field.filter(c=>!projected.some(remains=>remains.uid===c.uid && remains.defId===c.defId));
      if(removed.length)notes.push(x.id+'派の場から外れる：'+removed.map(c=>'《'+live.cardDefs[c.defId].name+'》').join('、')+'。');
    }
    if(live.state.shared.resources.provisional !== st.shared.resources.provisional)
      notes.push(st.shared.resources.provisional ? '暫定稼働を確保。' : '暫定稼働を解除。期限の障害7〜8を救う保険は消えます。');
    for(const ev of st.log.filter(e=>e.type==='continuity')) notes.push(ev.title+'：'+ev.detail);
    if(instance.defId==='B12') notes.push('次の自派の実復旧で消費。復旧0では使いません。');
    if(instance.defId==='B3') notes.push('条件成立：今ラウンドの自派の実復旧 '+p.resources.reduced+'。');
    if(instance.defId==='B5') notes.push(target+'派の次の復旧量を半分にします。');
    if(st.over) notes.push(st.winner==='all-lose'?'決着：信用崩壊で全派閥敗北。':'決着：完全復旧、'+st.winner+'派が勝利。');
    else if(target && copy.playerById(target).resources.resp>live.playerById(target).resources.resp &&
        st.players.find(x=>x.id===target).zones.field.some(c=>c.defId==='B8'))
      notes.push('対象に《議事録の修正》あり。手番の精算時に責任増を取り消す見込み。');
    return {changes,notes,energyAfter:copy.playerById(p.id).resources.energy,winner:st.over?st.winner:null};
  }
  const api={preview}; if(typeof module==='object'&&module.exports)module.exports=api;else root.MegabankOutlook=api;
})(typeof globalThis==='undefined'?this:globalThis);
