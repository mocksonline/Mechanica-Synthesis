import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,existsSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {routeFor} from '../src/ai-cli.mjs'
const local=p=>fileURLToPath(new URL(p,import.meta.url))
const run=(...args)=>spawnSync(process.execPath,[local('../src/ai-cli.mjs'),...args],{encoding:'utf8'})
const tmp=t=>{const dir=mkdtempSync(join(tmpdir(),'ai-cli-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
test('six fixed routes and output contracts',()=>{
 const list=JSON.parse(run('--list').stdout)
 assert.equal(list.routes.length,6)
 assert.equal(routeFor('mechanica.assembly/0.3').output,'file')
 assert.equal(routeFor('mechanica.modules/0.6').cli,'compose-cli.mjs')
 assert.equal(routeFor('mechanica.tolerance-routes/0.9').cli,'tolerance-routes.mjs')
})
test('unknown schema rejected without writing output',t=>{
 const dir=tmp(t),file=join(dir,'input.json'),out=join(dir,'out')
 writeFileSync(file,JSON.stringify({schema:'../planar-cli.mjs'}))
 assert.equal(run(file,out).status,2);assert(!existsSync(out))
})
test('real tolerance CLI preserves proved and unresolved status',t=>{
 const dir=tmp(t)
 for(const [name,code,status] of [['pass',0,'proved'],['unknown',5,'unresolved']]){
  const out=join(dir,'out ; '+name)
  const result=run(local('../examples/tolerance-'+name+'.json'),out)
  assert.equal(result.status,code,result.stderr);assert.equal(JSON.parse(result.stdout).status,status)
  assert(existsSync(join(out,'tolerances.json')))
 }
})
