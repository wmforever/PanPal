'use strict'
const bookNames={manual:'手动',ai:'AI 推演',rules:'规则'}
let book='manual',fillLimit=30,signalDay='',signalsPrev='',signalRetry=0
function initPaper(){
  state.books??={}
  for(const k in bookNames)state.books[k]??=Paper.account()
}
function paperQuotes(){return Object.fromEntries(Object.entries(quotes).filter(([id])=>!failed.has(id)))}
function paperLive(q){
  const time=E.clock().time
  return state.on&&!failed.has(q?.id)&&E.live(q)&&time<'15:00'&&(time<'11:30'||time>='13:00')
}
async function paperSymbols(){
  const t=E.clock(),books=state.books,signals={manual:[],ai:[],rules:[]}
  if(state.on&&t.open&&t.time>='09:35'&&t.time<'10:00'&&(books.ai.enabled||books.rules.enabled)){
    if(signalDay!==t.date&&Date.now()>=signalRetry){
      signalRetry=Date.now()+60000
      const days=(await dailyData('sh000001')).map(r=>r[0]).filter(d=>d<t.date).sort()
      if(days.length){signalDay=t.date;signalsPrev=days.at(-1)}
    }
    if(signalDay===t.date)for(const key of ['ai','rules']){
      if(books[key].enabled)signals[key]=Paper.picks(archive.rows,key,signalsPrev,t.date)
    }
  }
  return signals
}
function paperScan(parsed,signals){
  if(!state.on)return
  const trades=[]
  for(const [key,a] of Object.entries(state.books)){
    trades.push(...Paper.scan(a,key,signals[key],parsed,paperLive))
    if(E.live(parsed.sh000001))Paper.mark(a,parsed,parsed.sh000001.date)
  }
  if(trades.length){save();toast('模拟成交 '+trades.length+' 笔 · '+trades[0].name)}
}
function bookSelector(){
  return '<div class="segment mb">'+Object.entries(bookNames).map(([k,label])=>'<button class="'+(book===k?'selected':'')+'" onclick="book=\''+k+'\';fillLimit=30;render()">'+label+'</button>').join('')+'</div>'
}
function paperGrid(list){
  return '<div class="portfolioGrid">'+list.map(([label,val,num])=>'<div><small>'+label+'</small><b class="'+tone(num)+'">'+val+'</b></div>').join('')+'</div>'
}
const yuan=n=>n==null?'—':cash(n/100)
const yieldPct=total=>total==null?null:100*(total/Paper.initial-1)
function paperPage(){
  const a=state.books[book],qs=paperQuotes(),total=Paper.equity(a,qs),rate=yieldPct(total)
  const positions=Object.entries(a.positions)
  const trading=book==='manual'
  const hint=trading?'从自选或已有持仓中选股，按最新有效报价模拟成交。':'使用前一交易日收盘后、今日 09:15 前留存的'+(book==='ai'?'看涨推演':'规则候选')+'，09:35–10:00 尝试开仓，次日起 14:50 后尝试退出。'
  return bookSelector()+`<div class="portfolioSummary mb"><div class="spread"><span>模拟总资产（元）</span><small>独立账户 · 初始 10 万</small></div><h2>${yuan(total)}</h2>
  ${paperGrid([['可用资金',yuan(a.balance)],['持仓市值',total==null?'—':yuan(total-a.balance)],['总收益率',pct(rate),rate]])}
  ${total==null?'<p>持仓缺少同日报价，暂不合计。</p>':''}</div>
  <div class="spread"><h3>模拟持仓<span class="num">${positions.length} 只</span></h3><button class="link" onclick="paperSettings()">${a.enabled?(state.on?'自动运行中':'监控暂停'):'自动关闭'} · 设置</button></div>
  ${trading?'<button class="wide big primary mt" onclick="orderForm()">＋ 模拟买入</button>':''}
  <p class="hint">${hint} 全程使用虚拟资金，不连接券商。</p>`+
    positions.map(([id,p])=>{
      const q=qs[id],gain=q?Math.round(q.price*p.qty*100)-p.cost:null
      return `<div class="card pad mt"><div class="spread"><h4>${esc(p.name)}</h4><small>${idText(id)}</small><i></i>
        ${trading?'<button class="link" onclick="orderForm(\''+id+'\')">模拟卖出</button>':''}</div>
        ${paperGrid([['持有 / 可卖',p.qty+' / '+Paper.available(p,E.clock().date)],['成本 / 最新',fmt(p.cost/100/p.qty)+' / '+fmt(q?.price)],['浮动盈亏',yuan(gain),gain]])}
        <p class="hint">${q?q.date+' '+q.time:'等待有效报价'}</p></div>`
    }).join('')+(!positions.length?'<div class="card pad mt"><small>暂无模拟持仓。成交后可在这里查看可卖数量和浮动盈亏。</small></div>':'')
}
function orderForm(sellId){
  const a=state.books.manual,side=sellId?'sell':'buy',label=sellId?'模拟卖出':'模拟买入'
  const ids=sellId?[sellId]:[...new Set([...tracked(),...Object.keys(a.positions)])].filter(Paper.isStock)
  if(!ids.length)return modal(label,'<p>请先在行情页添加 A 股。</p><button class="primary wide big" onclick="dismiss();go(0);addStock()">添加自选</button>')
  modal(label,`<form id="paperForm"><select id="paperID" class="wide" ${sellId?'disabled':''}>${ids.map(id=>'<option value="'+id+'">'+esc(quotes[id]?.name||a.positions[id]?.name||state.names[id]||id)+' · '+idText(id)+'</option>').join('')}</select>
    <p id="tradePrice"></p><label>股数<input type="number" id="paperQty" min="100" max="100000000" step="100" required value="100"></label>
    <p class="hint">仅在监控开启且交易时段报价有效时成交。简化为 100 股整手、T+1，双向佣金万 2.5，最低 5 元，卖出另计 0.05%。</p>
    <p class="gold" id="estimate"></p><button class="wide big primary" id="placePaper">确认${label}</button></form>`)
  let displayed
  function estimate(){
    const id=$('#paperID').value,q=quotes[id],qty=+$('#paperQty').value
    displayed=q?.price
    const order=Paper.order(a,q,side,qty,'手动',paperLive(q),false)
    $('#tradePrice').textContent=(q?fmt(q.price)+' 元 · '+q.date+' '+q.time:'暂无报价')+'　'+(sellId?'可卖 '+Paper.available(a.positions[id],E.clock().date)+' 股':'可用 '+yuan(a.balance)+' 元')
    $('#estimate').textContent=order.error||'含费'+(sellId?'到账 ':'支出 ')+yuan(Math.abs(order.delta))+' 元 · 费用 '+yuan(order.fee)+' 元'
    $('#placePaper').disabled=!!order.error
  }
  $('#paperID').onchange=estimate;$('#paperQty').oninput=estimate;estimate()
  $('#paperForm').onsubmit=e=>{
    e.preventDefault()
    const q=quotes[$('#paperID').value]
    if(!q||q.price!==displayed){estimate();return toast('价格已变动，请重新确认')}
    const result=Paper.order(a,q,side,+$('#paperQty').value,'手动',paperLive(q))
    if(result.error)return estimate()
    Paper.mark(a,paperQuotes(),q.date);save();dismiss();toast(label+'已成交')
  }
}
function paperSettings(){
  const a=state.books[book],manual=book==='manual'
  modal(bookNames[book]+'模拟设置',`<form id="riskForm">
    <label><input type="checkbox" id="paperOn" ${a.enabled?'checked':''}>开启自动${manual?'止盈止损':'模拟交易'}</label>
    <div class="portfolioForm"><label>止盈涨幅（%）<input id="paperTake" type="number" min="0" max="1000" step="0.1" required value="${a.take}"></label>
    <label>止损跌幅（%）<input id="paperStop" type="number" min="0" max="100" step="0.1" required value="${a.stop}"></label></div>
    <p>填 0 关闭对应条件。按含买入费的均价计算，达到阈值时卖出可卖部分。暂停监控或关闭自动功能后不再自动成交。</p>
    ${manual?'':'<p>只用已存档的连板和首板收盘结果，每组取最早一份，最多 5 只，每只预算约 2 万。不会额外调用 AI。次日起 14:50 后尝试平仓。</p>'}
    <p class="hint">以最新价模拟，涨停不买，跌停不卖。统一整手 100 股、T+1。佣金万 2.5，最低 5 元，卖出另计 0.05%。未计滑点、分红送转和实际排队。</p>
    <button class="primary wide big mt">保存设置</button></form>`)
  $('#riskForm').onsubmit=e=>{
    e.preventDefault()
    a.enabled=$('#paperOn').checked;a.stop=+$('#paperStop').value;a.take=+$('#paperTake').value
    save();dismiss();toast('模拟设置已保存')
  }
}
function fillsPage(){
  const a=state.books[book]
  return bookSelector()+`<div class="spread mb"><h3>模拟成交</h3><small>${a.fills.length} 笔</small></div>`+
    (a.fills.slice(0,fillLimit).map(f=>`<div class="card pad mb"><div class="spread"><h4>${esc(f.name)} · ${f.side==='buy'?'买入':'卖出'}</h4><small>${f.date} ${f.time}</small></div>
    ${paperGrid([['成交价 × 股数',fmt(f.price)+' × '+f.qty],['费用',yuan(f.fee)],['资金变动',yuan(f.delta)]])}
    <p class="hint">${esc(f.reason)} · ${idText(f.id)}${f.profit==null?'':' · 已实现 '+yuan(f.profit)+' 元'}</p></div>`).join('')||empty('此账户还没有模拟成交','查看账户','go(14)'))+
    (a.fills.length>fillLimit?'<button class="alt wide" onclick="fillLimit+=30;render()">更多成交</button>':'')
}
function performancePage(){
  const qs=paperQuotes()
  return '<div class="spread mb"><h3>独立账户表现</h3><small>起始各 100,000 元</small></div>'+Object.entries(bookNames).map(([k,label])=>{
    const a=state.books[k],s=Paper.stats(a),rate=yieldPct(Paper.equity(a,qs))
    const values=[Paper.initial,...a.curve.map(p=>p.total)],min=Math.min(...values),span=Math.max(...values)-min
    const path=values.map((v,i)=>(i*320/(values.length-1||1))+','+(span?56-52*(v-min)/span:30)).join(' ')
    return `<div class="card pad mb"><div class="spread"><h3>${label}</h3><b class="${tone(rate)}">${pct(rate)}</b><i></i><button class="link" onclick="book='${k}';go(14)">账户 ›</button></div>
    ${a.curve.length?`<svg class="chart" viewBox="-2 0 324 60"><path d="M0 30H320" stroke="#ffffff14"/><polyline points="${path}" fill="none" stroke="#b4f6cb" stroke-width="2"/></svg><small>${a.curve[0].date} 至 ${a.curve.at(-1).date} · ${a.curve.length} 日</small>`:'<small>首次成交后开始记录净值</small>'}
    ${paperGrid([['卖出胜率',pct(s.win)],['最大回撤',pct(s.drawdown)],['已实现盈亏',yuan(s.realized),s.realized],['成交笔数',a.fills.length],['累计费用',yuan(s.fees)],['总资产',yuan(Paper.equity(a,qs))]])}</div>`
  }).join('')+'<p class="hint">曲线按各账户每日最后一次有效采样独立缩放。胜率按盈利卖出笔数计算。休眠和缺报价会漏采，模拟结果不代表实际收益。</p>'
}
