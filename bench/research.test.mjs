import {build} from "esbuild"
import {test} from "node:test"
import assert from "node:assert/strict"
import {createRequire} from "node:module"
const bundle=await build({stdin:{contents:"export {research} from './ui/research'; export {vaultReader} from './ui/noteContext'",resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false})
const api={}
new Function('module','require',bundle.outputFiles[0].text)(api,createRequire(import.meta.url))
const {research,vaultReader}=api.exports
const setup=(opts={})=>research({attachments:new Map(),memories:[],trace:()=>{},...opts})
const reply=(path,quote)=>JSON.stringify({answer:'Found [1]',citations:[{path,quote}]})
test('unavailable paths and unseen passages do not verify',()=>{
 const reader=vaultReader({'A.md':'Blue planet'+' '.repeat(16000)+'hidden text','Private.md':'secret'},p=>p==='A.md','planet',[])
 const r=setup({reader})
 r.step('draft')
 assert.equal(r.step(reply('Private.md','secret')),undefined)
 assert.equal(r.step(reply('A.md','hidden text')),undefined)
 assert.equal(r.step(reply('A.md','Blue planet')),'Found [1]')
 assert.equal(r.citations.length,1)
})
test('a bounded retry never displays an ungrounded draft',()=>{
 const r=setup()
 r.step('draft');r.step('wrong');r.step('wrong again')
 assert.throws(()=>r.step('wrong'),/could not confirm/i)
 assert.equal(r.citations.length,0)
})
test('disabled memory and repeated lookups are bounded',()=>{
 const r=setup()
 const q=JSON.stringify({kettleMemory:'work'})
 r.step(q)
 assert.match(r.state.feedback,/unavailable/)
 assert.throws(()=>r.step(q),/repeated/)
})
test('explicit insufficient evidence is allowed after review',()=>{
 const r=setup()
 r.step('draft')
 assert.match(r.step('{"missing":"meeting venue"}'),/meeting venue/)
 assert.equal(r.citations.length,0)
})
test('eight total model responses maximum',()=>{
 const r=setup({recall:()=>[]})
 for(let i=0;i<6;i++)r.step(JSON.stringify({kettleMemory:'k'+i}))
 r.step('draft')
 assert.throws(()=>r.step('invalid'),/could not confirm/i)
 assert.throws(()=>r.step('again'),/limit/)
})
