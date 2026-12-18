import {test} from 'node:test'
import assert from 'node:assert/strict'
import {embed, cosine, features, predict} from '../dense.mjs'
import {knowledge} from '../knowledge.mjs'
import {recall,make} from '../memory.mjs'
test('compact sentence vectors and trained scores distinguish unrelated text',()=>{
 const q=embed("puppy training")
 assert(Math.abs(cosine(q,q)-1)<1e-5)
 const score=text=>predict(features(['puppy','training'],q,{text}))
 assert(score("dog obedience")>score("tax reporting"))
 assert.equal(cosine(q,embed('')),0)
})
test('candidate scope, cache invalidation and exact identities',()=>{
 const vault={'A.md':'dog obedience','B.md':'tax reporting'}
 const query='puppy training'
 assert.equal(knowledge(vault).search(query)[0].path,'A.md')
 assert(!knowledge(vault,{allow:p=>p!=='A.md'}).search(query).some(h=>h.path==='A.md'))
 vault['A.md']='stock earnings'
 assert(!knowledge(vault).search(query).some(h=>h.path==='A.md'))
 vault['Puppy training.md']='calendar'
 assert.equal(knowledge(vault).search(query)[0].match,'exact')
})
test('cached record vectors cannot resurface deleted or corrected evidence',()=>{
 const m=make({text:"obedience classes for puppies"},'Pet')
 recall([m],'dog training')
 const change=make({text:"tax filing",replaces:m.id},'Pet',[m])
 assert(!recall([m,change],'dog training').some(x=>x.id===m.id))
 assert.deepEqual(recall([],'dog training'),[])
})
