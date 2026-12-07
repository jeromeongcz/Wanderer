/** Gate only complete animated shot states. Never make creative approval or
 * existing approved artwork contingent on a new optional workflow setting. */
export function openingGate(loaded,rows,scope={}){
 const {plan,bindings,config}=loaded;
 const guided=config.generation?.productionMode==='guided';
 if(!guided&&config.generation?.approveOpeningFrameFirst!==true)return {ready:rows,waiting:[]};
 const matches=u=>(!scope.sceneId||scope.sceneId===u.sceneId)&&(!scope.shotId||scope.shotId===u.shotId)&&(!scope.sequenceId||scope.sequenceId===u.sequenceId)&&(!scope.actionId||scope.actionId===u.actionId)&&(!scope.requirementId||scope.requirementId===u.requirementId)&&(scope.actionFrame===undefined||scope.actionFrame===u.actionFrame)&&(scope.frame===undefined||scope.frame===u.frame);
 const openingKeys=new Map(plan.sequences.filter(s=>s.fullFrame&&s.method==='frames'&&s.assets.length>1).map(s=>[s.sequenceId,s.assets[0]]));
 const pending=new Set(rows.map(a=>a.fingerprint)),ready=[],waiting=[];
 for(const row of rows){
   const use=row.uses.find(matches),opening=use&&openingKeys.get(use.sequenceId);
   if(opening&&use.frame>0&&opening!==row.fingerprint&&(!bindings.get(opening)?.approved||loaded.visualRejected?.has(opening)||guided&&!loaded.visualAccepted?.has(opening)||scope.replace===true&&pending.has(opening))){
     waiting.push({fingerprint:row.fingerprint,openingFingerprint:opening,shotId:use.shotId,sequenceId:use.sequenceId});
   }else ready.push(row);
 }
 return {ready,waiting};
}
