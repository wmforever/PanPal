const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8')
test('WebKit 面板脚本共享命名空间，不重复声明全局变量',()=>{
  const sources=Array.from(read('Resources/index.html').matchAll(/<script src="([^"]+)"/g),m=>m[1])
  assert.ok(sources.includes('companions.js'))
  new vm.Script(sources.map(f=>read('Resources/'+f)).join('\n;\n'))
})
test('桌面快速切换只展示最后选择的宠物，保留原报价',()=>{
  const images=[],bubble={style:{}}
  let current={getAttribute:()=> 'pet.svg',replaceWith(img){current=img}}
  const script=read('Resources/pet.html').match(/<script>([\s\S]+?)<\/script>/)[1]
  const ctx={window:{webkit:{messageHandlers:{app:{postMessage(){}}}}},Image:class {
    constructor(){images.push(this)}
    getAttribute(k){return this[k]}
    replaceWith(img){current=img}
  },document:{querySelector:k=>k==='#bubble'?bubble:current}}
  vm.runInNewContext(script,ctx)
  ctx.say('报价示例')
  ctx.setCompanion('fox','小狐狸')
  ctx.setCompanion('panda','熊猫')
  images[1].onload();images[0].onload()
  assert.equal(current.src,'panda.svg')
  assert.equal(bubble.textContent,'报价示例')
  ctx.setCompanion('shiba','柴犬')
  ctx.setCompanion('panda','熊猫')
  images[2].onload()
  assert.equal(current.src,'panda.svg')
})
