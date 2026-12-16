const {test}=require('node:test')
const assert=require('node:assert/strict')
const A=require('../Resources/boardAI.js')
const v={day:'2026-12-15',pool:{partial:false,complete:true},broken:{complete:true},
  after:{private:'FUTURE'},nextById:new Map(),stages:[{stage:1,n:3,hits:1}],
  ranked:Array.from({length:9},(_,i)=>({name:'证券'+i,code:'60000'+i,boards:i<3?2:1,private:'SECRET',sector:'示例',score:80-i})),
  opened:[{name:'已开板',code:'600012',boards:0}]}
test('推演只发送所选组前五，排除次日表现和无关信息',()=>{
  const d=A.sample(v,1,'11:00:00')
  assert.equal(d.候选.length,5);assert.equal(d.候选[0].名称,'证券3')
  assert.equal(d.截止北京时间,'2026-12-15 15:00:00')
  assert.doesNotMatch(JSON.stringify(d),/FUTURE|SECRET|证券8/)
  assert.equal(A.sample(v,0,'11:00:00').候选.length,3)
  assert.equal(A.sample(v,2,'11:00:00').候选[0].名称,'已开板')
  assert.equal(A.sample({...v,ranked:[]},0,'11:00:00'),null)
})
test('公告只保留同代码、截点之前、去重的标题，忽略次日披露',()=>{
  const notice=(time,title,code='600000')=>({display_time:time,title,codes:[{stock_code:code}]})
  const raw=JSON.stringify({data:{list:[
    notice('2026-12-15 11:01:00','未来'),notice('2026-12-15 10:20:01','别的股','600999'),
    notice('2026-12-15 10:30:00:000','标题A'),notice('2026-12-15 10:00:00','标题A'),
    notice('2026-12-12 10:00:00','标题B'),notice('2026-12-08 09:00:00','过早')]}})
  const snapshot=A.sample({...v,pool:{partial:true}},0,'11:00:00')
  assert.deepEqual(A.notices(raw,'600000','2026-12-09',snapshot.截止北京时间).map(n=>n.标题),['标题A','标题B'])
  assert.equal(A.notices('bad','600000','',''),null)
})
