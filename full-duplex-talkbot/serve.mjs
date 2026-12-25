import {createServer} from 'node:http'
import {statSync,createReadStream} from 'node:fs'
import {extname} from 'node:path'
let host='127.0.0.1:18739'
const mime={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html; charset=utf-8','.json':'application/json','.css':'text/css','.wasm':'application/wasm'}
const server=createServer((req,res)=>{
 const path=req.url.split('?')[0].replace(/^\/$/,'/index.html')
 if(req.headers.host!==host||!/^\/[a-zA-Z0-9./_-]+$/.test(path)||path.includes('..')||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return}
 const f=new URL('./site'+path,import.meta.url)
 const st=statSync(f,{throwIfNoEntry:false})
 if(!st?.isFile()){res.writeHead(404);res.end();return}
 const n=st.size,range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
 const start=range?+range[1]:0,end=range?.[2]?Math.min(+range[2],n-1):n-1
 if(end<start){res.writeHead(416);res.end();return}
 res.writeHead(range?206:200,{'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY','Content-Type':mime[extname(path)]||'application/octet-stream','Content-Length':end-start+1,'Accept-Ranges':'bytes',ETag:'"'+n+'-'+Math.floor(st.mtimeMs)+'"',...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+n}:{})})
 if(req.method==='HEAD')return res.end()
 const stream=createReadStream(f,{start,end});res.on('close',()=>stream.destroy());stream.pipe(res)
})
// Leave an existing session intact. A new launch may need a newer static file map.
server.once('error',error=>{
 if(error.code!=='EADDRINUSE')throw error
 server.listen(0,'127.0.0.1')
})
server.once('listening',()=>{
 host='127.0.0.1:'+server.address().port
 const profile=process.argv.includes('--decision')?'mixed':process.env.TALK_TURN_MODEL
 const url='http://'+host+'/'+(['mixed','baseline'].includes(profile)?'?decision='+profile:'')
 console.log(url)
})
server.listen(18739,'127.0.0.1')
