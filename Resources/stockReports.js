'use strict'
const StockReports=(()=>{
  const headings=['核心结论','判断依据','短线趋势','多周期信号','支撑与压力','做T空间','走强条件','走弱条件','风险提示']
  function parse(raw){
    const text=raw.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,'')
    try{
      const json=JSON.parse(text)
      const items=headings.filter(key=>typeof json?.[key]==='string'&&json[key].trim()).map(key=>[key,json[key].trim()])
      if(items[0]?.[0]==='核心结论'){
        const direction=['上涨','下跌'].includes(json.次日方向)?json.次日方向:null
        return {items,direction}
      }
    }catch{}
    return {items:[['AI 解读',raw]],direction:null}
  }
  function read(raw){
    const rows=JSON.parse(raw)
    const seen=new Set()
    if(!Array.isArray(rows))throw Error()
    for(const r of rows){
      if(!r||typeof r.id!=='string'||typeof r.time!=='string'||!Number.isSafeInteger(r.created)||r.created<=0||r.created>8640000000000000-28800000||seen.has(r.created)||
        !/^(sh|sz|bj)\d{6}$/.test(r.id)||!(r.price>0&&Number.isFinite(r.price))||
        !/^20\d\d-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.time)||r.parent!=null&&!Number.isSafeInteger(r.parent)||
        !['question','text','name','model','profile'].every(k=>typeof r[k]==='string'))throw Error()
      seen.add(r.created)
    }
    return rows.sort((a,b)=>b.created-a.created)
  }
  function chain(rows,selected,id,profile){
    const list=[]
    let current=selected
    while(current&&current.id===id&&profile===current.profile&&list.length<3){
      list.unshift({时间:current.time,报价:current.price,问题:current.question.slice(0,400),回答:current.text.slice(0,950)})
      current=rows.find(r=>r.created===current.parent&&r.created<current.created)
    }
    return list
  }
  function input(base,history){
    const data={...base,历史问答:history.slice()}
    const size=()=>new TextEncoder().encode(JSON.stringify(data)).length
    while(size()>=24000&&data.历史问答.length)data.历史问答.shift()
    return size()<24000?data:null
  }
  function comparison(r,q){
    if(!r||!q||q.id!==r.id||!(q.price>0)||q.date+' '+q.time<r.time)return null
    const delta=100*(q.price/r.price-1)
    return {delta,changed:Math.abs(delta)>=1-1e-8||r.time.slice(0,10)!==q.date}
  }
  function verify(r,calendar,prices,clock){
    const direction=parse(r.text).direction
    if(!direction)return '未判断次日方向'
    const day=r.time.slice(0,10)
    const dates=[...new Set(calendar.map(b=>b?.[0]).filter(k=>/^20\d\d-\d\d-\d\d$/.test(k)))].sort()
    const i=dates.indexOf(day),next=dates[i+1]
    if(i<0||!next)return '等待下一交易日数据'
    if(r.created>=Date.parse(next+'T09:15:00+08:00'))return '事后报告，不核对'
    if(next>clock.date||next===clock.date&&clock.time<'15:10')return '等待次日收盘'
    const close=+prices.find(b=>b[0]===next)?.[2]
    if(!(close>0))return '缺少次日收盘价'
    const result=close===r.price?'平盘':close>r.price?'上涨':'下跌'
    return next+' 收盘 '+close.toFixed(2)+' · '+result+' · '+(direction===result?'符合':'未符合')+'判断'
  }
  return {parse,read,chain,input,comparison,verify}
})()
if(typeof module!=='undefined')module.exports=StockReports

