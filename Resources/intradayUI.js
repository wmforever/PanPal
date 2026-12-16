'use strict'
const dayInputs=new Map()
function feeInput(id,q){
  return {...DayStudy.defaults,...state.feeRates,price:q.price,...dayInputs.get(id)}
}
function dayContext(id,q){
  const minute=minutesCache.get(id)
  const rows=minute?.date===q.date?minute.rows:[]
  const candles=n=>{
    const k=kCache.get(id+'m'+n)
    return k&&!k.failed?k.rows:[]
  }
  return DayStudy.observe(q,rows,candles(5),candles(15))
}
async function loadDayContext(id){
  await Promise.all([fetchMinutes(id),requestK(id,'m5'),requestK(id,'m15')])
}
async function reloadStudy(button){
  const box=$('#analysis')
  button.disabled=true;button.textContent='更新中'
  if(!busy)await refresh(true)
  if(box.isConnected)analysis(box.dataset.id,+box.dataset.page)
}
function changeStudyTab(n){
  const box=$('#analysis')
  box.dataset.page=n
  for(const el of box.querySelectorAll('[data-view]'))el.hidden=+el.dataset.view!==n
  for(const [i,btn] of [...box.querySelectorAll('.dayTabs button')].entries()){
    btn.classList.toggle('selected',i===n)
    btn.setAttribute('aria-pressed',i===n)
  }
  resetReadingScroll()
}
function dayButton(){
  changeStudyTab(0)
  const id=$('#analysis').dataset.id
  if(!$('#question'))return
  $('#question').value=tQuestion
  ai.questions.set(id,tQuestion)
  $('#runAI')?.scrollIntoView({block:'nearest'})
}
function amountLabel(n){return n==null?'—':n>=1e4?fmt(n/1e4)+' 万手':Math.round(n).toLocaleString('zh-CN')+' 手'}
function dayMetrics(list){
  return '<div class="dayMetrics">'+list.map(([k,v,n])=>'<div><small>'+k+'</small><b class="'+tone(n)+'">'+v+'</b></div>').join('')+'</div>'
}
function dayChart(q){
  const cache=minutesCache.get(q.id)
  if(cache?.date!==q.date)return ''
  const rows=cache.rows.filter(p=>p.time<=q.time.slice(0,5))
  if(rows.length<2)return ''
  const prices=rows.flatMap(p=>[p.price,p.avg].filter(Number.isFinite))
  const lo=Math.min(...prices),hi=Math.max(...prices)
  const x=p=>40+p.t*275/240
  const y=v=>hi===lo?40:75-67*(v-lo)/(hi-lo)
  const maxVol=Math.max(1,...rows.map(p=>p.volume||0))
  function series(key,color){
    let prev
    const path=rows.map(p=>{
      if(!Number.isFinite(p[key])){prev=null;return ''}
      const op=prev&&p.t-prev.t<=1?'L':'M'
      prev=p
      return op+x(p).toFixed(1)+' '+y(p[key]).toFixed(1)
    }).join('')
    return '<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="1.5"/>'
  }
  const volumes=rows.map((p,i)=>p.volume&&(!i?p.t===0:p.t-rows[i-1].t===1)?
    '<path stroke="'+(p.price>=(rows[i-1]?.price||q.prev)?'#ff8076':'#69ddbb')+'" d="M'+x(p)+' 108v-'+(p.volume/maxVol*25).toFixed(2)+'"/>':'').join('')
  return `<div class="spread mt"><small style="color:#85c1ff">━ 分时价</small>${rows.some(p=>p.avg!=null)?'<small class="gold">━ VWAP</small>':''}<small>下方为分钟成交量</small></div>
  <svg viewBox="0 0 320 127" width="100%" style="display:block" fill="#a0aabc" font-size="9" aria-label="报价日分时与成交量">
  <path stroke="#3c475a" stroke-dasharray="3 3" d="M40 8H315M40 75H315M177.5 8V108"/>
  <text y="12">${fmt(hi)}</text><text y="76">${fmt(lo)}</text>${volumes}
  ${series('price','#85c1ff')}${series('avg','#f8c878')}
  <text x="40" y="122">09:30</text><text x="177.5" text-anchor="middle" y="122">11:30 / 13:00</text><text x="315" text-anchor="end" y="122">15:00</text></svg>`
}
function trendTable(d,q){
  const val=(p,k)=>p?.[k]??'—'
  const multi=n=>Number.isFinite(n)?fmt(n)+' 倍':'—'
  const trend=[5,15].map(n=>{
    const r=d['近'+n+'分钟']
    return '<tr><td>近 '+n+' 分</td><td class="'+tone(r.涨跌百分比)+'">'+pct(r.涨跌百分比)+'</td><td>'+amountLabel(r.成交量手)+'</td><td>'+multi(r.对前等长时段量倍数)+'</td></tr>'
  }).join('')
  const periods=[d.五分钟,d.十五分钟]
  const indicators=[['收盘'],['MA5'],['MA10'],['MA20'],['RSI6'],['DIF'],['DEA'],['MACD柱'],['K'],['D'],['J'],['成交量手','成交量',amountLabel],['较前一根量倍数','相邻量倍数',multi]]
  return `<div class="card pad mb">
    <div class="spread"><h4>分时量价</h4><small>${d.分时截至?'截至 '+d.分时截至:'缺少分时'} · 累计 ${amountLabel(d.累计量手)}</small></div>
    ${dayChart(q)}
    ${dayMetrics([['VWAP',d.VWAP?.toFixed(3)??'—'],['偏离均价',pct(d.偏离均价百分比),d.偏离均价百分比],['相对开盘',pct(d.相对开盘百分比),d.相对开盘百分比]])}
    <table><thead><tr><th>区间</th><th>涨跌幅</th><th>成交量</th><th>量倍数</th></tr></thead><tbody>${trend}</tbody></table>
    <p class="hint">${d.分时可用?'量倍数对比前一等长时段，午休后重新计算。':'分时缺失或延迟，暂不计算近期量价。'} 缺少累计成交额时不估算均价。</p>
    </div><div class="card pad mb"><h4>日内参考位</h4>
    ${dayMetrics([['支撑参考',fmt(d.支撑参考?.价)],['压力参考',fmt(d.压力参考?.价)],['振幅',pct(d.振幅百分比)]])}
    <p class="hint">价格下方的局部低点${d.支撑参考?'（'+d.支撑参考.时间+'）':''}与上方的局部高点${d.压力参考?'（'+d.压力参考.时间+'）':''}，取当日已结束的 5 分钟 K 线中最近价位。缺少两侧确认时留空。</p>
    </div><div class="card pad"><div class="spread"><h4>分钟指标</h4><small>只用已结束的 K 线</small></div>
    <table><thead><tr><th>周期</th>${periods.map((p,i)=>'<th>'+(i?15:5)+' 分 · '+(p?.截至||'暂无')+'</th>').join('')}</tr></thead>
    <tbody>${indicators.map(([k,label,format])=>'<tr><td>'+(label||k)+'</td>'+periods.map(p=>'<td>'+(format?format(p?.[k]):val(p,k))+'</td>').join('')+'</tr>').join('')}</tbody></table>
    <p class="hint">均线和动量指标包含前几个交易日的同周期 K 线。缺少最新完整周期或样本不足时显示 —。</p></div>`
}
function feeForm(id,q){
  if(!Paper.isStock(id)||q.kind==='ZS')return '<p>当前仅支持 A 股的做 T 费用测算。</p>'
  const x=feeInput(id,q)
  const field=(k,title,step='0.01')=>`<label>${title}<input type="number" data-field="${k}" step="${step}" value="${Number.isFinite(x[k])?x[k]:''}" oninput="updateEstimate(this)"></label>`
  return `<div class="card pad mb">
    <div class="spread"><h4>往返测算</h4><small>仅假设 · 不下单</small></div>
    <div class="segment mt" id="feeSide">${['先买后卖','先卖后买'].map((label,i)=>'<button class="'+((x.first==='sell')===!!i?'selected':'')+'" onclick="switchSide('+i+')">'+label+'</button>').join('')}</div>
    <div class="portfolioForm">${field('qty','假设股数','1')}${field('price','首笔价（元）')}${field('gap','卖价减买价（元/股）')}<button class="alt" onclick="resetDayPrice()">按快照价重填</button></div>
    <details class="notices"><summary>佣金与税费设置</summary><div class="portfolioForm">${field('commission','单边全佣（万分之）','0.01')}${field('minimum','单笔最低佣金（元）')}${field('stamp','卖出印花税（万分之）')}${field('transfer','双向过户费（万分之）')}</div>
    <p class="hint">示例费率，按券商交割单调整。全佣已含规费。过户费已含在佣金内时可填 0。</p>
    <button class="alt wide" onclick="saveFeeRates()">保存费率到本机</button></details></div>
    <div id="estimateDay"></div>
    <p class="hint">按一买一卖各一笔估算，未计滑点和排队。A 股做 T 需有足够可卖底仓。已发生的高低差不代表剩余可交易空间。</p>`
}
function switchSide(i){
  const id=$('#analysis').dataset.id
  dayInputs.set(id,{...dayInputs.get(id),first:i?'sell':'buy'})
  ;[...$('#feeSide').children].forEach((btn,j)=>btn.classList.toggle('selected',i===j))
  updateEstimate()
}
function resetDayPrice(){
  const el=$('#analysis [data-field="price"]')
  el.value=$('#analysis').quote.price
  updateEstimate(el)
}
function saveFeeRates(){
  const id=$('#analysis').dataset.id,x=feeInput(id,quotes[id])
  if(!DayStudy.estimate(x))return toast('请先检查测算输入')
  state.feeRates=Object.fromEntries(['commission','minimum','transfer','stamp'].map(k=>[k,x[k]]))
  for(const v of dayInputs.values()){
    for(const k in state.feeRates)delete v[k]
  }
  save();toast('测算费率已保存')
}
function updateEstimate(el){
  if(!$('#estimateDay'))return
  const id=$('#analysis').dataset.id,q=$('#analysis').quote
  if(el)dayInputs.set(id,{...dayInputs.get(id),[el.dataset.field]:el.valueAsNumber})
  const x=feeInput(id,q),r=DayStudy.estimate(x)
  if(!r){$('#estimateDay').innerHTML='<p class="danger">请核对股数、价格、价差与费率。股数为正整数，买卖价均须大于零，价格和价差精确到分。</p>';return}
  const range=q.low>0&&q.high>=q.price&&q.price>=q.low?q.high-q.low:null
  $('#estimateDay').innerHTML=`<div class="portfolioSummary"><div class="spread"><b>假设净差额（元）</b><small>买 ${fmt(r.buy)} ／ 卖 ${fmt(r.sell)}</small></div>
    <h2><span class="${tone(r.net)}">${signedCash(r.net)}</span></h2>
    ${dayMetrics([['往返总费',cash(r.total)],['保本价差/股',fmt(r.threshold)],['已走高低差',fmt(range)]])}</div>
    <table><tbody>${[['扣费前差额',r.gross],['买入佣金',r.buyFee],['卖出佣金',r.sellFee],['印花税',r.tax],['双边过户费',r.transfer]].map(([k,v])=>'<tr><td>'+k+'</td><td>'+cash(v)+' 元</td></tr>').join('')}</tbody></table>
    <p class="hint">${r.threshold==null?'该假设下没有可行的保本价差。':'按首笔价和 0.01 元步长，每股保本价差为 '+fmt(r.threshold)+' 元。'}${failed.has(id)?' 当前为旧报价。':''}</p>`
}
function dayPayload(id,q,day){
  const d={...day}
  if(Paper.isStock(id)&&q.kind!=='ZS')d.做T假设=DayStudy.scenario(feeInput(id,q))
  return d
}
function fillIntraday(box){
  if(!box?.isConnected)return
  const id=box.dataset.id,q=box.quote
  const data=dayContext(id,q)
  box.day=data
  const brief=box.querySelector('#dayQuick')
  brief.innerHTML=dayMetrics([['VWAP',data.VWAP?.toFixed(3)??'—'],['近 5 分涨跌',pct(data.近5分钟.涨跌百分比),data.近5分钟.涨跌百分比],['5 分量倍数',data.近5分钟.对前等长时段量倍数==null?'—':fmt(data.近5分钟.对前等长时段量倍数)+' 倍']])
  box.querySelector('#dayTrend').innerHTML=trendTable(data,q)
  paintQuoteStudy(box,data)
  updateEstimate()
}
