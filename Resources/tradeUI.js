'use strict'
const historyFilter={id:'',day:'',limit:30}
const toYuan=n=>Number.isFinite(n)?cash(n/100):'—'
const tradeGrid=items=>'<div class="portfolioGrid">'+items.map(([k,v,n])=>'<div><small>'+k+'</small><b class="'+tone(n)+'">'+v+'</b></div>').join('')+'</div>'
const unitCost=n=>Number.isFinite(n)?n.toFixed(4).replace(/0$/,''):'—'
function ledgerSummary(){
  const ref=failed.has('sh000001')?'':quotes.sh000001?.date||''
  return Ledger.summary(state.holdings,state.trades,quotes,failed,ref)
}
function tradeForm(side,id){
  const sell=side==='sell',label=sell?'卖出':'买入',today=E.clock().date
  const candidates=[...new Set([id,...tracked()])].filter(k=>k&&!indices.includes(k)&&quotes[k]?.kind!=='ZS'&&(!sell||state.holdings[k]))
  if(!candidates.length){
    if(sell)return toast('暂无持仓')
    return addStock('buy')
  }
  id=candidates[0]
  const p=state.holdings[id],q=failed.has(id)?null:quotes[id]
  const current=Ledger.currentBasis(state,id)
  const title=q?.name||p?.name||state.names[id]||id
  const minDay=[p?.day,state.trades.find(t=>t.id===id)?.day].filter(Boolean).sort().at(-1)||'2000-01-01'
  const rates={...DayStudy.defaults,...state.feeRates}
  const auto=Paper.isStock(id)
  modal('记录'+label,`<form id="tradeForm" novalidate>
    <div class="spread mb"><span class="tag">本机记账 · 不会下单</span>
      ${sell?'<small>按实际成交填写</small>':'<button type="button" class="link" onclick="addStock(\'buy\')">搜索其他股票 ›</button>'}</div>
    <select id="tradeID" class="wide" aria-label="成交股票">${candidates.map(k=>'<option value="'+k+'">'+esc(quotes[k]?.name||state.holdings[k]?.name||state.names[k]||k)+' · '+idText(k)+'</option>').join('')}</select>
    <div class="tradeMeta spread"><span>持有 ${p?.qty||0} 股</span><span>摊薄 ${unitCost(current?.unit)}</span><span id="sellable"></span></div>
    <div class="portfolioForm tradeFields">
    <label>成交日期<input type="date" id="tradeDate" min="${minDay}" max="${today}" value="${today}"></label>
    <label>${label}数量（股）<input type="number" id="tradeQty" min="1" step="1" placeholder="填写股数"></label>
    <label>${label}均价（元）<input type="number" id="tradePrice" min="0" step="any" placeholder="填写成交价"></label>
    <label>交易费用合计（元）<input type="number" id="tradeFee" min="0" step="0.01" placeholder="${auto?'留空自动估算':'填写实际费用'}"></label></div>
    <div class="row tradeConvenience">
      ${q?'<button type="button" class="link" id="fillQuote">填入报价 '+readable(q.price)+'</button>':''}<i></i>
      ${sell?'<button type="button" class="alt" id="sellAll">全部卖出</button>':''}
    </div>
    <div id="tradePreview" aria-live="polite"></div>
    <details class="notices" ${!auto?'open':''}><summary>费用与当日盈亏口径</summary>
      <p>${auto?'空白按做 T 测算费率估算。全佣万分之 '+rates.commission+'，单笔最低 '+rates.minimum+' 元，双向过户费万分之 '+rates.transfer+'，卖出印花税万分之 '+rates.stamp+'。':'请手填实际费用，免收时填 0。'}手填金额覆盖估算，请以交割单为准。</p>
      ${sell?'<label>成交日昨收<input type="number" id="tradePrev" min="0" step="any" placeholder="可选，缺少时当日盈亏留空"></label><p>按当日新增股不可卖出估算可卖数量。清仓后保留流水。</p>':'<p>买入费用计入持仓均价，今日买入不计入可卖数量。</p>'}
    </details>
    <button class="primary wide big mt" id="saveTrade" disabled>确认记录${label}</button></form>`)
  const form=$('#tradeForm'),qty=$('#tradeQty'),price=$('#tradePrice'),fee=$('#tradeFee'),date=$('#tradeDate')
  const all=$('#sellAll'),preview=$('#tradePreview'),saveBtn=$('#saveTrade'),prev=$('#tradePrev')
  function values(){
    return {id,name:title,side,day:date.value,qty:qty.valueAsNumber,price:price.valueAsNumber,
      manualFee:auto&&fee.value===''&&!fee.validity.badInput?null:fee.valueAsNumber,
      prev:prev&&(prev.value||prev.validity.badInput)?prev.valueAsNumber:null}
  }
  function setPrev(){if(prev)prev.value=q?.date===date.value?q.prev:''}
  function update(){
    const canSell=Ledger.available(p,date.value)
    $('#sellable').textContent='可卖 '+canSell+' 股'
    if(all){all.disabled=!canSell;all.textContent=canSell===p.qty?'全部卖出':'填入可卖数量'}
    const x=values(),r=Ledger.preview(state,x,E.clock().date)
    saveBtn.disabled=!!r.error
    if(r.error){
      const untouched=!qty.value&&!price.value&&!qty.validity.badInput&&!price.validity.badInput
      preview.innerHTML='<p class="'+(untouched?'dim':'danger')+'">'+(sell&&!canSell?'当日新增股不可卖出，当前可卖 0 股。':untouched?'填写实际成交数量和价格，预览金额及费用。':esc(r.error))+'</p>'
      return
    }
    const pnl=r.realized/100,next=Ledger.previewBasis(state,r)
    preview.innerHTML=`<div class="spread"><span>${sell?'卖出净额':'买入支出'}（元）</span><strong>${toYuan(Math.abs(r.cash))}</strong></div>
    ${tradeGrid([['成交金额',toYuan(r.gross)],[r.charges?'预估费用':'实际费用',toYuan(r.fee)],
      sell?['已实现盈亏',signedCash(pnl),pnl]:['新摊薄成本',unitCost(next.unit)]])}
    <div class="spread mt"><small>${r.after?'成交后持有 '+r.after.qty+' 股 · 摊薄 '+unitCost(next.unit):'本笔清仓 · 流水将保留'}</small>
    ${sell?'<small>毛盈亏 '+signedCash((r.realized+r.fee)/100)+'</small>':''}</div>
    ${sell?'<small>卖出按移动均价 '+unitCost(r.before.cost)+' 元核算</small><br>':''}
    ${r.charges?'<small>佣金 '+toYuan(r.charges.commission)+'　印花税 '+toYuan(r.charges.tax)+'　过户费 '+toYuan(r.charges.transfer)+'</small>':''}
    ${sell&&!x.prev?'<p class="gold">无昨收，暂不合计当日盈亏。</p>':''}`
  }
  $('#tradeID').onchange=e=>tradeForm(side,e.target.value)
  date.oninput=setPrev
  date.onchange=()=>{setPrev();update()}
  form.oninput=update
  if(all)all.onclick=()=>{qty.value=Ledger.available(p,date.value);update()}
  if(q)$('#fillQuote').onclick=()=>{price.value=q.price;update()}
  form.onsubmit=e=>{
    e.preventDefault()
    if(!form.isConnected||saveBtn.disabled)return
    const r=Ledger.record(state,values(),E.clock().date)
    if(r.error)return update()
    saveBtn.disabled=true
    finishTrade(id)
    toast(!r.after?'已记录清仓，流水已保留':label+'已记账，持仓已更新')
  }
  setPrev();update();$('article').scrollTop=0
}
function finishTrade(id){
  if(!state.holdings[id]&&!state.ids.includes(id)){delete state.radarMemory[id];minutesCache.delete(id)}
  save();dismiss();go(5)
  if(state.holdings[id]&&!quotes[id]&&!busy)refresh()
}
function openTrades(id=''){
  Object.assign(historyFilter,{id,day:'',limit:30});go(17)
}
function filterTrades(field,value){
  historyFilter[field]=value;historyFilter.limit=30;render()
}
function confirmUndo(key){
  const row=state.trades.find(r=>r.key===key)
  if(!Ledger.canUndo(state,row))return toast('只能撤销本股最新一笔未经手动校正的成交')
  modal('撤销记账',`<p>${esc(row.name)} · ${row.day} · ${row.side==='sell'?'卖出':'买入'} ${row.qty} 股</p>
    <p>撤销后恢复至本笔之前的持仓（${row.before?.qty||0} 股），同时移除这笔流水。不会向券商发送任何指令。</p>
    <div class="row mt"><button class="alt wide big" onclick="dismiss()">取消</button><button id="undoTrade" class="danger alt wide big">确认撤销</button></div>`)
  $('#undoTrade').onclick=()=>{
    if(!Ledger.undo(state,row))return toast('持仓已变化，请重新核对')
    finishTrade(row.id);openTrades(state.trades.some(t=>t.id===row.id)?row.id:'');toast('已撤销记账')
  }
}
function tradeHistoryPage(){
  const trades=state.trades
  const top='<div class="spread mb"><h3>交易流水</h3><small>本机记账</small><i></i><button class="link" onclick="tradeForm(\'buy\')">＋ 记买入</button></div>'
  if(!trades.length)return top+empty('暂无交易流水。录入持仓仅建立期初数据。','查看持仓','go(5)')
  const f=historyFilter
  const ids=[...new Set(trades.map(t=>t.id))]
  if(!ids.includes(f.id))f.id=''
  const choices=trades.filter(t=>!f.id||t.id===f.id)
  const dates=[...new Set(choices.map(t=>t.day))].sort().reverse()
  if(!dates.includes(f.day))f.day=''
  const rows=choices.filter(t=>!f.day||t.day===f.day)
  const total=key=>rows.reduce((s,t)=>s+(t[key]||0),0)/100
  const {byTrade}=Ledger.costHistory(trades)
  const paired=Ledger.paired(rows),net=paired.reduce((s,t)=>s+t.net,0)/100
  return top+`<div class="row tradeFilters mb"><select aria-label="筛选股票" onchange="filterTrades('id',this.value)"><option value="">全部股票</option>
    ${ids.map(id=>'<option value="'+id+'" '+(f.id===id?'selected':'')+'>'+esc(trades.find(t=>t.id===id).name)+' · '+idText(id)+'</option>').join('')}</select>
    <select aria-label="筛选成交日期" onchange="filterTrades('day',this.value)"><option value="">全部日期</option>${dates.map(d=>'<option '+(f.day===d?'selected':'')+'>'+d+'</option>').join('')}</select></div>
    <div class="portfolioSummary mb"><div class="spread"><b>所选成交 · ${rows.length} 笔</b><small>金额单位为元</small></div>
    ${tradeGrid([['已实现盈亏',signedCash(total('realized')),total('realized')],['交易费用',cash(total('fee'))],['做 T 净差额',signedCash(net),net]])}
    <p class="hint">做 T 按同股同日买卖配对，单列展示，不重复计入累计盈亏。</p></div>
    ${paired.length?'<button class="link mb" onclick="showPairs()">查看做 T 明细 ›</button>':''}
    ${rows.slice().sort((a,b)=>b.day.localeCompare(a.day)||b.key-a.key).slice(0,f.limit).map(t=>`<div class="card pad mb">
    <div class="row"><b class="${t.side==='sell'?'down':'up'}">${t.side==='sell'?(t.after?'卖出':'清仓'):'买入'}</b><h4>${esc(t.name)}</h4><i></i><small>${t.day}</small></div>
    <small>${idText(t.id)} · ${t.qty} 股 × ${t.price} 元 · 成交后 ${t.after?.qty||0} 股</small>
    ${tradeGrid([['成交金额',toYuan(t.gross)],[t.charges?'预估费用':'实际费用',toYuan(t.fee)],t.side==='sell'?['已实现盈亏',signedCash(t.realized/100),t.realized]:['成交后摊薄',unitCost(Ledger.basis(t.after,byTrade.get(t).carry).unit)]])}
    ${t.side==='sell'?'<p class="hint">卖出前移动均价 '+unitCost(t.before.cost)+' 元/股 · 毛盈亏 '+signedCash((t.realized+t.fee)/100)+' 元'+(t.after?' · 成交后摊薄 '+unitCost(Ledger.basis(t.after,byTrade.get(t).carry).unit):'')+'</p>':''}
    <div class="spread mt"><small>资金变动 ${signedCash(t.cash/100)} 元</small>${Ledger.canUndo(state,t)?'<button class="link" onclick="confirmUndo('+t.key+')">撤销本笔</button>':''}</div></div>`).join('')}
    ${rows.length>f.limit?'<button class="wide alt" onclick="historyFilter.limit+=30;render()">更多流水</button>':''}`
}
function showPairs(){
  const f=historyFilter
  const pairs=Ledger.paired(state.trades.filter(t=>(!f.id||t.id===f.id)&&(!f.day||t.day===f.day)))
  modal('做 T 明细','<p>每股每日按录入顺序配对买卖，部分配对按股数分摊费用。以下仅统计交易流水。</p>'+pairs.map(t=>`<div class="card pad mb">
  <div class="spread"><h4>${esc(t.name)}</h4><small>${t.day}</small></div>
  <p>${t.qty} 股 · 每股价差 ${((t.sell-t.buy)/100/t.qty).toFixed(4)} 元</p>
  ${tradeGrid([['毛差额',signedCash((t.sell-t.buy)/100)],['分摊费用',toYuan(t.fee)],['净差额',signedCash(t.net/100),t.net]])}</div>`).join(''))
  $('article').scrollTop=0
}
