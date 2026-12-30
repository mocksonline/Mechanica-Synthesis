const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM??'/snap/chromium/current/usr/lib/chromium-browser/chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 try{
  const p=await b.newPage({viewport:{width:1250,height:800}}),errors=[]
  p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message))
  const l=s=>p.locator(s),base=process.env.MODULE_URL??'http://127.0.0.1:18806/'
  for(const [name,count,drivers] of [['height-modules',7,1],['stop-function',5,2],['stop-precision',7,2],['stop-fixed',4,1]]){
    await p.goto(base+name+'/cad/')
    await l('#drivers input').first().waitFor()
    assert.equal(await l('#status').innerText(),'通过')
    assert.equal(await l('#drivers input').count(),drivers)
    assert.equal(await l('#parts input').count(),count)
    const shot=await l('canvas').screenshot()
    await l('#drivers input').first().press('End')
    assert(!shot.equals(await l('canvas').screenshot()))
    await l('#reset').click()
    assert.equal(await l('#drivers input').first().inputValue(),'0')
    await l('nav button').nth(1).click()
    await l('.sample').last().click()
    await l('nav button').last().click()
    assert.match(await l('#review').innerText(),/未经供应商确认/)
    const [download]=await Promise.all([p.waitForEvent('download'),l('header a').click()])
    assert(fs.readFileSync(await download.path(),'utf8').startsWith('ISO-10303-21'))
    console.log(name,count,'solids',drivers,'drivers: PASS render, move, reset, replay, assumptions and STEP')
  }
  assert.equal((await p.request.get(base+'stop-infeasible/cad/assembly.step')).status(),404)
  assert.deepEqual(errors,[])
  console.log('PASS no failed STEP, no page errors')
 } finally{await b.close()}
})()
