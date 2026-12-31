import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'

const routes=[
  ['assembly/0.3','assembly-cli','有向装配树、运动包络与工艺计划，不生成 CAD','file'],
  ['function/0.5','function-cli','定位挡块功能图与候选筛选'],
  ['modules/0.6','compose-cli','串联模块、单平移及可选转轴'],
  ['planar4r/0.7','planar-cli','平面四杆闭环与离散实体检查'],
  ['planar-tolerance/0.8','planar-tolerance-cli','四杆有界公差证明、反例或未决'],
  ['tolerance-routes/0.9','tolerance-routes','仅从已证明的制造组合中择优']
].map(([type,cli,scope,output='directory'])=>({schema:'mechanica.'+type,cli:cli+'.mjs',scope,output}))
export function routeFor(schema){return routes.find(r=>r.schema===schema)}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const args=process.argv.slice(2)
    if(args.length===1&&args[0]==='--list'){
      console.log(JSON.stringify({version:'0.10',routes,exitCodes:{0:'成功',2:'输入或调用错误',4:'未通过、拒绝或无解，含部分入口的未决',5:'公差验算未决'}},null,2))
    }else{
      if(args.length!==2)throw Error('用法：node src/ai-cli.mjs --list 或 INPUT.json NEW_OUTPUT')
      const route=routeFor(JSON.parse(readFileSync(args[0],'utf8'))?.schema)
      if(!route)throw Error('未知或缺失 schema，未调用编译器')
      const file=fileURLToPath(new URL(route.cli,import.meta.url))
      const child=spawnSync(process.execPath,[file,...args],{shell:false,stdio:'inherit'})
      if(child.error)throw child.error
      if(child.status===null)throw Error('子进程中断 '+child.signal)
      process.exitCode=child.status
    }
  }catch(e){console.error(JSON.stringify({status:'error',message:e.message}));process.exitCode=2}
}
