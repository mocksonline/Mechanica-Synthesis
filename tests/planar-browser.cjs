const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM??'/snap/chromium/current/usr/lib/chromium-browser/chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 try{
  const p=await b.newPage({viewport:{width:1250,height:800}}),errors=[]
  p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message))
  const l=s=>p.locator(s),base=process.env.PLANAR_URL??'http://127.0.0.1:18807/'
  for(const [name,count,nominal] of [['rocker',13,60],['negative',7,60],['platform',9,85]]){
    await p.goto(base+name+'/')
    await l('#drivers input').waitFor()
    assert.equal(await l('#status').innerText(),'通过')
    assert.equal(await l('#parts input').count(),8)
    const shot=await l('canvas').screenshot()
    await l('#drivers input').press('ArrowRight')
    assert(!shot.equals(await l('canvas').screenshot()))
    assert.match(await l('#badge').innerText(),/未抽检/)
    await l('#reset').click()
    assert.equal(Number(await l('#drivers input').inputValue()),nominal)
    await l('nav button').nth(1).click()
    assert.equal(await l('.sample').count(),count)
    await l('.sample').last().click()
    assert.match(await l('#badge').innerText(),/通过/)
    await l('nav button').last().click()
    assert.match(await l('#review').innerText(),/未证明连续无干涉/)
    if(name==='rocker')await p.screenshot({path:'rocker.png'})
    const [download]=await Promise.all([p.waitForEvent('download'),l('header a').click()])
    assert(fs.readFileSync(await download.path(),'utf8').startsWith('ISO-10303-21'))
    console.log(name,count,'poses: PASS render, off-grid motion, reset, replay, review, STEP')
  }
  assert.equal((await p.request.get(base+'unreachable/assembly.step')).status(),404)
  assert.deepEqual(errors,[]);console.log('PASS unreachable has no STEP, no page errors')
 } finally{await b.close()}
})()
