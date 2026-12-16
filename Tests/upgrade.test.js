const {test}=require('node:test')
const assert=require('node:assert/strict')
const P=require('../Resources/paper')
const R=require('../Resources/research')
const E=require('../Resources/core')
const id='sh600900',date='2026-12-16',prev='2026-12-15'
const at=(time,day=date)=>Date.parse(day+'T'+time+':00+08:00')
const q={id,name:'A',price:10,volume:500,date,time:'09:35:00',ms:at('09:35')}
const fill=(a,price,side,qty,day=date)=>P.order(a,{...q,price,date:day},side,qty,'测试',true)
test('日线指标初始化、平盘、金叉及布林突破',()=>{
  const rows=Array.from({length:30},(_,i)=>['2026-11-'+String(i+1).padStart(2,'0'),10,10,10,10])
  const data=E.series(rows,{...q,price:12,high:12,low:10})
  assert.equal(data[7].k,undefined);assert.equal(data[8].k,50)
  assert.equal(data[19].bollDown,10);assert.equal(data[24].dif,undefined)
  assert.equal(data[25].hist,0)
  const p=data.at(-1)
  assert.ok(Math.abs(p.dif-(4/13-4/27))<1e-10)
  assert.ok(Math.abs(p.dea-p.dif/5)<1e-10)
  assert.ok(Math.abs(p.bollUp-10.1-2*Math.sqrt(.19))<1e-10)
  assert.ok(p.j>p.k&&p.k>p.d)
  const rule={parts:[{key:'dif',op:'up'},{key:'bollUp',op:'up'}]}
  assert.equal(E.test(rule,data),true);assert.equal(E.test(rule,data,25),null)
  assert.match(E.summary(rule),/DIF 上穿 DEA/)
})
test('盘前与盘后窗口按北京时间、配置锁定及每日去重',()=>{
  const s={am:'08:30',pm:'15:30',sent:{},profile:'p'}
  assert.equal(R.due(at('08:29'),s,'p'),undefined)
  assert.equal(R.due(at('08:30'),s,'p'),'am')
  assert.equal(R.due(at('09:30'),s,'p'),undefined)
  assert.equal(R.due(at('15:30'),s,'p'),'pm')
  assert.equal(R.due(at('15:30'),s,'other'),undefined)
  assert.equal(R.due(at('15:30','2026-12-19'),s,'p'),undefined)
  s.sent.pm=date;assert.equal(R.due(at('17:00'),s,'p'),undefined)
})
test('组合权重仅使用同日报价，不发送成本和数量',()=>{
  const entries=[{q,qty:100,cost:50},{q:{...q,id:'sz000001',price:30},qty:100}]
  const rows=R.weights(entries)
  assert.deepEqual(rows.map(r=>r.权重百分比),[75,25])
  assert.ok(!/cost|qty|股数|成本/.test(JSON.stringify(rows)))
  entries[1].q.date=prev
  assert.deepEqual(R.weights(entries),[])
})
test('盘中不混入未收盘数据，缺失炸板池不能记为零',()=>{
  assert.deepEqual(R.closed([[prev,0,11],[date,0,20],['2026-12-14',0,10]],prev),{日期:prev,收盘:11,涨跌幅百分比:10})
  assert.equal(R.breadth({complete:true,rows:[{boards:2,sector:'A'}]},null).炸板,null)
})
test('拒绝无量、失效报价、指数、零股、超额和涨停买入',()=>{
  const a=P.account()
  for(const [quote,qty,live] of [[q,100,false],[q,99,true],[q,10000,true],[{...q,id:'sh000001'},100,true],[{...q,volume:0},100,true],[{...q,upper:10},100,true]]){
    assert.ok(P.order(a,quote,'buy',qty,'',live).error)
  }
  assert.deepEqual(a,P.account())
})
test('混合买入的可售量、成本分摊、费用、净值与清仓',()=>{
  const a=P.account()
  assert.equal(fill(a,10,'buy',200,prev).fee,500)
  assert.equal(fill(a,12,'buy',100).fee,500)
  assert.equal(P.available(a.positions[id],date),200)
  assert.ok(fill(a,11,'sell',300).error)
  const sale=fill(a,11,'sell',200)
  assert.equal(sale.fee,610);assert.equal(sale.profit,5390)
  assert.equal(P.available(a.positions[id],date),0)
  assert.equal(P.equity(a,{}),null)
  assert.equal(P.equity(a,{[id]:q}),P.initial-1610)
  fill(a,10,'sell',100,'2026-12-17')
  assert.ok(!a.positions[id]);assert.equal(P.stats(a).win,50)
  assert.equal(P.stats(a).realized,a.balance-P.initial)
})
test('策略只读取开盘前留存的收盘报告，排除补验和事后修正',()=>{
  const r={day:prev,source:'ai',mode:0,created:at('15:10',prev),picks:[{id,call:'上涨'}]}
  for(const patch of [{replay:true},{incomplete:true},{partial:true},{created:at('09:15')},{day:'2026-12-14'},{picks:[{id,call:'观望'}]}]){
    assert.deepEqual(P.picks([{...r,...patch}],'ai',prev,date),[])
  }
  assert.deepEqual(P.picks([r,r],'ai',prev,date),[id])
  assert.deepEqual(P.picks([{...r,source:'rules'}],'rules',prev,date),[id])
})
test('自动模拟独立、同日不重复、跨日止盈及暂停',()=>{
  const a=P.account(),qs={[id]:q}
  const scan=()=>P.scan(a,'ai',[id],qs,()=>true)
  assert.deepEqual(scan(),[])
  a.enabled=true;a.take=5
  assert.equal(scan().length,1);assert.equal(scan().length,0)
  qs[id]={...q,price:12};assert.equal(scan().length,0)
  qs[id].date='2026-12-17';assert.equal(scan()[0].reason,'止盈')
  assert.equal(scan().length,0)
  assert.equal(a.fills.length,2)
})
test('每日以末次有效采样计回撤，报价缺失不覆盖记录',()=>{
  const a=P.account()
  fill(a,10,'buy',100)
  for(const price of [10,12])P.mark(a,{[id]:{...q,price}},date)
  P.mark(a,{},date)
  assert.equal(a.curve.length,1)
  const tomorrow='2026-12-17'
  P.mark(a,{[id]:{...q,date:tomorrow,price:9}},tomorrow)
  assert.ok(P.stats(a).drawdown>0)
})
test('备用分时收盘只用截至指定日连续两份有 15:00 的快照',()=>{
  const days=['2026-12-14',prev,date].map((date,i)=>({date,rows:[{time:i===2?'11:30':'15:00',price:10+i}]}))
  assert.deepEqual(R.minuteClose(days,prev),{日期:prev,收盘:11,涨跌幅百分比:10})
  assert.equal(R.minuteClose(days,date),null)
  days[0].rows=[]
  assert.equal(R.minuteClose(days,prev),null)
})
test('备用日线校验开高低收、换算成交量，按日合成周月',()=>{
  const M=require('../Resources/market')
  const raw=['2026-11-27','2026-12-14','2026-12-15'].map((day,i)=>({day,open:10,close:10+i,low:9,high:11+i,volume:1000}))
  raw.push({day:date,open:10,close:15,low:9,high:12})
  const data=M.backupDaily(JSON.stringify(raw))
  assert.equal(data.day.length,3)
  for(const mode of ['week','month']){
    const rows=M.aggregate(M.candles(data.day),mode)
    assert.deepEqual(rows,[{date:prev,open:10,price:12,high:13,low:9,volume:20}])
  }
  assert.throws(()=>M.backupDaily('[]'))
})
