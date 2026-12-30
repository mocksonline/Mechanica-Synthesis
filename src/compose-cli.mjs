import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {enumerateModules} from './compose.mjs'
import {limits} from './function-rules.mjs'
import {compileAssembly} from './assembly-cli.mjs'
import {compileCad} from './cad-cli.mjs'
const read=f=>JSON.parse(readFileSync(f,'utf8'))
const save=(dir,file,data)=>writeFileSync(join(dir,file),JSON.stringify(data,null,2)+'\n')
const scope=[...limits,'功能端点按名义运动学复核；公差预算属于示例假设。高度支撑不含锁止、防坠和载荷校核。']
function summary(r){
  const lines=[r.title+' · 模块组合复核',r.selected?'已选 '+r.selected.id+' · '+r.selected.cost+' 元':'未通过 · 不交付 STEP']
  for(const e of r.errors)lines.push(e.code+' · '+e.message+' '+JSON.stringify(e.detail??{}))
  for(const c of r.candidates){
    lines.push('',c.id+' · '+({eligible:'备选，未建实体',rejected:'拒绝',selected:'已验证示例'})[c.status]+(c.cost==null?'':' · '+c.cost+' 元'))
    for(const t of c.trace)lines.push('  '+t.input+' → '+t.output+' · '+t.module+' · '+t.refs.join('、'))
    if(c.face)lines.push('  工作面中心端点（零偏转，mm） '+JSON.stringify(c.face.endpoints))
    for(const {code,message,...detail} of c.errors)lines.push('  '+code+' · '+message+' '+JSON.stringify(detail))
  }
  return [...lines,'',...scope].join('\n')+'\n'
}
export async function compileModules(input,out){
  mkdirSync(out)
  const r={schema:'mechanica.module-report/0.6',title:'功能图',status:'fail',selected:null,candidates:[],errors:[],scope,cadAttempts:0}
  try{
    const {graph,candidates}=enumerateModules(read(input))
    r.title=graph.title;r.graph=graph;r.candidates=candidates.map(c=>c.record)
    for(const {ir,record:c} of candidates){
      if(c.status!=='eligible')continue
      const plan=compileAssembly(ir)
      if(plan.status!=='pass'){
        c.status='rejected';c.errors.push({code:'PLAN_FAILED',message:'装配或运动包络未通过',nominal:plan.nominal.interference,motion:plan.motion?.status})
        continue
      }
      const tmp=mkdtempSync(join(out,'.trial-'))
      try{
        save(tmp,'assembly.json',ir)
        const dest=join(tmp,'cad')
        r.cadAttempts++
        c.validation=await compileCad(join(tmp,'assembly.json'),dest)
        const report=read(join(dest,'report.json'))
        if(c.validation.status!=='pass'||report.total_cost!==c.cost||plan.manufacturing.selected.id!==c.route){
          c.status='rejected';c.errors.push({code:'CAD_FAILED',message:'实体或制造路线复核未通过',samples:report.samples.filter(s=>s.status!=='pass')})
          continue
        }
        report.messages.unshift(...scope)
        save(dest,'report.json',report);save(dest,'assembly.json',ir)
        writeFileSync(join(dest,'review.txt'),scope.join('\n')+'\n\n'+readFileSync(join(dest,'review.txt'),'utf8'))
        renameSync(dest,join(out,'cad'))
        c.status='selected';r.selected={id:c.id,cost:c.cost,route:c.route};r.status='pass';break
      }finally{rmSync(tmp,{recursive:true,force:true})}
    }
    if(!r.selected)r.errors.push({code:'NO_SOLUTION',message:'没有组合满足全部功能、制造及验收义务。'})
  }catch(e){
    r.status='invalid'
    r.errors.push({code:e.code??'INVALID_INPUT',message:e instanceof SyntaxError?'JSON 语法错误':e.message,detail:e.detail})
  }
  save(out,'composition.json',r)
  writeFileSync(join(out,'composition.txt'),summary(r))
  return r
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.argv.length!==4)throw Error('用法：node src/compose-cli.mjs INPUT.json NEW_OUTPUT')
    const r=await compileModules(process.argv[2],process.argv[3])
    console.log(JSON.stringify({status:r.status,selected:r.selected,cadAttempts:r.cadAttempts,errors:r.errors}))
    process.exitCode=r.status==='pass'?0:r.status==='fail'?4:2
  }catch(e){console.error(e.message);process.exitCode=2}
}
