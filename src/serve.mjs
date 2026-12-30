import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const dir=fs.realpathSync(process.argv[2]||"out"),host=process.env.HOST||"127.0.0.1",port=Number(process.env.PORT||8783);
const mime={".html":"text/html; charset=utf-8",".js":"application/javascript",".json":"application/json",".css":"text/css; charset=utf-8",".csv":"text/csv; charset=utf-8",".step":"application/octet-stream"};
http.createServer((req,res)=>{
 if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405).end();return;}
 try{
 const rel=decodeURIComponent(new URL(req.url,"http://local").pathname).replace(/^\/+/,"")||"index.html";
 let f=path.resolve(dir,rel);if(!f.startsWith(dir+path.sep))throw Error("path");
 if(fs.statSync(f).isDirectory())f=path.join(f,"index.html");
 if(!fs.realpathSync(f).startsWith(dir+path.sep))throw Error("path");
 res.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");res.setHeader("X-Content-Type-Options","nosniff");
 if(req.method==="HEAD")res.writeHead(200).end();else fs.createReadStream(f).pipe(res);
 }catch{res.writeHead(404).end("Not found");}
}).listen(port,host,()=>console.log("http://"+host+":"+port));
