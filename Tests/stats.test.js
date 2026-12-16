const {test}=require('node:test')
const assert=require('node:assert/strict')
const S=require('../Resources/stats')
const E=require('../Resources/core')
const cfg=S.radarDefaults
const day='2026-12-11',next='2026-12-14',id='sh600900'
const p={qty:200,cost:9,added:50,entry:11,day}
const q={date:day,prev:10,price:12,time:'10:11:00',upper:12}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,String(a)+' != '+b)
test('持仓当日新买入部分以买入均价为基准，跨日自动恢复昨收口径',()=>{
  const v=S.value(p,q)
  assert.equal(v.daily,350)
  assert.equal(v.profit,600)
  near(v.rate,100/3)
  assert.equal(S.value(p,{...q,date:next}).daily,400)
  assert.equal(S.value({...p,added:200},q).daily,200)
  assert.equal(S.value({...p,cost:0},q).rate,null)
  assert.equal(S.value(p,null),null)
})
test('持仓拒绝无效数量与成本',()=>{
  for(const change of [{cost:-1},{qty:1.5},{qty:0},{qty:Infinity},{added:201},{added:-1},{entry:0},{entry:NaN}])assert.ok(!S.holdingValid({...p,...change}))
})
test('报价读取源涨停价，不猜板幅',()=>{
  const a=Array(62).fill('')
  Object.assign(a,{1:'示例',2:'600900',3:'12',4:'10',30:'20261211101100',32:'20',47:'12',61:'GP-A'})
  const quote=E.parse('v_sh600900="'+a.join('~')+'";')[id]
  assert.equal(quote.upper,12);assert.equal(quote.kind,'GP-A')
  assert.equal(S.observe(quote,[],cfg).sealed,true)
  assert.equal(S.observe({...quote,upper:null},[],cfg).sealed,null)
})
test('急涨与放量用相邻窗口，排除当前未结束的分钟，不跨午休',()=>{
  const rows=[['10:00',100],['10:05',200],['10:06',220],['10:10',500],['10:11',2000]].map(([time,total])=>({time,total,price:10}))
  const o=S.observe(q,rows,cfg)
  near(o.move,20);assert.equal(o.multiple,3)
  assert.equal(S.observe(q,rows.slice(1),cfg).multiple,null)
  assert.equal(S.observe({...q,time:'13:01:00'},rows,cfg).move,null)
  assert.equal(S.observe(q,[],cfg).multiple,null)
})
test('同次报价去重，持续触发只报一次，冷却结束后重新跨线才报',()=>{
  const mem={}
  const scan=(ms,move,sealed,multiple=0,date=day)=>S.events({...q,date,ms},{move,sealed,multiple},cfg,mem,ms).map(e=>e.key)
  assert.deepEqual(scan(1,2,true,3),['up','vol','seal'])
  assert.deepEqual(scan(1,0,false),[])
  assert.deepEqual(scan(400000,3,true,4),[])
  assert.deepEqual(scan(400001,-2,false),['down','break'])
  assert.deepEqual(scan(400002,2,true),['up','seal'])
  assert.deepEqual(scan(400003,-2,false),[])
  assert.deepEqual(scan(400004,-2,false,3,next),['down','vol'])
})
test('只记录候选中明确判断的代码，缺少或异常模型格式不猜方向',()=>{
  const a=S.splitReport('分析正文\n方向判断：{"600900":"上涨","000001":"下跌"}',[{id}])
  assert.deepEqual(a,{text:'分析正文',calls:{[id]:'上涨'}})
  for(const s of ['明天大概率上涨','方向判断 {bad}','方向判断 {"600900":"看好"}'])assert.deepEqual(S.splitReport(s,[{id}]).calls,{})
})
test('只认下一实际交易日，收盘缓冲结束前与停牌缺价时暂缓',()=>{
  const days=[day,next,'2026-12-15']
  assert.equal(S.nextDate(days,day,{date:next,time:'15:09:00'}),null)
  assert.equal(S.nextDate(days,day,{date:next,time:'15:10:00'}),next)
  assert.equal(S.nextDate(days,'2026-12-10',{date:next,time:'15:10:00'}),null)
  assert.equal(S.result([[day,0,10],[days[2],0,11]],day,next,id,null,'上涨'),null)
})
test('方向与连板各自验证，缺项与不完整样本不当作失败',()=>{
  const compare=(call,pool,price=11)=>S.result([[day,0,10],[next,0,price]],day,next,id,pool,call)
  const pool={complete:true,rows:[{id,boards:2}]}
  assert.equal(compare('上涨',pool).hit,true)
  assert.equal(compare('上涨',pool).continued,true)
  assert.equal(compare('下跌',pool).hit,false)
  assert.equal(compare('观望',pool).hit,null)
  assert.equal(compare('上涨',pool,10).hit,false)
  for(const change of [{complete:false},{partial:true},{rows:[]},{rows:[{id,boards:null}]}])assert.equal(compare('上涨',{...pool,...change}).continued,null)
  assert.equal(compare('下跌',null,9).hit,true)
})
test('同组重算、同股多组、历史补做去重，验证上涨率、方向、连板和复合回撤',()=>{
  const pick=(id,gain,hit,continued,boards=1)=>({id,boards,outcome:{hit,gain,continued}})
  const a={source:'ai',mode:0,day,created:1,picks:[pick('a',20,true,true),pick('b',0,false,false),{id:'pending'}]}
  const b={...a,day:next,created:3,picks:[pick('a',-10,null,null)]}
  const c={...a,day:'2026-12-15',created:4,picks:[pick('b',-10,true,false,0)]}
  const out=S.summarize([c,b,a,{...a,created:2,picks:[pick('z',80,true,true)]},{...a,mode:1,created:2,picks:[pick('a',30,true,true)]},{...a,mode:2,replay:true,picks:[pick('x',90,true,true)]}])
  assert.deepEqual(out.up,{hits:1,n:4});assert.deepEqual(out.accuracy,{hits:2,n:3})
  assert.deepEqual(out.limit,{hits:1,n:2});near(out.avg,0);near(out.drawdown,19)
  assert.equal(out.pending,1)
  assert.equal(S.summarize([]).drawdown,null)
})
