const {test}=require('node:test')
const assert=require('node:assert/strict')
const R=require('../Resources/stockReports')
const time='2026-12-16 11:30:00',id='sh600900',profile='["openai","test",""]'
const base={id,name:'测试',time,price:10,model:'模型',profile,question:'和之前相比？',text:'答案',created:Date.parse('2026-12-16T11:40:00+08:00')}
test('报告按固定顺序展示，只采纳明确的方向，非结构化文本完整保留',()=>{
  const obj={风险提示:'量能不足',核心结论:'震荡',判断依据:'均线交错',次日方向:'上涨',走弱条件:null}
  const p=R.parse('```json\n'+JSON.stringify(obj)+'\n```')
  assert.deepEqual(p.items.map(x=>x[0]),['核心结论','判断依据','风险提示'])
  assert.equal(p.direction,'上涨')
  for(const raw of ['普通文字 <b>文本</b>','{}','{"次日方向":"下跌"}','{不完整']){
    assert.deepEqual(R.parse(raw),{items:[['AI 解读',raw]],direction:null})
  }
})
test('只带入当前分支、股票、模型和接口一致的最近三轮',()=>{
  const rows=Array.from({length:5},(_,i)=>({...base,created:i+1,parent:i,question:String(i)}))
  assert.deepEqual(R.chain(rows,rows[4],id,profile).map(x=>x.问题),['2','3','4'])
  assert.deepEqual(R.chain(rows,rows[4],id,'other'),[])
  assert.deepEqual(R.chain(rows,rows[4],'sz000001',profile),[])
  rows[3].id='sh600000'
  assert.equal(R.chain(rows,rows[4],id,profile).length,1)
  rows[4].parent=1
  assert.deepEqual(R.chain(rows,rows[4],id,profile).map(x=>x.问题),['0','4'])
  assert.ok(!JSON.stringify(R.chain(rows,rows[4],id,profile)).includes(profile))
})
test('请求按 UTF-8 控制大小，不修改已存上下文',()=>{
  const past=[{回答:'中'.repeat(950)},{回答:'最新'}]
  const input=R.input({问题:'a'.repeat(22000)},past)
  assert.deepEqual(input.历史问答,[past[1]]);assert.equal(past.length,2)
  assert.equal(R.input({问题:'中'.repeat(8000)},past),null)
})
test('跨日及 1% 阈值，过滤旧时点和异股报价',()=>{
  const q={id,date:'2026-12-16',time:'11:31:00',price:10.1}
  assert.ok(R.comparison(base,q).changed)
  assert.ok(R.comparison(base,{...q,price:9.9}).changed)
  assert.ok(!R.comparison(base,{...q,price:10.09}).changed)
  assert.ok(R.comparison(base,{...q,date:'2026-12-17',price:10}).changed)
  assert.equal(R.comparison(base,{...q,time:'10:10:00'}),null)
  assert.equal(R.comparison(base,{...q,id:'sh600001'}),null)
})
test('历史重启后排序恢复，损坏、重复和非法标识拒绝写回',()=>{
  const newer={...base,created:base.created+1}
  assert.deepEqual(R.read(JSON.stringify([base,newer])),[newer,base])
  for(const v of ['{','{}',JSON.stringify([base,base]),JSON.stringify([{...base,id:'<script>'}])])assert.throws(()=>R.read(v))
})
test('仅核对下一交易日收盘价，缺失不顺延，过滤事后提问',()=>{
  const r={...base,text:JSON.stringify({核心结论:'示例',次日方向:'下跌'})}
  const dates=[['2026-12-16'],['2026-12-17'],['2026-12-18']]
  const prices=[['2026-12-17',9,9],['2026-12-18',11,11]]
  const now={date:'2026-12-17',time:'15:12:00'}
  assert.match(R.verify(r,dates,prices,now),/符合判断/)
  assert.match(R.verify(r,dates,prices.slice(1),now),/缺少/)
  assert.match(R.verify(r,dates,prices,{...now,time:'14:00'}),/等待/)
  assert.match(R.verify({...r,created:Date.parse('2026-12-17T10:00:00+08:00')},dates,prices,now),/事后/)
})
