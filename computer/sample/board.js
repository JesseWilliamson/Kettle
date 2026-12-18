const lanes=['To do','In progress','Done']
const el=(name,text)=>Object.assign(document.createElement(name),{textContent:text})
const form=document.querySelector('form'), box=document.querySelector('input')
async function load(data){
  const warn=document.querySelector('output')
  warn.textContent=''
  try{
    const result=await fetch('/api/tasks',data?{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json'}}:{})
    if(!result.ok)throw Error()
    const tasks=await result.json()
    if(data?.title)box.value=''
    document.querySelector('main').replaceChildren(...lanes.map((name,n)=>{
      const group=tasks.filter(t=>t.status===n), col=el('section','')
      const header=el('h2',name)
      header.append(el('small',group.length))
      col.append(header)
      for(const task of group){
        const card=el('article',''), title=el('h3',task.title), tag=el('span',task.tag)
        tag.dataset.tag=task.tag
        const move=el('button',n===2?'↶':'→')
        move.title='Move '+task.title+' to '+lanes[(n+1)%3]
        move.setAttribute('aria-label',move.title)
        move.onclick=()=>load({id:task.id})
        card.append(tag,move,title)
        col.append(card)
      }
      return col
    }))
  }catch{warn.textContent='Unable to update the board.'}
}
form.onsubmit=e=>{e.preventDefault();if(box.value.trim())load({title:box.value})}
load()
