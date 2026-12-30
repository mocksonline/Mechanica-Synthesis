import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {assembly,ensure} from './assembly.mjs'
import {routes} from './routes.mjs'
import {sweep} from './sweep.mjs'
const read=file=>JSON.parse(readFileSync(file,'utf8'))
export function compileAssembly(doc,catalog=read(new URL('../catalog/stock.json',import.meta.url))){
  const model=assembly(doc),nominal=model.solve(),manufacturing=routes(model,catalog)
  const staticCheck=sweep(model,[nominal.q,nominal.q],{maxDepth:0,maxSamples:3})
  nominal.interference={status:staticCheck.status,hits:staticCheck.hits,unresolved:staticCheck.unresolved}
  nominal.checkStatus=nominal.status
  if(nominal.status==='pass')nominal.status=staticCheck.status
  const motion=doc.path===undefined?null:sweep(model,model.ir.path,model.ir.sweep)
  const states=[nominal.status,manufacturing.status,motion?.status]
  const status=states.includes('fail')?'fail':states.includes('unresolved')?'unresolved':'pass'
  return {schema:'mechanica.plan/0.3',status,units:{length:'mm',angle:'deg',matrix:'column-major'},
    parameters:model.parameters,kinematics:{independentDrivers:model.drivers.size,
      grounded:[...model.parts.values()].filter(p=>p.ground).map(p=>p.id),joints:model.ir.joints},drivers:[...model.drivers.values()],nominal,motion,manufacturing,
    limitations:['Directed tree, driven pose; no inverse closed-loop solver.','No physical load, real process capability or production certification.']}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    ensure(process.argv.length===4,'Usage: node src/assembly-cli.mjs input.json new-plan.json')
    const result=compileAssembly(read(process.argv[2]))
    writeFileSync(process.argv[3],JSON.stringify(result,null,2)+'\n',{flag:'wx'})
    console.log(JSON.stringify({status:result.status,selected:result.manufacturing.selected?.id,samples:result.motion?.samples}))
    if(result.status!=='pass')process.exitCode=4
  }catch(e){console.error(JSON.stringify({code:e.code??'INVALID_INPUT',message:e.message,detail:e.detail}));process.exitCode=2}
}
