const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const text=fs.readFileSync(require.resolve('../Resources/archive.js'),'utf8')
const id='sh600900',day='2026-12-11',next='2026-12-14'
const stock={id,boards:2,first:'09:30',last:'09:31',sector:'电力',opens:0,ratio:1,name:'示例',price:10}
function setup(){
  let saved=null,network=false
  const c=vm.createContext({
    Stats:require('../Resources/stats'),Board:require('../Resources/board'),BoardAI:require('../Resources/boardAI'),
    providers:{openai:[]},ai:{provider:'openai',model:'example'},boardReports:new Map(),review:{dates:[day]},
    tab:0,toast(){},E:{clock:()=>({date:next,time:'15:11:00',open:false})},
    send(type,fields){if(type==='saveArchive')saved=fields.reports},
    ask:async(kind,[key])=>network?JSON.stringify({data:{[key]:{day:[[day,0,10],[next,0,11]]}}}):'',
    poolFor:async()=>({complete:true,partial:false,rows:[stock]})
  })
  vm.runInContext(text+';this.store=archive',c)
  return {c,read:()=>saved,recover:()=>{network=true}}
}
test('断网时保留当时的方向与报告，重启后自动补验且不重复规则快照',async()=>{
  const a=setup()
  a.c.initArchive('[]',false)
  a.c.archiveReport({day,created:1,group:'连板',mode:0,source:'ai',names:['示例'],model:'example',provider:'openai',key:'k',picks:[{...stock}],text:'报告\n方向判断 {"600900":"上涨"}'})
  const item=JSON.parse(a.read())[0]
  assert.equal(item.picks[0].call,'上涨');assert.equal(item.text,'报告')
  item.created=Date.parse(day+'T15:10:00+08:00')
  const b=setup()
  b.c.initArchive(JSON.stringify([item]),false)
  assert.ok(b.c.boardReports.has('k'))
  await b.c.syncArchive()
  assert.equal(b.c.store.rows[0].picks[0].outcome,undefined)
  assert.match(b.c.store.status,/等待重试/)
  b.recover();b.c.store.retry=0
  b.c.archiveTick(Date.now())
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(JSON.parse(b.read())[0].picks[0].outcome.hit,true)
  assert.equal(JSON.parse(b.read())[0].picks[0].outcome.continued,true)
  await b.c.syncArchive()
  assert.equal(b.c.store.rows.length,2)
})
test('历史文件读取异常时不覆盖原始数据',async()=>{
  const a=setup()
  a.c.initArchive('{',false);a.recover()
  await a.c.syncArchive()
  assert.ok(a.c.store.invalid)
  assert.equal(a.read(),null)
})
test('同一日线请求并发共享，手动刷新和收盘后另取数据',async()=>{
  const {c}=setup()
  let n=0
  c.ask=async()=>{n++;return JSON.stringify({data:{[id]:{day:[[day,0,10]]}}})}
  await Promise.all([c.dailyData(id),c.dailyInfo(id),c.dailyData(id)])
  assert.equal(n,1)
  await c.dailyInfo(id,true);assert.equal(n,2)
  c.E.clock=()=>({date:'2026-12-15',time:'14:50'})
  await c.dailyInfo(id);assert.equal(n,3)
  c.E.clock=()=>({date:'2026-12-15',time:'15:10'})
  await c.dailyInfo(id);assert.equal(n,4)
})
