const {test}=require('node:test')
const assert=require('node:assert/strict')
const L=require('../Resources/ledger')
const id='sz000001',day='2025-05-08',next='2025-05-09'
const p={qty:700,cost:7.125,added:0,entry:0,day,name:'示例'}
const book=()=>({holdings:{[id]:{...p}},trades:[],books:{untouched:true}})
const sampleBook=()=>{
  const s=book()
  s.holdings[id]={...p,qty:1000,cost:10.125}
  return s
}
const trade=(side,fields={})=>({side,id,day,qty:300,price:7.3,prev:7,name:p.name,...fields})
const summary=(s,price=7.2,date=day)=>L.summary(s.holdings,s.trades,{[id]:{date,price,prev:7}})
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
test('旧持仓部分卖出，成交预览无副作用，费用按笔到分，移动平均成本不变',()=>{
  const s=book(),r=L.preview(s,trade('sell'),day)
  assert.deepEqual(s,book())
  assert.equal(r.gross,219000);assert.equal(r.fee,612)
  assert.equal(r.realized,4638);assert.equal(r.cash,218388)
  assert.equal(r.after.qty,400);assert.equal(r.after.cost,7.125)
  assert.equal(L.record(s,trade('sell'),day).realized,4638)
  const a=summary(s)
  near(a.realized,46.38);near(a.profit,30);near(a.daily,163.88);near(a.cumulative,76.38)
  assert.deepEqual(s.books,{untouched:true})
})
test('清仓后保留已实现盈亏和当日卖出贡献，跨日归零，重启可撤销',()=>{
  const s=book()
  L.record(s,trade('sell',{qty:700,manualFee:6}),day)
  assert.ok(!s.holdings[id]);assert.equal(s.trades.length,1)
  const a=L.summary(s.holdings,s.trades,{})
  near(a.cumulative,116.5);near(a.daily,204);assert.equal(a.profit,0)
  assert.equal(L.summary({},s.trades,{},new Set(),next).daily,0)
  const copy=JSON.parse(JSON.stringify(s))
  assert.ok(L.undo(copy,copy.trades[0]));assert.deepEqual(copy,book())
})
test('先卖后买、先买后卖对应同一做 T 净差额，含费后不重复计入',()=>{
  for(const sequence of [['sell','buy'],['buy','sell']]){
    const s=book()
    for(const side of sequence)L.record(s,trade(side,{manualFee:5,price:side==='buy'?7.1:7.3}),day)
    const a=summary(s),pos=s.holdings[id]
    assert.equal(pos.qty,700);assert.equal(pos.added,300);near(pos.entry,2135/300)
    assert.equal(L.available(pos,day),400);assert.equal(L.available(pos,next),700)
    near(a.daily,190);near(a.paired,50);near(a.cumulative,102.5)
    assert.ok(L.record(s,trade('sell',{qty:401}),day).error)
    assert.equal(s.trades.length,2)
  }
})
test('新仓按成交金额加买入费计成本，当天不能再次卖出，下一日可卖',()=>{
  const s={holdings:{},trades:[]}
  L.record(s,trade('buy',{price:7,manualFee:5}),day)
  near(s.holdings[id].cost,2105/300)
  assert.equal(L.available(s.holdings[id],day),0)
  near(summary(s).daily,55)
  assert.ok(L.record(s,trade('sell'),day).error)
  assert.equal(L.record(s,trade('sell',{day:next,manualFee:0}),next).realized,8500)
  assert.equal(summary(s).paired,0)
})
test('做 T 按同股同日先后顺序配对，分摊未全配对的交易费',()=>{
  const s=book()
  L.record(s,trade('buy',{qty:200,price:7,manualFee:4}),day)
  L.record(s,trade('buy',{qty:200,price:7.1,manualFee:4}),day)
  L.record(s,trade('sell',{manualFee:6}),day)
  const pairs=L.paired([...s.trades,{...s.trades[0],id:'sh600900'}])
  assert.equal(pairs.length,1);assert.equal(pairs[0].qty,300)
  assert.equal(pairs[0].fee,1200);assert.equal(pairs[0].net,6800)
})
test('拒绝无效费用、成交日期、过量卖出及错误价格',()=>{
  const s=book()
  for(const f of [{qty:0},{qty:1.5},{qty:701},{price:0},{price:NaN},{price:Infinity},
    {day:'2026-02-30'},{day:next},{day:'2026-12-15'},{manualFee:-1},{manualFee:0.001},{manualFee:NaN}]){
    assert.ok(L.record(s,trade('sell',f),day).error)
  }
  assert.deepEqual(s,book())
})
test('只允许撤销同股最新成交，手工校正会保护持仓',()=>{
  const s=book()
  const first=L.record(s,trade('sell'),day),second=L.record(s,trade('buy'),day)
  assert.ok(!L.undo(s,first));assert.ok(L.undo(s,second))
  assert.ok(L.canUndo(s,first));L.lockOnCorrection(s,id)
  assert.ok(!L.undo(s,first))
})
test('缺少行情不伪造浮盈和当日盈亏，缺昨收不影响卖出已实现收益',()=>{
  const s=book()
  L.record(s,trade('sell',{qty:700,prev:null}),day)
  assert.equal(L.summary({},s.trades,{}).daily,null)
  assert.ok(L.summary({},s.trades,{}).realized>0)
  const dropped=L.summary(book().holdings,[],{})
  assert.equal(dropped.cumulative,null);assert.equal(dropped.profit,null)
})
test('先卖出再等量买回，净投入和持仓盈亏含费且只计一次',()=>{
  const s=sampleBook()
  L.record(s,trade('sell',{qty:300,price:10.4,prev:10}),day)
  const buy=trade('buy',{qty:300,price:10.2})
  const preview=L.previewBasis(s,L.preview(s,buy,day))
  near(preview.unit,10076.62/1000)
  L.record(s,buy,day)
  const frozen=JSON.stringify(s)
  const a=summary(s,10.125),item=a.entries.get(id)
  assert.equal(item.basis.unit.toFixed(4),'10.0766')
  near(item.basis.net,10076.62);near(item.basis.profit,48.38)
  near(item.reduction,48.38/1000);near(item.basis.realized,75.91)
  near(a.openProfit,48.38);near(a.cumulative,48.38);near(a.invested,10076.62)
  near(item.basis.rate,48.38/10076.62*100)
  near(L.currentBasis(JSON.parse(frozen),id).unit,preview.unit)
  assert.equal(frozen,JSON.stringify(s))
  assert.ok(L.undo(s,s.trades[0]));near(L.currentBasis(s,id).net,10125-3113.41)
  assert.ok(L.undo(s,s.trades[0]));near(L.currentBasis(s,id).unit,10.125)
})
test('清仓后当日买回延续原周期，跨日重开独立计成本',()=>{
  for(const d of [day,next]){
    const s=book()
    L.record(s,trade('sell',{qty:700,price:7.5,manualFee:5}),day)
    assert.equal(L.currentBasis(s,id),null)
    L.record(s,trade('buy',{qty:700,day:d,price:7.2,manualFee:5}),d)
    const b=L.currentBasis(s,id)
    near(b.net,d===day?4987.5-200:5045)
    near(summary(s,7.2,d).cumulative,7.2*700-4987.5+200)
    near(summary(s,7.2,d).openProfit,d===day?7.2*700-4987.5+200:-5)
  }
})
test('净投入为负时保留负成本，收益率不按负分母展示，校正与新仓分开',()=>{
  const s=book()
  L.record(s,trade('sell',{qty:600,price:9,manualFee:0}),day)
  assert.ok(L.currentBasis(s,id).unit<0)
  assert.equal(summary(s).entries.get(id).basis.rate,null)
  L.lockOnCorrection(s,id)
  s.holdings[id]={...p,qty:500,cost:6}
  near(L.currentBasis(s,id).unit,6)
  L.record(s,trade('buy',{qty:100,price:6.5,manualFee:0}),day)
  near(L.currentBasis(s,id).net,3650)
})
test('反复加减仓和部分卖出按资金净流量对账，旧成交后的摊薄价保持稳定',()=>{
  const s=book()
  let net=498750
  for(const [side,qty,price] of [['buy',350,7.10],['sell',350,7.15],['sell',150,6.89],['buy',200,6.74]]){
    const r=L.record(s,trade(side,{qty,price}),day)
    net-=r.cash
    near(L.currentBasis(s,id).net,net/100)
    const history=L.costHistory(s.trades).byTrade
    for(const t of s.trades){
      const remaining=498750-s.trades.filter(r=>r.key<=t.key).reduce((n,r)=>n+r.cash,0)
      near(L.basis(t.after,history.get(t).carry).net,remaining/100)
    }
  }
  assert.equal(summary(s).entries.get(id).reduction,undefined)
})
test('同一报价下按市值及浮动盈亏校准两只持仓，参考、费用和扣费后精确到分',()=>{
  const s=sampleBook(),other='sh600000'
  s.holdings[other]={...p,qty:200,cost:12.345}
  L.record(s,trade('sell',{qty:300,price:10.4,prev:10}),day)
  L.record(s,trade('buy',{qty:300,price:10.2}),day)
  const initial=JSON.stringify(s),ledger=JSON.stringify(s.trades)
  const qs={[id]:{date:day,price:10.05,prev:10},[other]:{date:day,price:12.45,prev:12.5}}
  const totals=()=>L.summary(s.holdings,s.trades,qs)
  assert.equal(totals().openProfit,-5.62)
  for(const [k,mv,pl,delta] of [[id,10050,-26.80,0.18],[other,2490,21.12,-0.12]]){
    const r=L.reconcile(s,k,mv,pl)
    assert.equal(r.delta,delta)
    s.holdings[k]=r.position
    assert.equal(L.reconcile(s,k,mv,pl).delta,0)
  }
  const a=totals(),t=a.entries.get(id),u=a.entries.get(other)
  assert.equal(t.basis.net,10076.8);assert.equal(u.basis.net,2468.88)
  assert.equal(t.basis.profit,-26.8);assert.equal(u.basis.profit,21.12)
  assert.equal(t.basis.rate.toFixed(3),'-0.266');assert.equal(u.basis.rate.toFixed(3),'0.855')
  assert.equal(a.value,12540);assert.equal(a.openProfit,-5.68);assert.equal(a.cumulative,-5.68)
  assert.equal(t.referenceDaily,110);assert.equal(u.referenceDaily,-10)
  assert.equal(a.referenceDaily,100);assert.equal(a.dayFees,11.62);assert.equal(a.daily,88.38)
  assert.equal(a.estimatedFees,true);assert.equal(JSON.stringify(s.trades),ledger)
  qs[id].price=10.10
  assert.equal(totals().openProfit,44.32);assert.equal(totals().referenceDaily,150)
  assert.ok(!L.canUndo(s,s.trades[0]))
  L.record(s,trade('sell',{qty:100,price:10,manualFee:5,day:next}),next)
  assert.equal(L.currentBasis(s,id).net,9081.8)
  assert.equal(L.undoReconciliation(s,id),false)
  assert.ok(L.undo(s,s.trades[0]))
  for(const k of [id,other])assert.ok(L.undoReconciliation(s,k))
  assert.equal(JSON.stringify(s),initial)
  assert.ok(L.canUndo(s,s.trades[0]))
})
test('参考盈亏覆盖纯买入、清仓、缺行情、跨日和手填费用',()=>{
  const s={holdings:{},trades:[]}
  L.record(s,trade('buy',{price:7,manualFee:5}),day)
  assert.equal(summary(s).referenceDaily,60)
  assert.equal(summary(s).estimatedFees,false)
  assert.equal(L.summary(s.holdings,s.trades,{}).referenceDaily,null)
  assert.equal(summary(s,7.2,next).referenceDaily,60)
  assert.equal(summary(s,7.2,next).dayFees,0)
  L.record(s,trade('sell',{day:next,manualFee:6}),next)
  const closed=L.summary(s.holdings,s.trades,{})
  assert.equal(closed.daily,84);assert.equal(closed.referenceDaily,90)
  assert.equal(closed.dayFees,6)
})
test('券商校准校验金额和精度，预览不改账本',()=>{
  const s=book()
  for(const [value,pl] of [[0,1],[5000,NaN],[NaN,0],[5000,5001],[5000,1.234],[1.001,0]]){
    assert.ok(L.reconcile(s,id,value,pl).error)
  }
  assert.ok(L.reconcile(s,'sh600000',5000,1).error)
  assert.equal(L.reconcile(s,id,5000,0).net,5000)
  assert.deepEqual(s,book())
})
