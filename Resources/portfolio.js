'use strict'
function tracked(){return [...new Set([...state.ids,...Object.keys(state.holdings)])]}
const cash=v=>Number.isFinite(v)?v.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—'
const signedCash=v=>(v>0?'+':'')+cash(v)
function positionsPage(){
  const all=Object.entries(state.holdings),s=ledgerSummary()
  const top=`<div class="spread mb"><h3>我的持仓<span class="num">${all.length} 只</span></h3><div class="row">
    <button class="link" onclick="positionEditor()">录入持仓</button><button class="primary" onclick="tradeForm('buy')">＋ 记买入</button></div></div>`
  if(!all.length&&!state.trades.length)return top+empty('已有仓位用「录入持仓」，新成交用「记买入」。','录入第一笔持仓','positionEditor()')
  const metrics=[['浮动盈亏',s.openProfit],['当日参考盈亏',s.referenceDaily],['当日扣费后',s.daily]]
  const total=`<div class="portfolioSummary mb"><div class="spread"><span>持仓市值（元）</span><small>${s.day||'等待行情'}</small></div>
    <h2>${cash(s.value)}</h2>
    ${tradeGrid([...metrics.map(([k,n])=>[k,signedCash(n),n]),
      ['持仓收益率',s.invested>0&&s.openProfit!=null?pct(100*s.openProfit/s.invested):'—',s.openProfit],
      [s.estimatedFees?'当日费用含估算':'当日费用',cash(s.dayFees)],['当日做 T 净额',signedCash(s.paired),s.paired]])}
    ${s.daily==null||s.profit==null?'<p class="gold">缺少同日报价或昨收，部分合计暂不可用。</p>':''}
    <div class="spread mt"><small>当日参考盈亏未扣已记费用</small><button class="link" onclick="explainDaily()">盈亏明细 ›</button></div></div>`
  if(!all.length)return top+total+empty('当前没有持仓，已保存的成交流水可随时查看。','查看流水','openTrades()')
  return top+total+all.map(([id,p])=>{
    const {v,daily,referenceDaily,basis,paired}=s.entries.get(id),q=quotes[id]
    return `<div class="card pad mb"><div class="row"><h4>${esc(q?.name||p.name)}</h4><small>${idText(id)}</small><i></i><button class="link" onclick="positionEditor('${id}',true)">编辑</button><button class="danger" onclick="dropPosition('${id}')">移除</button></div>
      <div class="row holdActions mt"><button class="recordBuy" onclick="tradeForm('buy','${id}')">记买入</button><button class="recordSell" onclick="tradeForm('sell','${id}')">记卖出</button></div>
      ${tradeGrid([['持有 / 可卖',p.qty+' / '+Ledger.available(p,E.clock().date)],['摊薄成本 / 股',unitCost(basis.unit)],['现价',v?readable(q.price):'—'],
        ['市值',cash(v?.value)],['浮动盈亏',signedCash(basis.profit),basis.profit],['当日参考盈亏',signedCash(referenceDaily),referenceDaily],
        ['当日做 T 净额',signedCash(paired),paired],['持仓收益率',basis.rate==null?'—':(basis.rate>0?'+':'')+basis.rate.toFixed(3)+'%',basis.rate],['当日扣费后',signedCash(daily),daily]])}
      <div class="spread mt"><small>${v?(E.live(q)?'报价 ':'快照 ')+q.date.slice(5)+' '+q.time:'缺少报价'}</small><button class="link" onclick="explainBasis('${id}')">成本明细</button><button class="link" onclick="openTrades('${id}')">本股流水 ›</button></div>
      </div>`
  }).join('')
}
function explainDaily(){
  const s=ledgerSummary()
  const rows=[...s.entries].filter(([id])=>state.holdings[id]||state.trades.some(t=>t.id===id&&t.day===s.day))
  modal('盈亏明细',`<div class="portfolioSummary mb"><div class="spread"><b>当日参考盈亏</b><small>${s.day}</small></div>
    <h2>${signedCash(s.referenceDaily)} 元</h2>
    <small>扣除费用 ${cash(s.dayFees)} 元${s.estimatedFees?'（含估算）':''}后为 ${signedCash(s.daily)} 元</small></div>
    <p class="hint">按昨收计算原持股的涨跌，计入当天买卖差价。参考盈亏不扣流水中的交易费用，扣费后盈亏按已记费用计算。已清仓股票也计入当日合计。</p>
    ${rows.map(([id,e])=>`<div class="card pad mb"><b>${esc(state.holdings[id]?.name||state.trades.find(t=>t.id===id)?.name||id)}</b>
      ${tradeGrid([['当日参考',signedCash(e.referenceDaily),e.referenceDaily],['费用',cash(e.dayFees)],['扣费后',signedCash(e.daily),e.daily]])}</div>`).join('')}
    ${tradeGrid([['浮动盈亏',signedCash(s.openProfit),s.openProfit],['已实现盈亏',signedCash(s.realized),s.realized],['累计盈亏',signedCash(s.cumulative),s.cumulative]])}
    <p class="hint">浮动盈亏按持仓市值减剩余净投入计算，已包含本轮卖出盈亏。做 T 净额单独列示，不重复加总。</p>
    <button class="alt wide big" onclick="dismiss();openTrades()">交易流水 ›</button>`)
  $('article').scrollTop=0
}
function reconcileForm(id){
  const p=state.holdings[id]
  if(!p)return
  const b=Ledger.currentBasis(state,id)
  modal('按券商盈亏校准',`<form id="reconcileForm"><div class="spread"><b>${esc(p.name)} · ${p.qty} 股</b><small>净投入 ${cash(b.net)} 元</small></div>
    <p class="hint">核对持股数量后，填写券商同一时刻这只股票的市值和盈亏。亏损请填负数。</p>
    <div class="portfolioForm"><label>本股市值（元）<input type="number" step="0.01" min="0.01" required id="brokerValue"></label>
    <label>浮动盈亏（元）<input type="number" step="0.01" required id="brokerProfit"></label></div>
    <div id="brokerPreview" aria-live="polite"></div>
    <p class="hint">市值减浮动盈亏得到净投入。只校准本机成本，不改股数、成交或当日盈亏。校准后如需撤销旧成交，请先恢复原成本。</p>
    <button class="primary wide big" id="applyBasis" disabled>确认校准</button>
    ${p.reconciliation?'<button class="alt wide big mt" type="button" id="restoreBasis">恢复校准前成本</button>':''}</form>`)
  const read=()=>Ledger.reconcile(state,id,$('#brokerValue').valueAsNumber,$('#brokerProfit').valueAsNumber)
  $('#reconcileForm').oninput=()=>{
    const r=read()
    $('#applyBasis').disabled=!!r.error||!r.delta
    $('#brokerPreview').innerHTML=r.error?'<small>'+r.error+'</small>':tradeGrid([
      ['校准后净投入',cash(r.net)],['摊薄成本',unitCost(r.unit)],['投入变化',signedCash(r.delta)]])
  }
  $('#reconcileForm').onsubmit=e=>{
    e.preventDefault()
    const r=read()
    if(r.error||!r.delta||state.holdings[id]!==p)return
    state.holdings[id]=r.position
    save();dismiss();toast('已按券商盈亏校准')
  }
  if(p.reconciliation)$('#restoreBasis').onclick=()=>{
    if(state.holdings[id]===p&&Ledger.undoReconciliation(state,id)){save();dismiss();toast('已恢复原成本')}
  }
  $('article').scrollTop=0
}
function explainBasis(id){
  const p=state.holdings[id]
  if(!p)return
  const {basis:b,v,paired,reduction}=ledgerSummary().entries.get(id)
  const moneyRows=[
    ['移动均价',unitCost(p.cost)+' 元 / 股'],
    ['剩余股份的移动成本',cash(p.cost*p.qty)+' 元'],
    ['本轮已实现盈亏',signedCash(b.realized)+' 元'],
    ['剩余净投入',cash(b.net)+' 元'],
    ['当前持有',p.qty+' 股'],
    ['当日做 T 净额',signedCash(paired)+' 元'],
    ...(reduction!=null?[[reduction>=0?'当日每股降本':'当日每股增本',Math.abs(reduction).toFixed(4)+' 元']]:[])
  ]
  modal('成本明细',`<div class="portfolioSummary mb"><div class="spread"><b>${esc(p.name)}</b><small>摊薄成本 / 股</small></div>
    <h2>${unitCost(b.unit)} 元</h2><small>${cash(b.net)} 元 ÷ ${p.qty} 股</small></div>
    ${moneyRows.map(([label,value])=>'<div class="spread line"><span class="dim">'+label+'</span><b>'+value+'</b></div>').join('')}
    <p class="hint">剩余净投入 = 剩余股份的移动成本 − 本轮已实现盈亏。卖出盈利会降低摊薄成本，亏损会提高摊薄成本。做 T 差额已反映在成交中，不再另扣。</p>
    ${v?`<div class="card pad"><b>浮动盈亏　${signedCash(b.profit)} 元</b><p>市值 ${cash(v.value)} 元 − 净投入 ${cash(b.net)} 元</p>
    <small>也等于均价浮盈亏 ${signedCash(v.profit)} 元加本轮已实现盈亏 ${signedCash(b.realized)} 元。</small></div>`:''}
    <p class="hint">同日清仓再买回计入本轮。清仓后隔日重新建仓另算。未计未来卖出费用，已记费用以流水为准。</p>
    ${p.reconciliation?`<p class="hint">已按券商市值 ${toYuan(p.reconciliation.value)} 元与浮动盈亏 ${signedCash(p.reconciliation.profit/100)} 元校准。</p>`:''}
    <button class="primary wide big mt" onclick="reconcileForm('${id}')">按券商盈亏校准</button>
    <button class="alt wide big mt" onclick="dismiss();openTrades('${id}')">核对本股流水</button>`)
  $('article').scrollTop=0
}
function positionEditor(id,editing=false){
  const ids=[...new Set([...tracked(),id])].filter(k=>k&&!indices.includes(k)&&quotes[k]?.kind!=='ZS'&&(editing?k===id:!state.holdings[k]))
  if(!ids.length)return addForPosition()
  if(!ids.includes(id))id=ids[0]
  const p=state.holdings[id],today=E.clock().date
  const basis=Ledger.currentBasis(state,id),displayCost=basis?unitCost(basis.unit):''
  modal(editing?'编辑持仓':'录入持仓',`<form id="positionForm"><div class="spread mb"><span class="dim">股票</span>${editing?'':'<button type="button" class="link" onclick="addForPosition()">搜索其他股票</button>'}</div>
    <select id="heldID" class="wide" ${editing?'disabled':''}>${ids.map(k=>`<option value="${k}" ${k===id?'selected':''}>${esc(quotes[k]?.name||state.names[k]||state.holdings[k]?.name||k)} · ${k.toUpperCase()}</option>`).join('')}</select>
    ${editing?`<div class="row holdActions mt"><button type="button" class="recordBuy" onclick="tradeForm('buy','${id}')">记买入</button><button type="button" class="recordSell" onclick="tradeForm('sell','${id}')">记卖出</button></div>
      <p class="hint">移动均价 ${unitCost(p.cost)} 元，摊薄成本 ${displayCost} 元。下方校正摊薄成本，不生成买卖流水。</p>`:''}
    <div class="portfolioForm mt"><label>持股数量（股）<input id="heldQty" type="number" min="1" step="1" required placeholder="100" value="${p?.qty??''}"></label>
    <label>摊薄成本（元/股）<input id="heldCost" type="number" step="any" required placeholder="输入成本" value="${displayCost}"></label></div>
    <details class="notices" ${p?.day===today&&p.added?'open':''}><summary>今日买入（选填）</summary>
    <div class="portfolioForm mt"><label>其中今天买入（股）<input id="addedQty" type="number" min="0" step="1" value="${p?.day===today?p.added:0}"></label>
    <label>今日买入均价（元）<input id="addedCost" type="number" step="any" min="0" value="${p?.day===today&&p.added?p.entry:''}"></label></div>
    <p class="hint">未填今日买入时，按昨收计算当日盈亏。</p></details>
    <p id="posError" class="danger"></p><button class="primary wide big mt" id="savePosition">保存持仓</button></form>`)
  $('#positionForm').onsubmit=e=>{
    e.preventDefault()
    const key=$('#heldID').value,rec={name:quotes[key]?.name||state.names[key]||p?.name||key,qty:+$('#heldQty').value,cost:+$('#heldCost').value,added:+$('#addedQty').value,entry:+$('#addedCost').value,day:today}
    const sameCost=editing&&rec.qty===p.qty&&rec.cost===Number(displayCost)
    if(sameCost)rec.cost=p.cost
    else if(editing&&rec.qty>0)rec.cost+=basis.realized/rec.qty
    if(rec.cost<0){$('#posError').textContent='校正后移动均价不能为负，请核对股数和摊薄成本。';return}
    if(!Stats.holdingValid(rec)||!$('#heldCost').value||quotes[key]?.kind==='ZS'){$('#posError').textContent='请检查股数、成本和今日新增股数。新增股数不能超过总股数，新增时需填写买入均价。';return}
    if(!editing&&Object.keys(state.holdings).length>=36){$('#posError').textContent='最多记录 36 只持仓';return}
    if(sameCost&&rec.added===(p.day===today?p.added:0)&&(!rec.added||rec.entry===p.entry)){
      dismiss();go(5);return
    }
    Ledger.lockOnCorrection(state,key,basis?.carry||0)
    state.holdings[key]=rec;save();dismiss();go(5);toast('持仓已保存')
    if(!state.ids.includes(key))fetchMinutes(key).then(render)
  }
}
function addForPosition(){addStock(true)}
function dropPosition(id){
  confirmBox('仅移除「'+esc(state.holdings[id].name)+'」的本地持仓记录？保留已记流水，不产生卖出记录。',()=>{
    Ledger.lockOnCorrection(state,id)
    delete state.holdings[id]
    if(!state.ids.includes(id)){delete state.radarMemory[id];minutesCache.delete(id)}
  })
}
