'use strict'
const Research=(()=>{
  function due(now,settings,profile){
    const d=new Date(now+28800000),iso=d.toISOString(),date=iso.slice(0,10),time=iso.slice(11,16)
    if([0,6].includes(d.getUTCDay())||profile!==settings.profile)return
    for(const key of ['am','pm']){
      const start=settings[key]
      if(start&&time>=start&&time<(key==='am'?'09:30':'23:59')&&settings.sent[key]!==date)return key
    }
  }
  function weights(items){
    if(!items.length||items.some(a=>!a.q||a.q.date!==items[0].q.date||!(a.qty>0&&a.q.price>0)))return []
    const sum=items.reduce((s,a)=>s+a.qty*a.q.price,0)
    return items.map(({q,qty})=>({
      代码:q.id,名称:q.name,日期:q.date,时间:q.time,权重百分比:+(100*q.price*qty/sum).toFixed(2),
      涨跌幅百分比:q.pct,现价:q.price,MA20:q.ma20?.toFixed(2),RSI6:q.rsi?.toFixed(1)
    })).sort((a,b)=>b.权重百分比-a.权重百分比)
  }
  function closed(rows,cutoff){
    const valid=rows.filter(r=>/^20\d\d-\d\d-\d\d$/.test(r?.[0])&&r[0]<=cutoff&&+r[2]>0).sort((a,b)=>a[0].localeCompare(b[0]))
    if(valid.length<2)return null
    const [日期,,price]=valid.at(-1)
    return {日期,收盘:+price,涨跌幅百分比:+(100*(price/valid.at(-2)[2]-1)).toFixed(2)}
  }
  function minuteClose(sessions,cutoff){
    const days=sessions.filter(d=>d.date<=cutoff).slice(-2)
    if(days.length<2||days.some(d=>d.rows.at(-1)?.time!=='15:00'))return null
    return closed(days.map(d=>[d.date,null,d.rows.at(-1).price]),cutoff)
  }
  function breadth(pool,broken){
    const rows=pool?.complete?pool.rows:null
    const counts=new Map()
    for(const p of rows||[])counts.set(p.sector,1+(counts.get(p.sector)||0))
    return {涨停:rows?.length??null,炸板:broken?.complete?broken.rows.length:null,
      连板:rows?.filter(p=>p.boards>=2).length??null,最高板:rows?.length?Math.max(...rows.map(p=>p.boards)):null,
      行业涨停数:[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5)}
  }
  return {due,weights,closed,breadth,minuteClose}
})()
if(typeof module!=='undefined')module.exports=Research

