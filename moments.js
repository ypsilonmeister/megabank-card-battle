// Game-specific interpretation of two settled, public scoreboards.
// No game reference, hidden hand, forecasts or renderer dependencies.
(function(root) {
  'use strict';
  const ids = ['A','B','C'];
  const side = id => id + '派';
  const val = (s,id,k) => s[id+':'+k];
  function leader(s) {
    const top = Math.max(...ids.map(id => val(s,id,'score')));
    const tied = ids.filter(id => val(s,id,'score') === top);
    return tied.length === 1 ? tied[0] : null; // Being level is not an overtaking.
  }
  function describe(before, after, cause) {
    const {actor, card, winner} = cause;
    const source = actor && card ? side(actor)+'の《'+card+'》' : '手番の更新';
    const credit = val(after,'shared','credit'), severity = val(after,'shared','severity');
    const chips = [];
    function change(id,k,label) {
      const from=val(before,id,k), to=val(after,id,k);
      if(from!==to && Number.isFinite(from) && Number.isFinite(to)) chips.push({label,before:from,after:to});
    }
    function msg(title,detail,tone,major=true) {return {title,detail,tone,major,changes:chips.slice(0,3)};}
    if (winner) {
      change('shared','severity','障害度'); change('shared','credit','信用');
      if (winner==='all-lose') {
        if(credit===0) return msg(severity===0?'復旧したのに、信用はゼロ':'信用崩壊、全派閥が敗北',source+'の後に信用が尽きた。得点順位は勝敗に使わない。','bad');
        return msg('期限までに銀行を救えなかった','収束条件を満たせず、各派の得点にかかわらず共通敗北。','bad');
      }
      change(winner,'score',side(winner)+'得点');
      if(actor && card && severity===0 && val(before,'shared','severity')>0) {
        const different=actor!==winner;
        return msg(different?'復旧は'+side(actor)+'、勝利は'+side(winner):side(actor)+'が復旧と勝利を手にした',
          source+'で完全復旧。精算後の'+side(winner)+'の得点は'+val(after,winner,'score')+'。',winner==='A'?'good':'neutral');
      }
      return msg('最終精算：'+side(winner)+'の勝利',source+'で決着。'+side(winner)+'の最終得点は'+val(after,winner,'score')+'。',winner==='A'?'good':'neutral');
    }
    if(val(before,'shared','credit')>2 && credit>0 && credit<=2) {
      change('shared','credit','信用');change('shared','severity','障害度');
      return msg('信用残り'+credit+'。派閥争いの瀬戸際',source+'の後、信用はあと'+credit+'点。ゼロになれば首位でも敗北。','warning');
    }
    const assigned=actor && ids.find(id=>id!==actor && val(after,id,'resp')>val(before,id,'resp'));
    if(assigned && severity < val(before,'shared','severity')) {
      change('shared','severity','障害度');change(actor,'contrib',side(actor)+'貢献');change(assigned,'resp',side(assigned)+'責任');
      return msg('復旧は'+side(actor)+'、責任は'+side(assigned),source+'で障害が軽くなり、'+side(assigned)+'の責任が増えた。',actor==='A'?'good':assigned==='A'?'bad':'neutral');
    }
    const old=leader(before), now=leader(after);
    if(old && now && old!==now) {
      change(old,'score',side(old)+'得点');change(now,'score',side(now)+'得点');
      return msg('単独首位が'+side(old)+'から'+side(now)+'へ',(cause.reason || source)+'の後、'+side(now)+'が'+(val(after,now,'score')-Math.max(...ids.filter(id=>id!==now).map(id=>val(after,id,'score'))))+'点リード。',now==='A'?'good':old==='A'?'bad':'neutral');
    }
    return null;
  }
  const api={describe};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MegabankMoments=api;
})(typeof globalThis==='undefined'?this:globalThis);
