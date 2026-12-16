const {test}=require('node:test')
const assert=require('node:assert/strict')
const E=require('../Resources/core')
const base=Date.parse('2026-12-16T10:00:00+08:00')
const quote=(price,ms=base)=>({price,pct:price-10,ms,...E.clock(ms)})
const cond=(key,op,value)=>({key,op,value})
const rule=(...parts)=>({on:true,parts})
test('沪深京代码及指数前缀',()=>{
  assert.deepEqual(['600900','000001','SH000001','920001','830799','300001','1','foo'].map(E.code),['sh600900','sz000001','sh000001','bj920001','bj830799','sz300001',null,null])
})
test('行情字段与时间，拒绝断网或残缺响应',()=>{
  const a=Array(35).fill('')
  Object.assign(a,{1:'长江电力',2:'600900',3:'30.70',4:'30.62',30:'20261216100000',32:'0.26'})
  const q=E.parse('v_sh600900="'+a.join('~')+'";').sh600900
  assert.equal(q.ms,base);assert.equal(q.pct,0.26);assert.equal(q.name,'长江电力')
  for(const s of ['', 'null', 'v_pv_none_match="1";','v_sh600900="1~0~";'])assert.deepEqual(E.parse(s),{})
})
test('上海交易时段和周末',()=>{
  for(const h of ['09:29','11:31','12:30','15:01'])assert.ok(!E.clock(Date.parse('2026-12-16T'+h+':00+08:00')).open)
  for(const h of ['09:30','11:30','13:00','15:00'])assert.ok(E.clock(Date.parse('2026-12-16T'+h+':00+08:00')).open)
  assert.ok(!E.clock(base+3*86400000).open)
})
test('日线去除重复当日，验证 MA 与 RSI 边界',()=>{
  const rows=Array.from({length:12},(_,i)=>['2026-12-'+String(i+5).padStart(2,'0'),10,10+i,22,9])
  const a=E.series(rows,quote(24))
  assert.equal(a.length,12);assert.equal(a.at(-1).price,24);assert.equal(a[4].ma5,12)
  assert.equal(a[4].rsi,undefined);assert.equal(a[6].rsi,100);assert.equal(a.at(-1).ma60,undefined)
  assert.equal(E.series(rows.map((r,i)=>[r[0],10,30-i,31,10])).at(-1).rsi,0)
})
test('上穿下穿，组合条件，缺数据时不误报',()=>{
  const a=[{price:9,ma5:10},{price:10,ma5:10},{price:11,ma5:10}]
  const r=rule(cond('ma5','up'),cond('price','ge',12))
  assert.equal(E.test(r,a),false);r.any=true;assert.equal(E.test(r,a),true)
  assert.equal(E.test(r,a,1),false);assert.equal(E.test(r,a,0),null)
  assert.equal(E.test(rule(cond('price','down',10)),a.reverse()),true)
  assert.equal(E.test(rule(cond('rsi','le',30)),a),null)
})
test('持续命中不重复，解除后冷却五分钟，次日重置',()=>{
  const r=rule(cond('price','ge',10))
  const check=(p,t)=>E.check(r,[quote(p,base+t)],base+t)
  assert.ok(check(11,0));assert.ok(!check(12,1000));assert.ok(!check(8,2000));assert.ok(!check(11,3000))
  assert.ok(!check(8,299999));assert.ok(check(11,300000));assert.ok(!check(12,700000));assert.ok(check(12,86400000))
})
test('关闭规则、过期、盘外与未来时间均不触发',()=>{
  const r=rule(cond('price','le',10))
  r.on=false;assert.ok(!E.check(r,[quote(9)],base));r.on=true
  for(const t of [base-120001,base+30000,base-86400000])assert.ok(!E.check(r,[quote(9,t)],base))
  assert.ok(!E.check(r,[quote(9,base+7200000)],base+7200000))
  assert.equal(r.last,undefined)
})
