export function permittedNote(path:string,text:string,opts?:{tags?:string[],folders?:string[]}):boolean
export function knowledge(vault: Record<string,string>,opts?:{now?:Date,allow?:(p:string)=>boolean,links?:(text:string)=>string[],resolve?:(link:string,from:string)=>string|undefined,tags?:string[],folders?:string[]}):{
 paths:string[],search:(query:string,limit?:number,offset?:number)=>{path:string,snippet:string,position:number,total:number,match:string,date:string}[],
 read:(path:string,offset?:number,length?:number)=>{path:string,text:string,next:number|null},
 traverse:(path:string,depth?:number,limit?:number,direction?:'in'|'out'|'both')=>{root:string,nodes:{path:string,depth:number,via:string,snippet:string}[],edges:{from:string,to:string}[],truncated:boolean}
}
