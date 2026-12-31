import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {verifyTolerance} from './planar-tolerance.mjs'
const labels={proved:'已证明',counterexample:'存在反例',unresolved:'未决'}
export function reviewTolerance(r){
  const c=r.closure,f=r.fits,p=r.plates
  const lines=[r.title+' · '+labels[r.status],'单位 mm、度。判据为严格大于所需余量。名义闭环 '+(r.nominalStatus==='pass'?'通过':r.nominalStatus),
    '全行程闭环 · '+labels[c.status]+'，相对角区间 '+JSON.stringify(c.relativeRangeDeg)+'°，极值候选 '+JSON.stringify(c.criticalDeg)+'°',
    'BD 外包 '+JSON.stringify(c.distanceBounds)+'，须严格位于 '+JSON.stringify(c.requiredOpenInterval)+' 内。',
    '内、外裕量保守下界 '+c.margins.inner+'、'+c.margins.outer+' mm。'+(c.branchAltitudeLower==null?'未建立统一分支裕量。':'分支高度至少 '+c.branchAltitudeLower+' mm，两根间距至少 '+c.signedBranchSeparationLower+' mm。'),
    '局部孔销配合 · '+labels[f.status]+'，最小孔径 '+f.minHole+'，最大销径 '+f.maxPin+'，剩余径向间隙 '+f.radialClearance+'，扣除要求后 '+f.margin+' mm。',
    '六对板件轴向分离 · '+labels[p.status]+'，最小层间隙 '+p.minGap+'，扣除要求后 '+p.margin+' mm。']
  for(const [name,item] of [['闭环',c],['孔销',f],['板件',p]])if(item.witness)lines.push(name+'反例 '+JSON.stringify(item.witness))
  if(c.status==='unresolved')lines.push('保守界未能证明，且没有确认的反例。不能据此判定通过或失败。')
  return [...lines,'误差源 '+JSON.stringify({errors:r.input.errors,fit:r.input.fit,layers:r.input.layers}),...r.assumptions].join('\n')+'\n'
}
export function compileTolerance(input,out){
  mkdirSync(out)
  let r,text
  try{
    r=verifyTolerance(JSON.parse(readFileSync(input,'utf8')))
    text=reviewTolerance(r)
  }catch(e){
    r={status:'invalid',code:e.code??'INVALID_INPUT',message:e instanceof SyntaxError?'JSON 语法错误':e.message,detail:e.detail}
    text=r.code+' · '+r.message+'\n'+JSON.stringify(r.detail??{})+'\n'
  }
  writeFileSync(join(out,'tolerances.json'),JSON.stringify(r,null,2)+'\n')
  writeFileSync(join(out,'review.txt'),text)
  return r
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.argv.length!==4)throw Error('用法：node src/planar-tolerance-cli.mjs INPUT.json NEW_OUTPUT')
    const r=compileTolerance(process.argv[2],process.argv[3])
    console.log(JSON.stringify({status:r.status,nominal:r.nominalStatus,closure:r.closure?.status,fit:r.fits?.status,plates:r.plates?.status,code:r.code}))
    process.exitCode=({proved:0,invalid:2,counterexample:4,unresolved:5})[r.status]
  }catch(e){console.error(e.message);process.exitCode=2}
}
