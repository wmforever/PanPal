const {test}=require('node:test')
const assert=require('node:assert/strict')
const D=require('../Resources/intraday')
const M=require('../Resources/market')
const q={id:'sz000001',date:'2026-12-16',time:'11:40:00',price:6.85,open:6.8,high:7.05,low:6.74,prev:6.81}
function candle(time,price,volume=100,date=q.date){
  return {date:date+' '+time,open:price-.01,price,low:price-.02,high:price+.02,volume}
}
test('午休以 11:30 收口。使用累计成交额，不把快照补点的零成交量当真实分时',()=>{
  const raw=JSON.stringify({data:{[q.id]:{data:[{date:'20261216',data:['1100 6.80 100 68000','1115 6.85 200 136500','1120 6.89 240 164000','1125 6.88 260 177750','1130 6.85 300 205200','1301 6.80 310 212000']}]}}})
  const d=D.observe(q,M.minutes(raw,q),[],[])
  assert.equal(d.VWAP,6.84)
  assert.equal(d.分时截至,'11:30')
  assert.equal(d.高低差元,0.31)
  assert.equal(d.近5分钟.成交量手,40)
  assert.equal(d.近5分钟.对前等长时段量倍数,2)
  assert.equal(d.近15分钟.对前等长时段量倍数,1)
  assert.equal(d.近15分钟.涨跌百分比,0)
  assert.equal(d.五分钟,null)
})
test('盘中只计算已结束 K 线，使用同周期历史预热且不污染缓存',()=>{
  const rows=Array.from({length:30},(_,i)=>candle('14:45',6+i/100,100,'2026-11-'+String(i+1).padStart(2,'0')))
  const t={...q,time:'10:12:10'}
  const five=rows.concat(candle('10:05',6.65),candle('10:10',6.7,200),candle('10:15',9))
  const fifteen=rows.concat(candle('10:00',6.5),candle('10:15',8))
  const d=D.observe(t,[],five,fifteen)
  assert.equal(d.五分钟.收盘,6.7)
  assert.equal(d.五分钟.较前一根量倍数,2)
  assert.equal(d.十五分钟.收盘,6.5)
  assert.equal(d.十五分钟.截至,'10:00')
  assert.equal(d.五分钟.RSI6,100)
  assert.ok(d.十五分钟.MACD柱>0)
  assert.equal(five.at(-2).rsi,undefined)
  assert.equal(D.interval({...q,time:'10:20:00'},five,5),null)
})
test('迟到分时、缺额、午休及跨日样本不生成虚假量倍数或均价',()=>{
  const rows=[{time:'11:30',total:120,price:6.7,avg:6.65}]
  const t={...q,time:'13:05:00'}
  assert.equal(D.observe(t,rows,[],[]).VWAP,null)
  rows.push({time:'13:05',total:200,price:6.8,avg:null})
  const d=D.observe(t,rows,[candle('11:30',6.7),candle('13:05',6.8)],[])
  assert.equal(d.五分钟.较前一根量倍数,null)
  assert.equal(d.近5分钟.成交量手,null)
  assert.equal(d.VWAP,null)
  assert.equal(d.十五分钟,null)
  assert.equal(D.interval(q,[candle('11:30',7,20,'2026-12-15')],5),null)
})
test('参考位仅使用两侧有相邻 K 线确认的报价日拐点',()=>{
  const rows=['10:00','10:05','10:10','10:15','10:20'].map((t,i)=>candle(t,[6.84,6.8,6.9,6.82,6.84][i]))
  const a=D.pivots(q,rows)
  assert.equal(a.支撑参考.时间,'10:15')
  assert.equal(a.压力参考.时间,'10:10')
  assert.equal(D.pivots({...q,time:'10:18:00'},rows).支撑参考.时间,'10:05')
  assert.deepEqual(D.pivots(q,[rows[0],rows[2],rows[4]]),{支撑参考:null,压力参考:null})
})
const x={...D.defaults,price:6.85}
test('费用逐项按分取整，佣金保底、双向过户费、单边税及负差额',()=>{
  const a=D.estimate(x)
  assert.equal(a.buyFee,5);assert.equal(a.sellFee,5)
  assert.equal(a.tax,3.45);assert.equal(a.transfer,0.14)
  assert.equal(a.total,13.59);assert.equal(a.net,36.41)
  assert.equal(a.threshold,0.02)
  const b=D.estimate({...x,first:'sell'})
  assert.equal(b.buy,6.8);assert.equal(b.tax,3.43)
  assert.ok(D.estimate({...x,gap:-0.05}).net<0)
  assert.equal(D.estimate({...x,qty:10000}).buyFee,17.13)
})
test('先买和先卖的最小保本价差都精确到分，费率可调',()=>{
  for(const first of ['buy','sell'])for(const qty of [100,1000,25000]){
    const v={...x,first,qty},r=D.estimate(v)
    assert.ok(D.estimate({...v,gap:r.threshold}).net>=0)
    assert.ok(D.estimate({...v,gap:r.threshold-0.01}).net<0)
  }
  assert.equal(D.estimate({...x,minimum:0,commission:0,stamp:0,transfer:0}).threshold,0)
  assert.equal(D.estimate({...x,price:0.02,first:'sell',qty:1,gap:0}).threshold,null)
})
test('不向模型传股数、总额和私人配置，拒绝非法输入',()=>{
  for(const invalid of [{qty:0},{qty:1.1},{price:-1},{stamp:-1},{minimum:NaN},{gap:0.001},{gap:-7},{commission:Infinity}]){
    assert.equal(D.scenario({...x,...invalid}),null)
  }
  const v=D.scenario({...x,private:'secret',holding:800})
  assert.equal(v.保本最小价差元,0.02)
  assert.ok(!/qty|1000|secret|holding|commission|股数/.test(JSON.stringify(v)))
})
test('成交量字段缺失不能当成零量，模型抽样不得包含未来时点',()=>{
  const raw=JSON.stringify({data:{[q.id]:{data:[{date:'20261216',data:['1115 6.8 100 68000','1120 6.82','1125 6.85 300 204000','1130 6.85 500 341000','1300 7 9999']}]}}})
  const rows=M.minutes(raw,q)
  const a=D.observe(q,rows,[],[])
  assert.equal(a.近5分钟.对前等长时段量倍数,null)
  assert.deepEqual(a.分时抽样.map(p=>p[0]),['11:15','11:30'])
})
