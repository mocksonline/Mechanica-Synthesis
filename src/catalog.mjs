import {readFileSync} from "node:fs";
const loadRelative=url=>JSON.parse(readFileSync(new URL(url,import.meta.url),"utf8"));
export const defaultTypes=()=>new CatalogTypes(loadRelative("../catalog/types.json"));
export const defaultComponents=()=>loadRelative("../catalog/components.json").components;
export const externalSources=()=>loadRelative("../catalog/external-sources.json");
function bad(msg,code="INVALID_CATALOG"){throw Object.assign(new Error(msg),{code});}
function finitePositive(x){return typeof x==="number"&&Number.isFinite(x)&&x>0;}
export class CatalogTypes{
  constructor(doc){
    if(doc?.schema!=="mechanica.types/0.1"||!Array.isArray(doc.types)||!Array.isArray(doc.port_pairs))bad("Invalid type registry schema");
    this.map=new Map();this.pairs=doc.port_pairs;
    for(const t of doc.types){if(!t?.id||this.map.has(t.id))bad("Missing or duplicate type ID");this.map.set(t.id,t);}
    for(const id of this.map.keys())this.describe(id);
  }
  describe(id){
    if(!this.map.has(id))bad("Unknown type: "+id,"UNKNOWN_TYPE");
    const lineage=[],seen=new Set();let cur=this.map.get(id);
    while(cur){if(seen.has(cur.id))bad("Type inheritance cycle: "+cur.id);seen.add(cur.id);lineage.unshift(cur);if(cur.parent&&!this.map.has(cur.parent))bad("Unknown parent: "+cur.parent);cur=cur.parent?this.map.get(cur.parent):null;}
    const inheritedRequired={},traits=new Set(),ports=new Map();
    for(const t of lineage){Object.assign(inheritedRequired,t.required??{});for(const tr of t.traits??[])traits.add(tr);for(const p of t.ports??[]){if(!p.id||!p.kind)bad("Malformed port on "+t.id);ports.set(p.id,p);}}
    return {id,label:this.map.get(id).label,abstract:!!this.map.get(id).abstract,lineage:lineage.map(t=>t.id),required:inheritedRequired,traits:[...traits],ports:[...ports.values()]};
  }
  isA(id,parent){if(!this.map.has(parent))bad("Unknown parent type: "+parent,"UNKNOWN_TYPE");return this.describe(id).lineage.includes(parent);}
  list(parent="component"){return [...this.map.keys()].filter(id=>this.isA(id,parent)).map(id=>this.describe(id));}
  validate(record){
    if(!record?.id||!record.type)bad("Catalog record requires id and type");
    let type=this.describe(record.type);
    if(type.abstract)bad("Cannot instantiate abstract type: "+record.type);
    for(const [key,def] of Object.entries(type.required)){
      const value=record.params?.[key]??record[key];
      if(def.kind==="number"&&!finitePositive(value))bad(record.id+" missing or invalid "+key);
      if(def.kind==="string"&&(typeof value!=="string"||!value))bad(record.id+" missing or invalid "+key);
    }
    const ports=type.ports.map(p=>({id:p.id,kind:p.kind,params:Object.fromEntries(Object.entries(p.params??{}).map(([k,v])=>[k,typeof v==="string"&&v.startsWith("$")?(record.params?.[v.slice(1)]??record[v.slice(1)]):v]))}));
    for(const p of ports)if(Object.values(p.params).some(v=>v===undefined))bad("Unresolved port parameter on "+record.id);
    return {record,type,ports};
  }
  query(records,parent="component"){
    if(!this.map.has(parent))bad("Unknown parent type: "+parent,"UNKNOWN_TYPE");
    return records.map(r=>this.validate(r)).filter(r=>this.isA(r.type.id,parent));
  }
  compatible(a,portA,b,portB){
    const x=this.validate(a).ports.find(p=>p.id===portA),y=this.validate(b).ports.find(p=>p.id===portB);
    if(!x||!y)return {compatible:false,reason:"PORT_NOT_FOUND"};
    const pair=this.pairs.find(p=>(p.a===x.kind&&p.b===y.kind)||(p.b===x.kind&&p.a===y.kind));
    if(!pair)return {compatible:false,reason:"PORT_KIND_MISMATCH",left:x,right:y};
    const mismatch=pair.match.filter(k=>x.params[k]!==y.params[k]||x.params[k]===undefined);
    return {compatible:mismatch.length===0,reason:mismatch.length?"PORT_NOMINAL_MISMATCH":"NOMINAL_INTERFACE_MATCH_ONLY",mismatch,left:x,right:y};
  }
}
