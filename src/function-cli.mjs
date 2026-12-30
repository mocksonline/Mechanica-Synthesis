import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {rules,limits,enumerateFunctions} from './function-rules.mjs'
import {compileAssembly} from './assembly-cli.mjs'
import {compileCad} from './cad-cli.mjs'
const save=(dir,file,data)=>writeFileSync(join(dir,file),JSON.stringify(data,null,2)+'\n')
const read=file=>JSON.parse(readFileSync(file,'utf8'))
function diagnostic(e){
  return {code:e.code??'INVALID_INPUT',message:e instanceof SyntaxError?'JSON 语法错误':e.message,detail:e.detail}
}
function describe(report){
  const lines=[report.title+' · 功能编译',report.selected?'通过 · '+report.selected.id+' · '+report.selected.cost+' 元':'未通过 · 不交付 STEP']
  for(const e of report.errors)lines.push(e.code+' · '+e.message+' '+JSON.stringify(e.detail??{}))
  for(const c of report.candidates){
    const status={selected:'已选',eligible:'成本较高，未建实体',rejected:'已排除'}[c.status]
    lines.push('',c.id+' · '+status+' · 估算 '+c.cost+' 元',
      '工作空间 '+c.dimensions.extent.join(' × ')+' mm，挡面误差上界 '+c.tolerances.error+' mm，剩余间隙 '+c.tolerances.clearance+' mm')
    for(const {code,message,...detail} of c.errors)lines.push('  '+code+' · '+message+' '+JSON.stringify(detail))
  }
  lines.push('','采用的规则')
  for(const r of rules)lines.push(r.id+' · '+r.requires+r.cost+' 复核 '+r.verify)
  return [...lines,'',...limits].join('\n')+'\n'
}
export async function compileFunction(input,out){
  mkdirSync(out)
  const report={schema:'mechanica.function-report/0.5',status:'fail',title:'功能意图',rules,limits,
    candidates:[],errors:[],selected:null,cadAttempts:0}
  try{
    const doc=read(input)
    const {normalized,candidates}=enumerateFunctions(doc)
    report.title=normalized.title
    report.normalized=normalized
    report.candidates=candidates.map(c=>c.record)
    for(const {doc:ir,record:c} of candidates){
      if(c.errors.length)continue
      const plan=compileAssembly(ir)
      if(plan.status!=='pass'){
        c.errors.push({code:'PLAN_REJECTED',message:'运动包络、名义约束或制造路线未通过',status:plan.status,
          nominal:plan.nominal.interference,unknown:plan.motion?.unresolved,hits:plan.motion?.hits})
        c.status='rejected';continue
      }
      const tmp=mkdtempSync(join(out,'.trial-'))
      try{
        const file=join(tmp,'assembly.json'),dest=join(tmp,'cad')
        save(tmp,'assembly.json',ir)
        report.cadAttempts++
        const result=await compileCad(file,dest)
        const review=read(join(dest,'report.json'))
        c.validation=result
        if(result.status!=='pass'||review.total_cost!==c.cost){
          c.status='rejected'
          c.errors.push({code:'CAD_REJECTED',message:'实体抽检、包络或路线成本复核未通过',result,
            samples:review.samples.filter(s=>s.status!=='pass')})
          continue
        }
        review.messages.unshift(...limits)
        save(dest,'report.json',review)
        writeFileSync(join(dest,'review.txt'),limits.join('\n')+'\n\n'+readFileSync(join(dest,'review.txt'),'utf8'))
        renameSync(file,join(dest,'assembly.json'))
        renameSync(dest,join(out,'cad'))
        c.status='selected'
        report.selected={id:c.id,cost:c.cost,route:c.selectedRoute}
        report.status='pass'
        break
      }finally{rmSync(tmp,{recursive:true,force:true})}
    }
    if(!report.selected)report.errors.push({code:'NO_FEASIBLE_STRUCTURE',message:'没有结构同时满足已声明的硬约束和几何检查。'})
  }catch(e){
    report.errors.push(diagnostic(e));report.status='invalid'
  }
  save(out,'synthesis.json',report)
  writeFileSync(join(out,'synthesis.txt'),describe(report))
  return report
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.argv.length!==4)throw Error('用法：node src/function-cli.mjs INPUT.json NEW_OUTPUT')
    const r=await compileFunction(process.argv[2],process.argv[3])
    console.log(JSON.stringify({status:r.status,selected:r.selected,cadAttempts:r.cadAttempts,errors:r.errors}))
    process.exitCode=r.status==='pass'?0:r.status==='fail'?4:2
  }catch(e){console.error(JSON.stringify(diagnostic(e)));process.exitCode=2}
}
