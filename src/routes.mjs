import {analyzeManufacturing} from './manufacturing.mjs'
import {estimateAdditive} from './additive.mjs'
import {ensure} from './assembly.mjs'
const money=n=>Math.round(n*100)/100
const processes=['purchased','profile','cut','cnc','fdm']
export function routes(model,catalog){
  const policy={maxProfileSideFeatures:0,maxCncSetupDirectionsPerPart:1,allowFdm:false,...model.ir.policy}
  const parts=[...model.parts.values()].sort((a,b)=>a.id<b.id?-1:1)
  let count=1
  for(const p of parts){
    ensure(Array.isArray(p.options)&&p.options.length,'MISSING_ROUTES',{id:p.id})
    const ids=new Set()
    for(const o of p.options){
      ensure(/^[a-zA-Z0-9_.-]+$/.test(o.id)&&typeof o.id==='string'&&!ids.has(o.id)&&processes.includes(o.process),'INVALID_ROUTE',{id:p.id})
      ids.add(o.id)
      ensure(Number.isFinite(o.cost)&&o.cost>=0,'INVALID_ROUTE_PRICE',{id:p.id})
      ensure(Array.isArray(o.features??[])&&(!o.features?.length||['cnc','profile'].includes(o.process)),'INVALID_FEATURE_ROUTE',{id:p.id})
      if(o.process==='cnc')ensure(o.features?.length,'MISSING_CNC_FEATURES',{id:p.id})
      if(o.process==='profile')ensure(o.stockClass==='profile','PROFILE_STOCK',{id:p.id})
      if(o.process==='fdm')ensure(o.print&&Number.isFinite(o.print.handlingMinutes)&&o.print.handlingMinutes>=0,'INVALID_PRINT',{id:p.id})
    }
    count*=p.options.length
    ensure(count<=4096,'ROUTE_LIMIT',{count})
  }
  if(policy.maxEstimatedCostCNY!==undefined)ensure(Number.isFinite(policy.maxEstimatedCostCNY)&&policy.maxEstimatedCostCNY>=0,'INVALID_BUDGET')
  const candidates=[]
  function visit(chosen){
    if(chosen.length<parts.length){
      for(const o of parts[chosen.length].options)visit([...chosen,o])
      return
    }
    const program={schema:'mechanica.manufacturing/0.1',parts:[]},costs=[],reasons=[],selections=[]
    for(const [i,o] of chosen.entries()){
      const p=parts[i]
      selections.push({part:p.id,route:o.id,process:o.process})
      costs.push({name:p.id,op:o.process,cost:o.cost})
      program.parts.push({id:p.id,stockClass:o.stockClass,features:o.features??[]})
      if(o.process==='fdm'){
        const f=estimateAdditive({...o.print,id:p.id,loadRole:p.loadRole??'primary'},policy,catalog)
        reasons.push(...f.diagnostics.map(d=>({...d,part:p.id})))
        costs.push(...f.costs.map(c=>({...c,part:p.id})))
      }
    }
    const m=analyzeManufacturing(program,policy,catalog.prices)
    reasons.push(...m.diagnostics);costs.push(...m.costs)
    const total_cost=money(costs.reduce((s,c)=>s+c.cost,0))
    ensure(Number.isFinite(total_cost),'INVALID_TOTAL')
    if(total_cost>policy.maxEstimatedCostCNY)reasons.push({code:'COST_LIMIT',total_cost})
    candidates.push({id:selections.map(x=>x.part+'='+x.route).join('|'),selections,total_cost,accepted:!reasons.length,
      reasons,costs,sideFeatures:m.sideFeatures,setupGroups:m.setupGroups})
  }
  visit([])
  candidates.sort((a,b)=>a.total_cost-b.total_cost||a.sideFeatures-b.sideFeatures||a.setupGroups.length-b.setupGroups.length||(a.id<b.id?-1:1))
  const selected=candidates.find(c=>c.accepted)??null
  return {status:selected?'pass':'fail',selected,candidates,currency:catalog.currency,
    scope:'Finite declared geometry-equivalent alternatives. Base costs include stock, cuts and purchase; registered machining and FDM fees added separately.'}
}
