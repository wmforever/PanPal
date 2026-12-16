'use strict'
const BoardAI=(()=>{
  const groups=['连板','首板','炸板']
  const round=x=>Number.isFinite(x)?Number(x.toFixed(3)):null
  function rows(v,mode){
    if(mode===2)return v.opened
    return v.ranked.filter(p=>mode===0?p.boards>=2:p.boards===1)
  }
  function sample(v,mode,clock){
    const pool=mode===2?v.broken:v.pool
    if(!pool)return null
    const candidates=rows(v,mode).slice(0,5)
    if(!candidates.length)return null
    const cutoff=v.day+' '+(pool.partial?clock:'15:00:00')
    const counts=new Map()
    for(const p of v.ranked)counts.set(p.sector,(counts.get(p.sector)||0)+1)
    return {
      截止北京时间:cutoff,类型:pool.partial?'盘中快照，可能变化':'收盘快照',分组:groups[mode],
      排序:mode===2?'按涨跌幅降序，已开板且当前不在涨停池':'本地六项规则分降序，满分100，分数不是概率',
      样本完整性:v.pool.complete&&v.broken?.complete?'来源返回完整':'部分数据缺失或重复，统计有局限',
      涨停数:v.ranked.length,连板数:rows(v,0).length,炸板数:v.broken?v.opened.length:null,
      行业涨停数前五:[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([行业,只数])=>({行业,只数})),
      上一交易日至当日晋级:v.stages.map(g=>({昨日板数:g.stage,上日样本:g.n,晋级只数:g.hits})),
      本组总数:rows(v,mode).length,
      候选:candidates.map(p=>({
        名称:p.name,代码:p.code,行业:p.sector,当日连板数:p.boards,价格:p.price,涨跌幅百分比:round(p.change),
        首封:p.first,末封:p.last,开板次数:p.opens,换手率百分比:round(p.turnover),
        封单占流通市值百分比:round(p.ratio),成交额万元:round(p.amount==null?null:p.amount/10000),
        规则分:p.score??null,各项得分:p.parts?.map(([项目,得分,满分])=>({项目,得分,满分}))
      }))
    }
  }
  function notices(raw,code,start,cutoff){
    let list
    try{list=JSON.parse(raw).data.list}catch{return null}
    if(!Array.isArray(list))return null
    const seen=new Set(),items=[]
    for(const r of list){
      if(!r?.codes?.some?.(c=>c.stock_code===code)||typeof r.title!=='string')continue
      const time=String(r.display_time||'').slice(0,19)
      if(!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(time)||time<start||time>cutoff||seen.has(r.title))continue
      seen.add(r.title)
      items.push({发布时间:time,标题:r.title.slice(0,120)})
    }
    return items.sort((a,b)=>b.发布时间.localeCompare(a.发布时间)).slice(0,2)
  }
  return {groups,sample,rows,notices}
})()
if(typeof module!=='undefined')module.exports=BoardAI

