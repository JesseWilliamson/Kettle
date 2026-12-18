const {randomUUID} = require('node:crypto')
exports.update = (tasks,input) => {
  if (typeof input?.id === 'string') {
    const found = tasks.find(t=>t.id === input.id)
    if(!found) throw Error()
    return tasks.map(t=>t===found?{...t,status:(t.status+1)%3}:t)
  }
  const title = input?.title
  if(typeof title!=='string'||!title.trim()||title.length>80) throw Error()
  return [{title:title.trim(),status:0,id:randomUUID(),tag:'General'},...tasks]
}