const reportTitles={am:'盘前早报',pm:'盘后复盘',portfolio:'持仓诊断',debate:'多角色分析'}
const roles=['技术分析师','公告分析师','多方','空方','风控复核']
let studyStock=''
function initResearch(){
  state.research={sent:{},reports:[],...state.research}
}
function profileKey(){return JSON.stringify([ai.provider,ai.model,ai.catalog[ai.provider]?.address||''])}
function researchTick(now){
  if(archive.testing||!ai.ready||ai.pending||$('#shade').className)return
  const key=Research.due(now,state.research,profileKey())
  if(key)startResearch(key,true)
}
function researchHeader(){
  const job=ai.pending
  return '<div class="spread mb"><span class="dim modelLabel">'+esc(aiLabel())+'</span><button class="link" onclick="apiSettings()">模型设置 ›</button></div>'+
    (job?.scope==='research'?'<div class="card pad mb spread"><span>'+esc(job.title)+' · '+(job.stage||'准备数据')+'</span><button class="link" onclick="stopStudy()">停止</button></div>':job?'<p>模型忙，请稍后再试。</p>':'')
}
function studyButton(key,disabled=false){
  return '<button class="primary wide big mt" onclick="confirmStudy(\''+key+'\')" '+(ai.pending||disabled?'disabled':'')+'>'+(ai.ready?'生成'+reportTitles[key]:'配置 AI 服务')+'</button>'
}
function briefPage(){
  const s=state.research
  return researchHeader()+['am','pm'].map((key,i)=>{
    const item=s.reports.find(r=>r.key===key)
    const enabled=s[key]&&s.profile===profileKey()
    return '<div class="card pad mb brief '+key+'"><div class="spread"><h3>'+reportTitles[key]+'</h3><span class="tag">'+(enabled?'工作日 '+s[key]:'手动')+'</span></div><p>'+
      (i?'对比三大指数、涨停梯队和炸板数量，整理下一交易日的观察条件。':'回看前一交易日的市场强弱，梳理自选股公告与开盘观察点。')+'</p>'+
      (item?reportLink(item):'')+studyButton(key)+'</div>'
  }).join('')+'<button class="wide alt big" onclick="scheduleStudy()">定时生成设置</button><p class="hint">以北京时间为准。15:10 前复盘使用上个收盘日。自动生成只在小盘友运行、监控开启时执行。</p>'
}
function scheduleStudy(){
  if(!ai.ready)return apiSettings()
  const s=state.research
  modal('定时生成',`<form id="scheduleForm"><p>工作日按北京时间运行，每种报告每天最多自动请求一次。周中节假日也可能生成早报，复盘仅在当天收盘数据可用时生成。</p>
  ${['am','pm'].map((k,i)=>`<div class="line"><label><input type="checkbox" id="${k}On" ${s[k]?'checked':''}>${reportTitles[k]}</label><i></i><input type="time" required id="${k}Time" min="${i?'15:10':'00:00'}" max="${i?'23:58':'09:29'}" value="${s[k]||(i?'15:30':'08:30')}"></div>`).join('')}
  <p class="hint">将向 ${esc(aiLabel())} 发送指数、涨停统计和前 5 只自选的代码、名称及公告标题，可能计费。模型变更后需重新保存。早报补到 09:30 前，复盘补到当日 23:59 前。</p>
  <button class="primary wide big mt">保存定时设置</button></form>`)
  $('#scheduleForm').onsubmit=e=>{
    e.preventDefault()
    for(const k of ['am','pm'])s[k]=$('#'+k+'On').checked?$('#'+k+'Time').value:''
    s.profile=profileKey();save();dismiss()
  }
}
function diagnosticRows(){
  return Research.weights(Object.entries(state.holdings).map(([id,p])=>({qty:p.qty,q:failed.has(id)?null:points(id).at(-1)})))
}
function diagnosisPage(){
  const rows=diagnosticRows()
  if(!rows.length)return researchHeader()+empty(Object.keys(state.holdings).length?'需要所有持仓的同日报价，请刷新行情':'先录入持仓，再查看组合集中度','查看持仓','go(5)')
  const top=rows.length<=3?100:Math.min(100,rows.slice(0,3).reduce((n,p)=>n+p.权重百分比,0))
  const portfolio=ledgerSummary()
  return researchHeader()+`<div class="portfolioSummary mb"><div class="spread"><b>${rows.length<3?'最大持仓':'前三大持仓'}占比</b><small>${rows[0].日期} · 本机计算</small></div>
    <h2>${fmt(rows.length<3?rows[0].权重百分比:top)}%</h2><div class="weights">${rows.map(p=>'<i style="flex:'+p.权重百分比+'"></i>').join('')}</div>
    <p>共 ${rows.length} 只，最大单一持仓为 ${esc(rows[0].名称)}，占 ${fmt(rows[0].权重百分比)}%。</p>
    <div class="spread"><small>当日参考盈亏　${signedCash(portfolio.referenceDaily)}</small><small>浮动盈亏　${signedCash(portfolio.openProfit)}</small></div></div>
    <div class="card pad"><div class="spread"><h3>市值分布</h3><small>不含现金</small></div>
    <table><thead><tr><th>股票</th><th>权重</th><th>涨跌幅</th><th>相对 MA20</th></tr></thead><tbody>${rows.map(p=>'<tr><td>'+esc(p.名称)+'</td><td>'+fmt(p.权重百分比)+'%</td><td class="'+tone(p.涨跌幅百分比)+'">'+pct(p.涨跌幅百分比)+'</td><td>'+(+p.MA20?pct(100*(p.现价/p.MA20-1)):'—')+'</td></tr>').join('')}</tbody></table>
    ${studyButton('portfolio')}<p class="hint">诊断仅发送占比与行情摘要。股数、成本和盈亏金额留在本机。</p></div>`
}
function debatePage(){
  const ids=tracked()
  if(!ids.length)return empty('添加一只股票开始研究','添加自选','addStock()')
  if(!ids.includes(studyStock))studyStock=ids.includes(selected)?selected:ids[0]
  const q=quotes[studyStock]
  return researchHeader()+`<div class="card pad">
  <select class="wide" onchange="studyStock=this.value;render()">${ids.map(id=>'<option value="'+id+'" '+(id===studyStock?'selected':'')+'>'+name(id)+' · '+idText(id)+'</option>').join('')}</select>
  <p>${q?esc(q.date+' '+q.time)+'　'+fmt(q.price)+'　'+pct(q.pct):'等待行情'}</p>
  ${roles.map((r,i)=>'<div class="line"><span class="tag">0'+(i+1)+'</span><b>'+r+'</b><i></i><small>'+['日线与动量','公告时间与信息缺口','支持走强的证据','反证与风险','分歧与验证条件'][i]+'</small></div>').join('')}
  ${studyButton('debate',!q||failed.has(studyStock))}<p class="hint">同一模型分五轮分析，每轮单独请求。多空双方分别阅读前两轮资料，最后由风控汇总。</p></div>`
}
function reportLink(item){
  return '<button class="studyLink" onclick="openStudy('+item.created+')"><span>'+esc(item.title)+'</span><small>'+item.date.slice(5)+' '+item.time.slice(0,5)+' ›</small></button>'
}
function reportPage(){
  const s=state.research
  return researchHeader()+'<button class="wide alt big mb" onclick="allStockReports()">全部个股分析历史 ›</button><div class="spread mb"><h3>投研报告</h3><small>本机保留最近 60 份</small></div>'+
    (s.reports.map(r=>'<div class="card pad mb">'+reportLink(r)+'<small>'+esc(r.model)+' · '+(r.auto?'定时':'手动')+(r.failed?' · 未完成':'')+'</small></div>').join('')||empty('还没有投研报告','查看早报与复盘','go(10)'))
}
function studySources(d){
  if(!d)return ''
  const lines=[]
  for(const row of d.指数||[])lines.push(row.指数+' · '+row.来源+'　'+fmt(row.收盘)+'　'+pct(row.涨跌幅百分比))
  if(d.市场){
    lines.push(['涨停','炸板','连板'].map(k=>k+' '+(d.市场[k]??'缺失')).join('　'))
    lines.push(d.市场.行业涨停数.map(([industry,n])=>industry+' '+n).join(' · '))
  }
  for(const row of d.组合||[])lines.push(row.名称+'　'+fmt(row.权重百分比)+'%　'+row.日期+' '+row.时间)
  if(d.行情)lines.push(d.行情.证券+'　'+d.行情.北京时间+'　'+fmt(d.行情.最新价))
  for(const row of d.自选||[d]){
    if(!('公告标题' in row))continue
    const label=row.名称||row.代码||'公告'
    if(!row.公告标题?.length)lines.push(label+(row.公告标题===null?' · 公告获取失败':' · 未获取到近期公告'))
    else for(const x of row.公告标题)lines.push(label+' '+x.发布时间+' '+x.标题)
  }
  return lines.join('\n')
}
function openStudy(created){
  const r=state.research.reports.find(x=>x.created===created)
  if(!r)return
  modal(esc(r.title),'<small>'+esc(r.date+' '+r.time+' · '+r.model)+'</small><div class="reportBody selectable">'+esc(r.text)+'</div>'+(r.sources?'<details class="notices"><summary>核对本次数据</summary><div class="aibody selectable">'+esc(r.sources)+'</div></details>':'')+'<p class="hint">模型解读可能出错，请核对原始数据。</p><button class="danger" id="deleteStudy">删除本份报告</button>')
  $('#deleteStudy').onclick=()=>confirmBox('移除这份投研报告？',()=>{state.research.reports=state.research.reports.filter(x=>x!==r)})
  $('article').scrollTop=0
}
function confirmStudy(key){
  if(!ai.ready)return apiSettings()
  if(ai.pending)return toast('请等待当前分析结束')
  const info=key==='portfolio'?'全部持仓名称、代码、市值占比和行情指标，不含成本及数量':
    key==='debate'?name(studyStock)+' 的行情、日内量价、分钟指标、最多 30 根日 K、公告标题与各轮观点':
    '三大指数、涨停及炸板统计、前 5 只自选股的名称、代码和近期公告标题'
  modal(reportTitles[key],'<p>本次将向 '+esc(aiLabel())+' 发送'+info+'。</p><p class="hint">共 '+(key==='debate'?5:1)+' 次模型请求，可能计费。结果保存在本机。</p><button class="primary wide big mt" id="confirmStudy">确认发送</button>')
  $('#confirmStudy').onclick=()=>{dismiss();startResearch(key)}
}
async function studyNotices(id,t){
  const from=new Date(Date.parse(t.date+'T00:00:00Z')-6*86400000).toISOString().slice(0,10)
  const code=id.slice(2)
  return BoardAI.notices(await ask('notices',[code,from,t.date]),code,from,t.date+' '+t.time)
}
async function briefData(key,t,auto){
  const cutoff=key==='pm'&&t.time>='15:10'?t.date:new Date(Date.parse(t.date+'T00:00:00Z')-86400000).toISOString().slice(0,10)
  const market=await Promise.all(indices.map(async(id,i)=>{
    const q=Research.closed(await dailyData(id),cutoff)
    if(q&&(!auto||key!=='pm'||q.日期===t.date))return {指数:names[i],来源:'日线',...q}
    const sessions=MarketData.sessions(await ask('minutes',[id]),{id,date:t.date,time:t.time})
    const fallback=Research.minuteClose(sessions,cutoff)
    return fallback&&{指数:names[i],来源:'15:00 分时',...fallback}
  }))
  const day=market[0]?.日期
  if(!day||auto&&key==='pm'&&day!==t.date)throw Error('缺少对应收盘数据，未发送模型请求。')
  const [pool,broken,stocks]=await Promise.all([poolFor(day),poolFor(day,true),
    Promise.all(watchOrder().slice(0,5).map(async id=>({代码:id,名称:quotes[id]?.name||state.names[id],公告标题:await studyNotices(id,t)})))])
  return {收盘日:day,指数:market.filter(a=>a?.日期===day),市场:Research.breadth(pool,broken),自选:stocks,公告截至:t.date+' '+t.time}
}
async function startResearch(key,auto=false){
  if(!ai.ready||ai.pending)return
  const t=E.clock(),s=state.research
  if(auto){s.sent[key]=t.date;save()}
  const id=studyStock
  const job={scope:'research',title:reportTitles[key]+(key==='debate'?' · '+(quotes[id]?.name||id):''),auto,
    key,profile:profileKey(),model:aiLabel(),date:t.date,time:t.time,answers:[]}
  ai.pending=job;render()
  try{
    if(key==='portfolio'){
      const rows=diagnosticRows()
      if(!rows.length)throw Error('持仓报价不完整，请刷新。')
      job.data={组合:rows}
    }else if(key==='debate'){
      const stock=snapshot(points(id),E.live(quotes[id]))
      if(!stock||failed.has(id)||stock.日线.length<6)throw Error('日线不足，请刷新行情。')
      const q=quotes[id]
      const [notices]=await Promise.all([studyNotices(id,t),loadDayContext(id)])
      job.data={行情:stock,日内分析:dayContext(id,q),公告标题:notices}
    }else job.data=await briefData(key,t,auto)
    if(ai.pending!==job)return
    if(auto&&(!state.on||!s[key]||job.profile!==s.profile||E.clock().date!==t.date||key==='am'&&E.clock().time>='09:30'))throw Error('定时任务已暂停或过期。')
    nextStudy(job)
  }catch(err){if(ai.pending===job)finishResearch(job,false,err.message)}
}
function nextStudy(job){
  const n=job.answers.length,multi=job.key==='debate'
  job.stage=multi?roles[n]+' '+(n+1)+'/5':'等待模型'
  job.token=++seq
  const input={任务:reportTitles[job.key],角色:multi?roles[n]:undefined,快照:job.data,
    此前观点:multi?job.answers.slice(0,n===3?2:n).map((a,i)=>[roles[i],a.slice(0,950)]):undefined}
  if(!ai.ready||profileKey()!==job.profile)return finishResearch(job,false,'模型配置已变更，请重新生成。')
  if(new TextEncoder().encode(JSON.stringify(input)).length>=24000)return finishResearch(job,false,'摘要过长，未发送本轮请求。')
  ai.pending=job;render();sendModelRequest(job,input)
}
function stopStudy(){
  if(ai.pending?.scope!=='research')return
  const item=ai.pending
  ai.pending=null;send('cancelAI')
  finishResearch(item,false,'已停止等待，已发送的请求仍可能计费。')
}
function finishResearch(job,ok,text){
  ai.pending=null
  if(ok){
    job.answers.push(text)
    if(job.key==='debate'&&job.answers.length<roles.length)return nextStudy(job)
  }
  const {title,model,auto,key,date,time}=job
  const body=job.answers.map((a,i)=>(key==='debate'?'【'+roles[i]+'】\n':'')+a).join('\n\n')
  const report={created:Date.now(),title,model,auto,key,date,time,failed:!ok,sources:studySources(job.data),
    text:(job.data?.收盘日?'收盘日 '+job.data.收盘日+'\n\n':'')+body+(ok?'':'\n'+text)}
  const s=state.research
  s.reports=[report,...s.reports].slice(0,60)
  save();render()
  if(!auto&&tab>=10&&tab<=13&&!$('#shade').className)openStudy(report.created)
  else if(auto&&state.on)say(title+(ok?'已生成':'未完成')+'\n投研 → 报告',8000)
  else toast(title+(ok?'已生成':'未完成')+' · 查看投研报告')
}