const boardReports=new Map()
function reportKey(day,mode){
  return [ai.provider,ai.model,day,mode].join('|')
}
function boardAction(v,mode){
  const key=reportKey(v.day,mode),res=boardReports.get(key)
  const waiting=ai.pending?.key===key
  const n=Math.min(5,BoardAI.rows(v,mode).length)
  const text=waiting?'查看进度':res?.ok?'查看 AI 推演':res?'查看失败原因':n?'AI 推演 · '+n+' 只':'AI 推演'
  return `<button id="boardAI" class="boardAI" onclick="openBoardAI()" ${!ai.ready||(!res&&!waiting&&(!n||review.busy||review.message))?'disabled':''}>✦ ${text}</button>`
}
function openBoardAI(){
  const v=review.view,mode=review.mode
  if(!v)return
  const key=reportKey(v.day,mode)
  const res=boardReports.get(key),pending=ai.pending?.key===key?ai.pending:null
  if(pending||res){showBoardReport(pending||res);return}
  if(!ai.ready)return
  startBoardAI()
}
function showBoardReport(item){
  const {key,day,group,tick,model,provider,names,ok,text,bulletins}=item
  const working=ai.pending?.key===key
  const same=review.view&&key===reportKey(review.day,review.mode)
  const old=same&&item.partial&&item.ts!==review.view.pool.ts
  const information=bulletins?.map(p=>`<div class="notice"><b>${esc(p.名称)}</b>${p.公告标题?.length?p.公告标题.map(a=>'<p>'+esc(a.发布时间.slice(5,16))+'　'+esc(a.标题)+'</p>').join(''):'<p>'+(p.公告标题===null?'获取失败':'未获取到符合时间的公告')+'</p>'}</div>`).join('')
  modal('AI 推演 · '+group,`<div id="boardReport">
    <div class="spread"><span class="tag">${day} · ${item.partial?'盘中 '+tick:'收盘'}</span><small class="reportModel">${esc(providers[provider][0])} / ${esc(model)}</small></div>
    <p class="reportNames">${names.map(esc).join('、')}</p>
    ${item.picks&&ok?callSummary(item):''}
    ${old?'<small class="gold">行情已有更新，以下仍为上次分析的快照。</small>':''}
    ${working?`<div class="working"><span class="spin">${icon('refresh')}</span>${bulletins?'正在等待模型回答…':'正在核对公告发布时间…'}</div>
      <button class="alt wide big" onclick="stopBoardAI()">停止等待</button>`:
    `<div class="aibody selectable reportBody ${ok?'':'danger'}">${esc(text)}</div>
    ${ok&&information?'<details class="notices"><summary>查看送入模型的公告标题</summary>'+information+'</details>':''}
    <div class="row mt">${same?'<button class="primary wide big" onclick="startBoardAI()">'+(ok?'按最新快照重算':'重新请求')+'</button>':''}</div>`}
    <p class="hint">依据所选日行情和近 7 日公告标题。未读取公告正文或新闻。分析可能有误，规则分与模型回答分别展示。</p>
  </div>`)
  $('#boardReport').dataset.key=key
  $('article').scrollTop=0
}
async function startBoardAI(){
  if(ai.pending){toast('已有分析进行中，请稍候');return}
  if(!ai.ready)return
  const v=review.view,mode=review.mode
  if(!v||review.message||review.busy||v.day!==review.day){toast('请先刷新涨停池');return}
  const pool=mode===2?v.broken:v.pool
  if(!pool||pool.partial&&Date.now()-pool.ts>180000){toast('快照已过期，请刷新后再试');return}
  const tick=E.clock(pool.ts).time,input=BoardAI.sample(v,mode,tick)
  if(!input){toast('当前分组没有可分析的股票');return}
  const token=++seq,key=reportKey(v.day,mode)
  const item={scope:'review',token,key,group:BoardAI.groups[mode],day:v.day,tick,ts:v.pool.ts,partial:pool.partial,
    model:ai.model,provider:ai.provider,names:input.候选.map(p=>p.名称)}
  item.picks=pickSnapshot(BoardAI.rows(v,mode))
  item.mode=mode
  item.source='ai'
  item.incomplete=!pool.complete
  ai.pending=item
  boardReports.delete(key)
  render();showBoardReport(item)
  const start=new Date(Date.parse(v.day+'T00:00:00Z')-6*86400000).toISOString().slice(0,10)
  await Promise.all(input.候选.map(async p=>{
    const raw=await ask('notices',[p.代码,start,v.day])
    p.公告标题=BoardAI.notices(raw,p.代码,start,input.截止北京时间)
  }))
  if(ai.pending?.token!==token)return
  item.bulletins=input.候选.map(({名称,公告标题})=>({名称,公告标题}))
  if($('#boardReport')?.dataset.key===key)showBoardReport(item)
  sendModelRequest(item,input)
}
function stopBoardAI(){
  const item=ai.pending
  if(item?.scope!=='review')return
  ai.pending=null;send('cancelAI')
  if($('#boardReport'))dismiss()
  render()
  toast('已停止，已发出的请求仍可能计费')
}
function finishBoardAI(item,ok,text){
  const result={...item,ok,text}
  if(ok)archiveReport(result)
  boardReports.set(item.key,result)
  if(tab===4||isArchive())render()
  if($('#boardReport')?.dataset.key===item.key)showBoardReport(result)
  else toast(item.group+'推演'+(ok?'已完成':'未完成'))
}
async function launchReview(){
  await loadReview(true)
  if(!review.view||review.message){send('log',{text:'Review: market unavailable'});return}
  if(review.view.day!==E.clock().date||ai.provider!=='openai'||!ai.ready){send('log',{text:'Review: unavailable provider or date'});return}
  review.mode=review.view.ranked.some(p=>p.boards>=2)?0:1
  go(4)
  await startBoardAI()
}
