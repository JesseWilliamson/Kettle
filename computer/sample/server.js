const {createServer} = require('node:http')
const fs = require('node:fs')
const {update} = require('board-rules')
const seed = [
  ['Sketch the summit trail map',0,'Design'],['Book the field team',0,'Planning'],
  ['Test offline route downloads',1,'Engineering'],['Review the packing list',1,'Editorial'],
  ['Choose the cover photo',2,'Design'],['Confirm campsite access',2,'Planning']
].map(([title,status,tag],i)=>({id:String(i),title,status,tag}))
function board(file) {
  return createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    if(req.url==='/'&&req.method==='GET'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return res.end(fs.readFileSync('dist/index.html'))
    }
    if(req.url!=='/api/tasks')return res.writeHead(404).end()
    try {
      let input
      if(req.method==='POST'){
        if(req.headers['content-type']!=='application/json')throw Error()
        let body=''
        req.setEncoding('utf8')
        for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error()}
        input=JSON.parse(body)
      }else if(req.method!=='GET') return res.writeHead(405).end()
      let tasks=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):seed
      if(req.method==='POST'){
        tasks=update(tasks,input)
        fs.writeFileSync(file+'.tmp',JSON.stringify(tasks))
        fs.renameSync(file+'.tmp',file)
      }
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(tasks))
    }catch{res.writeHead(400).end()}
  })
}
module.exports=board
if(require.main===module)board('tasks.json').listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173'))
