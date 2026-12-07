import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveArtworkLifecycle,candidateApproved} from '../app/shared/artwork-lifecycle.ts';
test('historical bindings never satisfy current approval; stale-only artwork needs replacement',()=>{
 const old={id:'old',prepared:{},sourceOutdated:true},binding={original_id:'old',approved:null};
 const stale=resolveArtworkLifecycle({binding,candidates:[old]});
 assert.equal(stale.status,'outdated');assert.equal(stale.approved,false);assert.equal(stale.needsGeneration,true);assert.equal(stale.hasArtwork,true);assert.equal(stale.canApprove,false);
 const fresh={id:'new',prepared:{}};
 const review=resolveArtworkLifecycle({binding,candidates:[fresh,old]});
 assert.equal(review.status,'prepared');assert.equal(review.needsGeneration,false);assert.equal(review.canApprove,true);
 const approved=resolveArtworkLifecycle({binding:{original_id:'new',approved:1},candidates:[fresh,old]});
 assert.equal(approved.status,'approved');assert.equal(approved.approved,true);assert.equal(candidateApproved(binding,old),false);
 assert.equal(resolveArtworkLifecycle({binding:null,candidates:[],operation:'generating'}).status,'generating');
 assert.equal(resolveArtworkLifecycle({binding:null,candidates:[],operation:'failed'}).status,'failed');
 assert.equal(resolveArtworkLifecycle({binding:null,candidates:[]}).status,'missing');
 assert.equal(resolveArtworkLifecycle({binding:null,candidates:[{id:'new'}]}).status,'draft');
 assert.equal(resolveArtworkLifecycle({binding:{original_id:'new',approved:1},candidates:[{...fresh,visualReview:{status:'needs-correction'}}]}).status,'needs-correction');
});
