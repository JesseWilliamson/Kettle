import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerTutor, tutor, tutorOptions} from './StudyTutor.ts'

const card = {
  vault: {'Private.md': 'private', 'ABC.md': 'do not include unrelated text'},
  path: 'ABC.md',
  question: 'Vietnamese for apple?',
  answer:'quả táo',
  style:'vocab',
  signal:new AbortController().signal,
  threadId:'t'
}
test('provider sees only card and attempt, with no authority over grading malformed replies',async()=>{
  await assert.rejects(tutor(card),/Choose an AI chat/)
  let reply='{"question":"How do you say apple?"}'
  let sent=''
  const session={label:'Tutor · local model',version:'1',allowed:()=>true,send:async(input)=>{sent=input;return reply}}
  const close=registerTutor('t',session)
  assert.deepEqual(tutorOptions(),[{threadId:'t',label:session.label}])
  const {question}=await tutor(card)
  assert.equal(question,'How do you say apple?')
  assert.doesNotMatch(sent,/ABC.md|private|unrelated/)
  const attempt={...card,question,response:'quả táo'}
  reply='{"rating":3,"feedback":"Correct tone marks."}'
  assert.equal((await tutor(attempt)).rating,3)
  assert.match(sent,/How do you say apple/)
  for (reply of ['bad','{"rating":5,"feedback":"cheat"}','{"rating":1}']) await assert.rejects(tutor(attempt),/invalid review/)
  close()
  assert.deepEqual(tutorOptions(),[])
  const stop=registerTutor('t',{...session,allowed:()=>false,send:async()=>assert.fail('excluded card sent')})
  await assert.rejects(tutor(card),/excluded/)
  stop()
})
test('ignore stale and canceled replies',async()=>{
  const controller=new AbortController()
  const stop=registerTutor('t',{label:'Test',version:'1',allowed:()=>true,send:async()=>{controller.abort();return '{"question":"stale?"}'}})
  await assert.rejects(tutor({...card,signal:controller.signal}),{name:'AbortError'})
  stop()
  const unregister=registerTutor('t',{label:'Test',version:'1',allowed:()=>true,send:async()=>{unregister();return '{"question":"stale?"}'}})
  await assert.rejects(tutor(card),/changed/)
})
test('local comparison accepts canonically equivalent accents, marks unaccented text as different',async()=>{
  const local={...card,threadId:'local'}
  assert.equal((await tutor({...local,response:card.answer.normalize('NFD')})).rating,3)
  assert.equal((await tutor({...local,response:'qua tao'})).rating,1)
})
