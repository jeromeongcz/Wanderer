/** Scoped reference batches. Pure selection logic: the counts shown, the confirmation text and the queued job all come from one selection. */
export type ReferenceScope='required'|'background'|'character'|'object';
export type ReferenceBatchMode='missing'|'outdated'|'regenerate';
export type ReferenceBatchRow={key:string;kind:string;name:string;stage:string};

/** Missing means no usable image: nothing yet, or a failed attempt. A usable draft or a current approved reference is never missing. */
const missingStages=['missing','failed'];

export function scopedReferences(rows:ReferenceBatchRow[],scope:ReferenceScope){
  return rows.filter(r=>scope==='required'||r.kind===scope);
}

export function referenceBatch(rows:ReferenceBatchRow[],scope:ReferenceScope,mode:ReferenceBatchMode){
  const selected=scopedReferences(rows,scope).filter(r=>
    mode==='missing'?missingStages.includes(r.stage):mode==='outdated'?r.stage==='outdated':true);
  return {scope,mode,keys:selected.map(r=>r.key),names:selected.map(r=>r.name),count:selected.length};
}

/** Counts for the scope selector and the "Generate all missing" button. */
export function referenceCounts(rows:ReferenceBatchRow[],scope:ReferenceScope){
  const scoped=scopedReferences(rows,scope);
  return {
    missing:scoped.filter(r=>missingStages.includes(r.stage)).length,
    outdated:scoped.filter(r=>r.stage==='outdated').length,
    drafts:scoped.filter(r=>r.stage==='review').length,
    approved:scoped.filter(r=>r.stage==='approved').length,
    all:scoped.length,
  };
}

/** Workspace references that the current batch scope does not include, matched by kind and name. */
export function referencesOutsideScope(references:{kind:string;name:string}[],rows:ReferenceBatchRow[],scope:ReferenceScope){
  const id=(kind:string,name:string)=>kind+':'+name.trim().toLowerCase();
  const inside=new Set(scopedReferences(rows,scope).map(r=>id(r.kind,r.name)));
  return references.filter(r=>!inside.has(id(r.kind,r.name)));
}
