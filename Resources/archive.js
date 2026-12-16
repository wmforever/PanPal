'use strict'
const archive={rows:[],testing:false,invalid:false,failed:false,busy:false,retry:0,stamp:'',count:12,status:''}
function initArchive(raw,testing){
  archive.testing=testing
  try{
    const rows=JSON.parse(raw)
    if(!Array.isArray(rows)||!rows.every(r=>r&&['ai','rules'].includes(r.source)&&/^\d{4}-\d\d-\d\d$/.test(r.day)&&
      [0,1,2].includes(r.mode)&&Array.isArray(r.picks)&&r.picks.every(p=>/^(sh|sz|bj)\d{6}$/.test(p?.id))&&
      (r.source==='rules'||(typeof r.text==='string'&&Array.isArray(r.names)&&Object.hasOwn(providers,r.provider)))))throw Error()
    archive.rows=rows
    restoreReports()
  }catch{archive.invalid=true;toast('推演历史读取失败，已保护原文件')}
}
function restoreReports(){
  for(const r of archive.rows){
    if(r.source==='ai'&&r.provider===ai.provider&&r.model===ai.model)boardReports.set(r.key,r)
  }
}
function archiveError(){
  archive.failed=true;toast('推演历史写入失败，请检查本机存储空间')
  if(isArchive())render()
}
function saveArchive(){
  if(archive.invalid){toast('历史文件读取失败，新报告仅本次有效');return}
  archive.failed=false
  send('saveArchive',{reports:JSON.stringify(archive.rows)})
}
function pickSnapshot(rows){
  return rows.slice(0,5).map(({id,name,boards,price,score})=>({id,name,boards,price,score}))
}
function archiveReport(r){
  const parsed=Stats.splitReport(r.text,r.picks)
  r.text=parsed.text
  for(const p of r.picks)p.call=parsed.calls[p.id]||null
  r.created=Date.now()
  const now=E.clock(r.created)
  r.replay=review.dates.some(d=>d>r.day&&(d<now.date||now.time>='09:15'))||r.day<now.date&&now.open
  archive.rows.push(r)
  saveArchive()
  archive.retry=0
}
function callSummary(r){
  return '<p class="dim">'+r.picks.map(p=>esc(p.name)+' · '+(p.call||'未判断')).join('　')+'</p>'
}
function archiveTick(now){
  if(archive.testing||archive.invalid||archive.busy)return
  const t=E.clock(now),stamp=t.date+(t.time<'15:10'?'am':'pm')
  if(stamp===archive.stamp&&now<archive.retry)return
  archive.stamp=stamp
  syncArchive()
}
const dailyRequests=new Map()
// Share identical in-flight reads between chart, archive and report consumers.
// Invalidate intraday data at the close even if the TTL has not elapsed.
function dailyInfo(id,force=false){
  const t=E.clock(),phase=t.date+(t.time<'09:30'?'pre':t.time<'15:10'?'live':'post')
  const cached=dailyRequests.get(id)
  if(cached?.phase===phase&&(cached.pending||!force&&cached.expires>Date.now()))return cached.promise
  const entry={phase,pending:true}
  entry.promise=ask('history',[id]).then(raw=>{
    const data=JSON.parse(raw).data[id]
    if(!data?.day?.length&&!data?.qfqday?.length)throw Error('missing daily history')
    return data
  }).catch(async err=>{
    if(typeof state==='undefined'||!state.backupDaily)throw err
    const result=MarketData.backupDaily(await ask('dailyBackup',[id]))
    if(!state.backupDaily)throw err
    return result
  }).then(data=>{
    entry.expires=Date.now()+180000
    return data
  }).finally(()=>{
    entry.pending=false
    if(!entry.expires&&dailyRequests.get(id)===entry)dailyRequests.delete(id)
  })
  for(const [key,item] of dailyRequests)if(!item.pending&&item.expires<Date.now())dailyRequests.delete(key)
  dailyRequests.set(id,entry)
  return entry.promise
}
async function dailyData(id){
  try{
    const data=await dailyInfo(id)
    return data.qfqday?.length?data.qfqday:data.day||[]
  }catch{return []}
}
async function syncArchive(backfill=false){
  if(archive.busy||archive.invalid)return
  archive.busy=true
  archive.status='正在核对交易日和收盘价…'
  if(isArchive())render()
  const now=E.clock(),pools=new Map(),series=new Map()
  function pool(day){
    if(!pools.has(day))pools.set(day,poolFor(day))
    return pools.get(day)
  }
  let incomplete=false,changed=false
  try{
    const days=[...new Set((await dailyData('sh000001')).map(r=>r[0]).filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&d<=now.date))].sort()
    if(days.length<2){
      if(review.calendar===now.date&&review.dates.length>=2)days.push(...review.dates.slice().reverse())
      else throw Error('calendar')
    }
    const closed=days.filter(d=>d<now.date||now.time>='15:10')
    for(const day of closed.slice(backfill?-6:-1)){
      if(archive.rows.some(r=>r.source==='rules'&&r.day===day))continue
      const data=await pool(day)
      if(!data?.complete||!data.rows.length||data.partial){
        incomplete=true
        send('log',{text:'Archive: unavailable or incomplete closing pool'})
        continue
      }
      const ranked=Board.rank(data.rows).filter(p=>p.score!=null)
      for(const mode of [0,1]){
        const picks=pickSnapshot(BoardAI.rows({ranked},mode))
        if(!picks.length)continue
        archive.rows.push({day,mode,picks,source:'rules',created:Date.now(),group:BoardAI.groups[mode],partial:false})
        changed=true
      }
    }
    const tasks=[]
    for(const r of archive.rows){
      const next=Stats.nextDate(days,r.day,now)
      if(r.source==='ai'&&!r.replay&&days.some(d=>d>r.day&&r.created>=Date.parse(d+'T09:15:00+08:00'))){
        r.replay=true;changed=true
      }
      if(!next){if(r.day<closed.at(-1))incomplete=true;continue}
      for(const p of r.picks){
        if(p.outcome&&(p.boards===0||p.outcome.continued!=null||p.outcome.eligible===false))continue
        tasks.push(async()=>{
          if(!series.has(p.id))series.set(p.id,dailyData(p.id))
          const [rows,after,before]=await Promise.all([series.get(p.id),p.boards?pool(next):null,p.boards&&r.partial?pool(r.day):null])
          const result=Stats.result(rows,r.day,next,p.id,after,p.call)
          if(!result){incomplete=true;return}
          result.eligible=p.boards>0
          if(r.partial&&p.boards){
            result.eligible=before?.complete&&before.rows.length?before.rows.some(x=>x.id===p.id):null
            if(!result.eligible)result.continued=null
          }
          if(p.boards&&result.eligible!==false&&result.continued==null)incomplete=true
          if(JSON.stringify(p.outcome)!==JSON.stringify(result)){p.outcome=result;changed=true}
        })
      }
    }
    await Promise.all(Array.from({length:Math.min(tasks.length,4)},async()=>{while(tasks.length)await tasks.shift()()}))
    archive.status=incomplete?'部分行情缺失，稍后再试':'已核对至 '+closed.at(-1)
  }catch(err){
    archive.status=err.message==='calendar'?'交易日历暂不可用，等待重试':'行情暂不可用，等待重试'
    incomplete=true
    send('log',{text:'Archive: '+archive.status})
  }
  finally{
    if(changed||archive.failed)saveArchive()
    archive.retry=Date.now()+(incomplete&&!archive.rows.length?300000:incomplete||now.time>='15:10'&&now.time<'16:00'?1800000:6*3600000)
    archive.busy=false
    if(isArchive())render()
  }
}
function isArchive(){return tab===3||tab===9}
function recordPage(page){
  if(archive.invalid)return '<p class="danger">无法读取 reviews.json，已暂停写入以保护原始记录。</p>'
  const aiMode=page==='ai'
  const records=archive.rows.filter(r=>r.source===page).sort((a,b)=>b.day.localeCompare(a.day)||b.created-a.created)
  const stats=Stats.summarize(records)
  const ratio=v=>v.n?(100*v.hits/v.n).toFixed(1)+'%':'—'
  const count=v=>v.hits+' / '+v.n
  const metrics=[
    aiMode?['方向命中率',ratio(stats.accuracy),count(stats.accuracy)]:['回看天数',stats.days+' 天','已核对'],
    ['次日上涨率',ratio(stats.up),count(stats.up)],['连板率',ratio(stats.limit),count(stats.limit)],
    ['平均涨跌幅',pct(stats.avg),'每只等权'],['最大回撤',asRatio(stats.drawdown),'每日等权'],['已核对',stats.n+' 只',stats.pending+' 只待核对']
  ]
  return `<div class="spread mb"><h3>${aiMode?'AI 推演统计':'收盘规则回看'}</h3><i></i>
    <button class="link" onclick="archiveHelp()">口径</button><button class="link" onclick="syncArchive(${!aiMode})" ${archive.busy?'disabled':''}>${archive.busy?'核对中…':aiMode?'补验':'回看近 5 日'}</button></div>
    ${archive.failed?'<p class="danger">历史写入失败，下次补验会重试。</p>':''}
    <div class="portfolioSummary mb"><div class="portfolioGrid metrics">${metrics.map(([title,val,sub])=>`<div><small>${title}</small><b>${val}</b><small>${sub}</small></div>`).join('')}</div></div>
    <small>${archive.status||'次一交易日 15:10 后核对'} · ${aiMode?'历史补做不计入统计':'按规则重建，不计入 AI 统计'}</small>
    <div class="spread section"><h3>${aiMode?'推演报告':'规则快照'}<span class="num">${records.length} 份</span></h3><button class="link" onclick="go(4)">去推演 ›</button></div>
    ${records.slice(0,archive.count).map(r=>`<button class="card pad mb wide archiveItem" onclick="archiveDetail(${archive.rows.indexOf(r)})">
      <div class="spread"><b>${r.day} · ${r.group}</b><span class="tag">${r.replay?'历史补做':r.partial?'盘中 '+r.tick.slice(0,5):'收盘'}</span></div>
      <p>${r.picks.map(p=>esc(p.name)).join('、')}</p>
      <div class="spread"><small>${aiMode?esc(r.model):'本地评分前五'}</small><small>已核对 ${r.picks.filter(p=>p.outcome).length} / ${r.picks.length}　›</small></div></button>`).join('')}
    ${records.length>archive.count?'<button class="alt wide" onclick="archive.count+=12;render()">显示更多</button>':''}`
}
function archiveDetail(i){
  const r=archive.rows[i],when=E.clock(r.created)
  modal(r.day+' · '+r.group,`<div class="dim">${r.source==='ai'?esc(providers[r.provider][0])+' / '+esc(r.model):'收盘规则回看'} · ${r.partial?'盘中 '+r.tick:'收盘'}</div>
    <p>保存于 ${when.date} ${when.time}${r.replay?' · 历史补做，不计入统计':''}${r.incomplete?' · 原始池不完整':''}</p>
    ${r.picks.map(p=>{
      const v=p.outcome
      const status=v?.hit==null?'':v.hit?' · 命中':' · 未命中'
      const limit=!p.boards?'':v?.eligible===false?' · 当日未封板':v?.continued==null?' · 连板待核':v.continued?' · 连板':' · 未连板'
      return `<div class="line"><div><b>${esc(p.name)}</b> <small>${p.id.slice(2)}${p.score!=null?' · '+p.score+' 分':''}</small><br><small>${p.call|| (r.source==='ai'?'未判断':'规则候选')}${status}${limit}</small></div>
        <i></i><div class="outcome"><b class="${tone(v?.gain)}">${v?pct(v.gain):'待核对'}</b><br><small>${v?v.day+' · '+readable(v.close)+' → '+readable(v.nextClose):'等待两日收盘价'}</small></div></div>`
    }).join('')}
    ${r.text?'<h3 class="mt">推演原文</h3><div class="aibody selectable reportBody">'+esc(r.text)+'</div>':''}`)
  $('article').scrollTop=0
}
function archiveHelp(){
  modal('统计口径',`<p>监控开启后，启动和交易日 15:10 后自动核对。按上证指数日线找下一交易日，优先用前复权收盘价计算涨跌。缺失或停牌不补零。也可手动补验。</p>
    <p>AI 按交易日、分组取最早生成的一份，同股同日只算一次。次一交易日 09:15 起补做的历史报告不计入统计。只对明确上涨或下跌的判断算命中率，平盘不命中。</p>
    <p>次日上涨率和平均涨跌幅覆盖全部已核对候选。连板率只统计当日收盘封板、次日涨停池完整且能核对的样本，炸板组除外。</p>
    <p>最大回撤按每个样本日候选等权平均涨跌幅逐日复合，从历史高点计算最大跌幅。无样本日跳过。仅描述候选表现，不代表持仓或可实现收益。</p>
    <p>规则对照取收盘连板、首板组各前五只，仅用于历史回看，不调用 AI。数据源缺失时可能无法补齐。</p>`)
}
