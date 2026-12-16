'use strict'
const review={dates:[],day:'',pinned:false,mode:0,busy:false,updated:0,message:'',cache:new Map(),view:null,count:12}
const dateOnly=s=>s.slice(5).replace('-','/')
const asCash=n=>n==null?'—':n>=1e8?(n/1e8).toFixed(2)+' 亿':(n/1e4).toFixed(0)+' 万'
const asRatio=n=>n==null?'—':n.toFixed(2)+'%'
function intradayPool(day){
  const now=E.clock()
  return day===now.date&&now.time<'15:05'
}
async function poolFor(day,broken=false,force=false){
  if(!day)return null
  const key=day+(broken?'b':'s'),cached=review.cache.get(key)
  if(!force&&cached?.complete&&cached.partial===intradayPool(day)&&(!cached.partial||Date.now()-cached.ts<50000))return cached
  const raw=await ask(broken?'brokenPool':'limitPool',[day.replaceAll('-','')])
  const pool=Board.parse(raw,broken)
  if(!pool)return null
  const data={...pool,ts:Date.now(),partial:intradayPool(day)}
  review.cache.set(key,data)
  return data
}
async function loadReview(force=false){
  if(review.busy)return
  if(!force&&review.view&&Date.now()-review.updated<60000&&review.day===review.view.day&&review.view.pool.partial===intradayPool(review.day))return
  review.busy=true;review.message=''
  if(tab===4)render()
  try{
    const now=E.clock()
    if(force||!review.dates.length||review.calendar!==now.date||(!review.pinned&&quotes.sh000001?.date>review.dates[0])){
      const data=await dailyInfo('sh000001',force)
      const days=[...new Set((data.day||data.qfqday).map(row=>row[0]).filter(day=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&day<=now.date))].sort().reverse()
      if(days.length<2)throw Error()
      review.dates=days.slice(0,11)
      review.calendar=now.date
    }
    const dates=review.dates
    if(!review.pinned||!dates.slice(0,10).includes(review.day))review.day=dates[0]
    const day=review.day,i=dates.indexOf(day),next=dates[i-1],prev=dates[i+1]
    const [pool,broken,before,after]=await Promise.all([poolFor(day,false,force),poolFor(day,true,force),poolFor(prev),poolFor(next,false,force)])
    if(!pool||(!pool.rows.length&&pool.total>0))throw Error()
    const ranked=Board.rank(pool.rows),opened=broken?.rows.slice().sort((a,b)=>b.change-a.change||a.id.localeCompare(b.id))||[]
    const nextById=new Map((after?.rows||[]).map(p=>[p.id,p]))
    review.view={day,prev,next,pool,broken,ranked,opened,after,nextById,stages:Board.progress(before,pool)}
    if(!archive.busy&&(archive.status.includes('等待重试')||!archive.rows.length&&pool.complete))archive.retry=0
  }catch{
    review.message='涨停数据获取失败，请稍后刷新。'
    if(review.view&&review.day!==review.view.day)review.view=null
  }finally{
    review.updated=Date.now();review.busy=false
    if(tab===4)render()
  }
}
function chooseDay(value){
  review.pinned=value!==review.dates[0];review.day=value;review.view=null;review.count=12
  $('main').scrollTop=0
  loadReview()
}
function choosePool(n){
  review.mode=n;review.count=12;render();$('main').scrollTop=0
}
function stageDetails(){
  const v=review.view
  modal('晋级明细',`<p>${v.prev} → ${v.day} · ${v.pool.partial?'盘中快照，尚未收盘':'收盘统计'}</p>
    ${v.stages.map(g=>`<div class="line"><b>${g.stage} 进 ${g.stage+1}</b><i></i><small>${g.n} 只中有 ${g.hits} 只晋级</small><b class="factorPoints">${(100*g.hits/g.n).toFixed(1)}%</b></div>`).join('')||'<p>相邻交易日数据不足或不完整。</p>'}
    <p class="hint">统计上一交易日各板位中，本日仍在涨停池并且连板数增加一的比例。小样本波动较大，不代表下一交易日的概率。</p>`)
}
function boardHelp(){
  modal('评分与数据说明',`
    <p>东方财富涨停池按交易日取数。盘中封板会变化，15:05 前按盘中快照处理。日期来自上证指数日线。</p>
    <p>AI 推演由你手动触发，向选定模型发送当前分组前 5 只的行情、评分、行业统计、晋级样本和近 7 日公告标题。输出单独展示，不会改动分数。</p>
    <p>按所选日数据排序，不使用下一交易日的结果。总分 100，分值是自定的观察权重，未经收益回测，不能当作涨停概率或买入信号。</p>
    <div class="line">连板高度<i></i><small>≥3 板 / 2 板 / 首板　20 / 15 / 5</small></div>
    <div class="line">封单比<i></i><small>≥3% / ≥1% / ≥0.5% / 更低　25 / 18 / 10 / 4</small></div>
    <div class="line">开板次数<i></i><small>0 / 1 / 2 / 更多　20 / 12 / 6 / 0</small></div>
    <div class="line">首封<i></i><small>09:31、10:00、11:31 前及之后　15 / 12 / 8 / 3</small></div>
    <div class="line">末封<i></i><small>10:00、11:31、14:00 前及之后　10 / 7 / 4 / 1</small></div>
    <div class="line">同行业涨停<i></i><small>≥4 只 / 2 至 3 只 / 1 只　10 / 6 / 0</small></div>
    <p>封单比 = 封板资金 ÷ 流通市值。同行业统计含本股，以来源的行业标签分组。换手率仅展示。缺少评分字段的股票不计分，同分按封单比、代码排序。</p>
    <p>晋级数按前一交易日同板位的股票中，本日仍在池且连板数加一的数量统计。盘中和收盘结果可能不同，缺失或不完整的数据不计算晋级率。炸板页按涨跌幅排序，不计封板分。</p>`)
}
function boardBreakdown(id){
  const v=review.view,p=v?.ranked.find(x=>x.id===id)
  if(!p)return
  modal(esc(p.name)+' · 评分明细',`
    <div class="spread"><span class="dim">${v.day}　${idText(id)}</span><strong class="gold">${p.score??'—'} / 100</strong></div>
    <p>封板资金 ${asCash(p.fund)}　成交额 ${asCash(p.amount)}</p>
    ${p.parts.map(([label,points,max,value])=>`<div class="line"><span>${label}</span><i></i><small>${value}</small><b class="factorPoints">${points} / ${max}</b></div>`).join('')||'<p>部分字段缺失，未计分。</p>'}
    <p class="hint">封单可撤，早盘封板也可能打开。规则分只描述当时的数据，不能预测次日涨跌。</p>
    <button class="alt wide mt" onclick="boardHelp()">查看评分规则</button>`)
}
function boardAdd(id){
  if(state.ids.includes(id)){selectStock(state.ids.indexOf(id));return}
  addStock();$('#code').value=id;addById(id)
}
function outcome(v,p){
  if(!v.next||!v.after?.complete||!v.after.rows.length)return ''
  const next=v.nextById.get(p.id)
  const label=next?('在涨停池 · '+next.boards+' 板'):'未在涨停池'
  return '<div class="nextDay">'+dateOnly(v.next)+(v.after.partial?' 盘中':' 收盘')+'　'+label+'</div>'
}
function rankedCard(p,index,v){
  const broken=review.mode===2
  const focus=!broken&&index===0&&p.score!==null
  const badges=broken?'炸板':!p.boards?'板数未知':p.boards+' 进 '+(p.boards+1)
  const reasons=[]
  if(!broken&&p.score!==null){
    reasons.push(p.opens===0?'未开板':('开板 '+p.opens+' 次'))
    reasons.push('同行业 '+p.sectorCount+' 只涨停')
    if(p.ratio<.5)reasons.push('封单比低于 0.5%')
    if(p.turnover!=null&&p.turnover<2)reasons.push('换手低于 2%')
  }
  return `<section class="boardCard${focus?' leader':''}">
    <div class="row"><b class="place">${index+1}</b><h4>${esc(p.name)}</h4><small>${p.code}</small><span class="stage">${badges}</span><i></i>
    ${broken?`<b class="${tone(p.change)}">${pct(p.change)}</b>`:`<strong>${p.score??'—'}<small> / 100</small></strong>`}</div>
    ${!broken&&p.score!==null?`<div class="meter"><div style="width:${p.score}%"></div></div>`:''}
    <div class="facts">${esc(p.sector)}　首封 ${p.first?.slice(0,5)??'—'}　${broken?'开板 '+(p.opens??'—')+' 次':'封单比 '+asRatio(p.ratio)}　换手 ${asRatio(p.turnover)}</div>
    ${reasons.length?'<div class="facts soft">'+reasons.join(' · ')+'</div>':''}
    ${outcome(v,p)}
    <div class="row boardActions">${broken?'<small>成交额 '+asCash(p.amount)+'</small>':`<button onclick="boardBreakdown('${p.id}')">评分明细 ›</button>`}<i></i><button class="link" onclick="boardAdd('${p.id}')">${state.ids.includes(p.id)?'查看行情 ›':'＋ 自选'}</button></div>
  </section>`
}
function boardPage(){
  const v=review.view
  const controls=`<div class="spread mb"><h3>明日推演</h3><i></i>
    ${review.dates.length?`<select class="boardDate" ${review.busy?'disabled':''} onchange="this.blur();chooseDay(this.value)">${review.dates.slice(0,10).map(d=>`<option value="${d}" ${review.day===d?'selected':''}>${d} · ${intradayPool(d)?'盘中':'收盘'}</option>`).join('')}</select>`:''}
    <button class="link" onclick="boardHelp()">规则</button></div>`
  if(!v)return controls+(review.busy?'<p class="centerBoard">正在读取涨停池…</p>':empty(review.message||'暂无数据','重新加载','loadReview(true)'))
  const rows=[0,1,2].map(mode=>BoardAI.rows(v,mode))
  const list=rows[review.mode]
  const total=v.pool.rows.length,broken=v.broken?.rows.length
  const ladder=v.stages.slice(0,3).map(g=>`<div><small>${g.stage} 进 ${g.stage+1}　${g.hits}/${g.n}</small><strong>${(100*g.hits/g.n).toFixed(1)}%</strong></div>`).join('')
  const title=review.mode===2?'按涨跌幅排序':'按规则分排序 · 分数不代表概率'
  return controls+`
    ${review.message?'<p class="danger">'+review.message+'以下为上次快照。</p>':''}
    <div class="boardSummary">
      <div class="spread"><strong>涨停 ${total}　连板 ${rows[0].length}　炸板 ${broken??'—'}</strong><small>${review.busy?'刷新中…':E.clock(v.pool.ts).time+' 获取'}</small></div>
      <button class="boardRates" onclick="stageDetails()"><span>${v.pool.partial?'盘中':'收盘'}<br>晋级 ›</span>${ladder||'暂无完整样本'}</button>
      ${!v.pool.complete||v.broken&&!v.broken.complete?'<div class="gold">数据不完整，仅展示已取得的去重样本。</div>':''}
    </div>
    <div class="segment mb boardModes">${['连板','首板','炸板'].map((s,i)=>`<button class="${i===review.mode?'selected':''}" onclick="choosePool(${i})">${s} · ${i===2&&!v.broken?'—':rows[i].length}</button>`).join('')}</div>
    <div class="spread mb aiReviewBar"><div><small>${title}</small><small>${ai.ready?esc(providers[ai.provider][0])+' · '+(ai.provider==='ollama'?'本机模型':'手动调用，可能计费'):'请在右上角「设置 → 全局 AI 设置」启用'}</small></div>${boardAction(v,review.mode)}</div>
    ${list.slice(0,review.count).map((p,i)=>rankedCard(p,i,v)).join('')||'<p class="centerBoard">'+(review.mode===2&&!v.broken?'炸板数据暂不可用':'此分组暂无股票')+'</p>'}
    ${list.length>review.count?'<button class="wide alt mb" onclick="review.count+=12;render()">查看更多 · 剩余 '+(list.length-review.count)+' 只</button>':''}`
}
