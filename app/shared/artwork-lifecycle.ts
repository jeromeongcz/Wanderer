/** Technical approval, visual assessment and dependency currency are separate facts. */
export type ArtworkStatus='missing'|'generating'|'draft'|'prepared'|'needs-correction'|'approved'|'outdated'|'failed';
/** Visual status of the active version. `pending` means no assessment yet for a version that needs one. */
export type ArtworkVisualStatus='not-required'|'pending'|'accepted'|'needs-correction'|'acknowledged';
export type ArtworkLifecycle={status:ArtworkStatus;visual:ArtworkVisualStatus;approved:boolean;needsGeneration:boolean;hasArtwork:boolean;hasCurrentCandidate:boolean;canPrepare:boolean;canApprove:boolean;outdated:boolean};
type Binding={original_id:string;approved?:number|null}|null|undefined;
type Candidate={id:string;prepared?:unknown;outdated?:boolean;sourceOutdated?:boolean;visualReview?:{status:string;override?:unknown}|null};
export const currentCandidate=(c:Candidate)=>!c.outdated&&!c.sourceOutdated;
export const candidateApproved=(binding:Binding,c:Candidate)=>!!binding?.approved&&binding.original_id===c.id&&currentCandidate(c);
export const artworkStatusLabels:Record<ArtworkStatus,string>={missing:'Missing',generating:'Generating',draft:'Needs preparation',prepared:'Ready to review','needs-correction':'Needs correction',approved:'Approved',outdated:'Outdated',failed:'Failed'};
/** Technical approval is shown in `status`; a pending visual assessment is shown beside it, never folded into it. */
export function artworkStatusText(l:Pick<ArtworkLifecycle,'status'|'visual'>){
 return l.status==='approved'&&l.visual==='pending'?'Approved · visual review pending':artworkStatusLabels[l.status];
}
export function resolveArtworkLifecycle({binding,candidates,referenceOutdated=false,operation,visualRequired=false}:{binding:Binding;candidates:Candidate[];referenceOutdated?:boolean;operation?:'generating'|'failed'|null;visualRequired?:boolean}):ArtworkLifecycle{
 const usable=referenceOutdated?[]:candidates.filter(currentCandidate);
 const approved=!referenceOutdated&&!!binding?.approved&&usable.some(c=>candidateApproved(binding,c));
 const active=approved?usable.find(c=>c.id===binding?.original_id):usable[0];
 const hasArtwork=!!binding||candidates.length>0,hasCurrentCandidate=usable.length>0;
 const outdated=referenceOutdated||!!binding&&!approved||candidates.some(c=>!currentCandidate(c));
 const needsGeneration=!approved&&!hasCurrentCandidate;
 const canPrepare=!approved&&usable.some(c=>!c.prepared);
 const canApprove=!approved&&usable.some(c=>!!c.prepared);
 const status:ArtworkStatus=operation==='generating'?'generating':active?.visualReview?.status==='needs-correction'?'needs-correction':approved?'approved':outdated&&!hasCurrentCandidate?'outdated':canApprove?'prepared':hasCurrentCandidate?'draft':operation==='failed'?'failed':'missing';
 const review=active?.visualReview;
 const visual:ArtworkVisualStatus=!visualRequired?'not-required':!review?'pending':review.status==='accepted'?'accepted':review.status==='needs-correction'?(review.override?'acknowledged':'needs-correction'):'pending';
 return {status,visual,approved,needsGeneration,hasArtwork,hasCurrentCandidate,canPrepare,canApprove,outdated};
}