const journal={rows:[],invalid:false,failed:false,errors:new Map()}
function restoreStockReports(raw){
  try{journal.rows=StockReports.read(raw);journal.invalid=false}
  catch{journal.invalid=true;toast('个股历史读取失败，原文件已保护')}
}
function stockWriteError(){
  journal.failed=true
  toast('个股历史未能写入，变更仅本次有效')
}
function saveStockReports(){
  if(journal.invalid)return toast('原历史文件读取失败，变更仅本次有效')
  journal.failed=false
  send('saveStockReports',{reports:JSON.stringify(journal.rows)})
}
function rememberStock(p,text){
  const created=Math.max(Date.now(),(journal.rows[0]?.created||0)+1)
  const {id,price,name,time,profile,model,question,parent}=p
  const r={id,price,name,time,profile,model,question,parent,text,created}
  journal.rows.unshift(r)
  let count=0
  journal.rows=journal.rows.filter(row=>row.id!==id||++count<=60)
  ai.results.set(id,r)
  saveStockReports()
  return r
}
function stockTime(ms){
  const t=E.clock(ms)
  return t.date+' '+t.time.slice(0,5)
}
function stockDiff(r){
  const q=quotes[r.id]
  const c=failed.has(r.id)?null:StockReports.comparison(r,q)
  if(!c)return '<small>分析时 '+fmt(r.price)+' · 暂无可比报价</small>'
  return '<small class="'+tone(c.delta)+'">'+fmt(r.price)+' → '+fmt(q.price)+'　'+pct(c.delta)+'</small>'
}
function reportBody(r){
  const {items,direction}=StockReports.parse(r.text)
  return `<div class="stockAnswer selectable">
    <div class="spread"><small>${esc(r.time)} · ${fmt(r.price)} 元</small><small class="modelLabel">${esc(r.model)}</small></div>
    <p class="asked">${esc(r.question)}</p>
    ${items.map(([k,v],i)=>`<div class="answerPart ${!i?'leadAnswer':k==='风险提示'?'riskAnswer':''}"><h4>${k}</h4><div>${esc(v)}</div></div>`).join('')}
    ${direction?'<p>次日收盘相对报价 · '+direction+'</p>':''}
    <small>模型解读可能有误，请核对数据。</small></div>`
}
function stockHistoryList(id=''){
  const list=journal.rows.filter(r=>!id||r.id===id)
  return `<div class="spread mb"><h3>个股历史 · ${list.length}</h3><small>每股最近 60 份</small></div>
    ${journal.invalid||journal.failed?'<p class="danger">存储异常，本次变更未落盘。</p>':''}
    <div class="historyTools"><input aria-label="筛选分析日期" type="date" onchange="filterStocks(this.value)"><button class="link" onclick="this.previousElementSibling.value='';filterStocks('')">全部日期</button></div>
    <div id="stockRows">${list.map(r=>`<button class="stockHistoryRow card" data-date="${stockTime(r.created).slice(0,10)}" onclick="viewStockRecord(${r.created})">
      <div class="spread"><strong>${esc(r.name)}</strong><small>${stockTime(r.created)}${r.parent?' · 追问':''}</small></div>
      <span>${esc(r.question)}</span><div class="spread">${stockDiff(r)}<small>查看 ›</small></div></button>`).join('')}</div>
    <p id="noStockRows" ${list.length?'hidden':''}>暂无对应的个股报告。</p>
    <p class="hint">按生成日期筛选。比较分析时与最新可用报价，未做除权调整。打开报告不调用 AI。</p>`
}
function filterStocks(date){
  let count=0
  for(const b of document.querySelectorAll('.stockHistoryRow')){
    b.hidden=!!date&&date!==b.dataset.date
    if(!b.hidden)count++
  }
  $('#noStockRows').hidden=!!count
}
function allStockReports(){
  modal('个股分析记录','<div id="stockHistory">'+stockHistoryList()+'</div>')
  $('article').scrollTop=0
}
async function rawStockPrices(id){
  try{
    const data=JSON.parse(await ask('rawDaily',[id])).data[id].day
    if(data?.length)return data
  }catch{}
  if(state.backupDaily){
    try{return MarketData.backupDaily(await ask('dailyBackup',[id])).day}catch{}
  }
  return []
}
function viewStockRecord(created){
  const r=journal.rows.find(row=>row.created===created)
  if(!r)return
  const el=$('#stockHistory'),inside=!!$('#analysis')
  const canContinue=r.profile===profileKey()&&!!quotes[r.id]&&state.ids.includes(r.id)
  el.innerHTML=`<div class="spread mb"><button class="link" id="returnStock">‹ 返回列表</button><h4>${esc(r.name)}</h4><button class="danger" id="deleteStockReport">删除</button></div>
    <div class="spread mb">${stockDiff(r)}<small>对比最新报价</small></div>
    ${canContinue?'<button class="alt wide mb" id="resumeStock">从此回答继续追问</button>':'<p class="hint">使用原模型且自选有报价时可继续追问。</p>'}
    ${reportBody(r)}
    ${StockReports.parse(r.text).direction?'<button class="link wide mt" id="verifyStock">核对次日收盘方向</button><small>使用未复权价格，除权日可能失真。</small>':''}`
  const back=()=>{el.innerHTML=stockHistoryList(inside?r.id:'');resetReadingScroll()}
  $('#returnStock').onclick=back
  $('#deleteStockReport').onclick=function(){
    if(this.textContent==='删除'){this.textContent='确认删除';return}
    journal.rows=journal.rows.filter(x=>x!==r)
    if(ai.results.get(r.id)?.created===r.created)ai.results.delete(r.id)
    saveStockReports()
    if(inside)analysis(r.id,3)
    else back()
  }
  if($('#resumeStock'))$('#resumeStock').onclick=()=>{
    if(ai.pending)return toast('请等待当前分析完成')
    ai.results.set(r.id,r);journal.errors.delete(r.id)
    analysis(r.id);focusQuestion()
  }
  if($('#verifyStock'))$('#verifyStock').onclick=async function(){
    this.disabled=true;this.textContent='正在核对…'
    const [calendar,raw]=await Promise.all([dailyData('sh000001'),rawStockPrices(r.id)])
    this.textContent=StockReports.verify(r,calendar,raw,E.clock())
    this.disabled=false
  }
  resetReadingScroll()
}
