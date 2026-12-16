'use strict'
const periods={minute:'分时',five:'五日',daily:'日K',week:'周K',month:'月K'}
const minuteModes=['m1','m5','m15','m30','m60','m120']
const kCache=new Map(), kPending=new Map()
let visibleBars=48,offset=0,chartRows=[],fivePoints=[]
const isMinuteK=mode=>minuteModes.includes(mode)
const remoteK=mode=>isMinuteK(mode)||mode==='week'||mode==='month'
function switchChart(mode){
  if(!periods[mode]&&!isMinuteK(mode))return
  chartMode=mode;offset=0;render()
  if(remoteK(mode))return requestK(selected,mode)
}
async function requestK(id,mode,force=false){
  if(!id||!remoteK(mode))return
  const key=id+mode,old=kCache.get(key)
  if(kPending.has(key))return kPending.get(key)
  if(!force&&old?.rows.length&&old.date===quotes[id]?.date&&Date.now()-old.loaded<12000)return
  const job=(async()=>{
    const raw=await ask(mode,[id])
    try{
      const info=JSON.parse(raw).data[id]
      const adjusted=info['qfq'+mode]?.length>0
      const rows=MarketData.candles(adjusted?info['qfq'+mode]:info[mode])
      if(!rows.length)throw Error()
      kCache.set(key,{rows:MarketData.averages(rows),date:rows.at(-1).date.slice(0,10),adjusted,loaded:Date.now()})
    }catch{
      if(!isMinuteK(mode)&&quotes[id]){
        const q=quotes[id],rows=MarketData.aggregate(currentDaily(q,points(id)),mode)
        if(rows.length){
          kCache.set(key,{rows,date:q.date,adjusted:bars[id]?.adjusted,derived:true,loaded:Date.now()})
          return
        }
      }
      kCache.set(key,{rows:old?.rows||[],date:old?.date,adjusted:old?.adjusted,failed:true})
    }finally{
      kPending.delete(key)
      if(tab===1&&chartMode===mode&&selected===id)render()
    }
  })()
  kPending.set(key,job)
  return job
}
function chartHeader(){
  return '<div class="period">'+Object.entries(periods).map(([key,text])=>
    `<button data-period="${key}" class="${chartMode===key?'selected':''}" onclick="switchChart('${key}')">${text}</button>`).join('')+
    `<select id="minuteMode" aria-label="分钟 K 线" class="${isMinuteK(chartMode)?'selected':''}" onchange="this.blur();switchChart(this.value)"><option value="" disabled ${isMinuteK(chartMode)?'':'selected'}>分钟</option>${minuteModes.map(key=>`<option value="${key}" ${chartMode===key?'selected':''}>${key.slice(1)}分</option>`).join('')}</select></div>`
}
function fiveChart(q){
  const cache=minutesCache.get(q.id)
  if(!cache?.sessions?.length||cache.date!==q.date)return '<p class="noMinutes">暂无五日分时数据</p>'
  const sessions=cache.sessions,ref=sessions[0].prev||sessions[0].rows[0].price
  const w=320/sessions.length
  const sets=sessions.map((d,i)=>(d.date===q.date?intraday(q.id):d.rows).map(p=>({...p,date:d.date,x:42+w*(i+p.t/240)})))
  fivePoints=sets.flat()
  if(!fivePoints.length)return '<p class="noMinutes">暂无五日分时数据</p>'
  const span=Math.max(.001,ref*.001,...fivePoints.map(p=>Math.abs(p.price-ref)),...fivePoints.map(p=>Math.abs((p.avg||ref)-ref)))
  const Y=v=>75-65*(v-ref)/span, maxV=Math.max(1,...fivePoints.map(p=>p.volume))
  const latest=fivePoints.at(-1)
  let svg='<svg class="chart fiveChart" viewBox="0 0 366 201" fill="#9ca9bf" font-size="10" onmousemove="inspectFive(event)" onmouseleave="inspectFive(null)">'
  for(const k of [-1,-.5,0,.5,1]){
    const y=75-65*k
    svg+=`<path d="M42 ${y}H362" stroke="${k===0?'#818d9d':'#394150'}" stroke-dasharray="3 3"/>`
    if(Number.isInteger(k))svg+=`<text x="38" y="${y+3}" text-anchor="end" fill="${k>0?'#ff8076':k<0?'#69ddbb':'#a7b1c1'}">${(ref+k*span).toFixed(ref<10?3:2)}</text>`
  }
  let volumes=['','']
  sets.forEach((a,i)=>{
    if(!a.length)return
    const line=key=>a.filter(p=>p[key]!=null).map(p=>p.x.toFixed(2)+','+Y(p[key]).toFixed(2)).join(' ')
    svg+=`<path d="M${42+i*w} 10V181" stroke="#404859"/><text x="${42+(i+.5)*w}" y="196" text-anchor="middle">${a[0].date.slice(5).replace('-','/')}</text>
      <polyline points="${line('price')}" stroke="#82bdff" stroke-width="1.05" stroke-linejoin="round" fill="none"/>
      <polyline points="${line('avg')}" stroke="#f6be69" stroke-width="1" fill="none"/>`
    // Draw a peak per screen column so short volume spikes remain visible.
    const bins=new Map()
    a.forEach((p,j)=>{
      const x=Math.round(p.x)
      if(p.volume>(bins.get(x)?.volume||0))bins.set(x,{volume:p.volume,up:p.price>=(a[j-1]?.price||sessions[i].prev)})
    })
    for(const [x,p] of bins)volumes[+p.up]+='M'+x+' 181v-'+Math.max(1,Math.round(31*p.volume/maxV))
  })
  svg+=`<path d="${volumes[0]}" stroke="#69ddbb"/><path d="${volumes[1]}" stroke="#ff8076"/>
    <text x="38" y="171" text-anchor="end">成交量</text>
    <circle cx="${latest.x}" cy="${Y(latest.price)}" fill="#85c1ff" r="2"/>
    <path id="fiveCursor" stroke="#acb9d0" stroke-dasharray="3 3"/></svg>`
  return `<div class="minuteKey"><span id="fiveRead">${latest.date.slice(5)}　${pointText(latest)}</span><small>${sets.length} 日</small></div>${svg}`
}
function inspectFive(e){
  if(!fivePoints.length)return
  const svg=$('.fiveChart'),r=svg.getBoundingClientRect()
  const x=e?(e.clientX-r.left)*366/r.width:Infinity
  const p=e?fivePoints.reduce((a,b)=>Math.abs(b.x-x)<Math.abs(a.x-x)?b:a):fivePoints.at(-1)
  $('#fiveRead').innerHTML=p.date.slice(5)+'　'+pointText(p)
  $('#fiveCursor').setAttribute('d',e?'M'+p.x+' 10V181':'')
}
function currentSeries(q,data){
  if(chartMode!=='daily')return kCache.get(q.id+chartMode)?.rows||[]
  return currentDaily(q,data)
}
function currentDaily(q,data){
  const source=bars[q.id]?.rows||[]
  const volume=new Map(source.map(r=>[r[0],+r[5]]))
  return data.map(p=>({...p,volume:p.volume??volume.get(p.date)}))
}
function moveChart(action){
  const count=currentSeries(quotes[selected],points(selected)).length
  if(action==='back')offset+=Math.floor(visibleBars/2)
  if(action==='forward')offset-=Math.floor(visibleBars/2)
  if(action==='more')visibleBars=Math.min(120,visibleBars+12)
  if(action==='less')visibleBars=Math.max(12,visibleBars-12)
  if(action==='latest')offset=0
  offset=Math.min(Math.max(0,count-visibleBars),Math.max(0,offset))
  render()
}
function kText(p){
  const digits=[p.open,p.price,p.high,p.low].some(n=>Math.abs(n*100-Math.round(n*100))>.00001)?3:2
  const f=v=>v>0?v.toFixed(digits):'—'
  const when=p.date.length>10?p.date.slice(5):p.date
  return `<span>${when}</span><span>开 ${f(p.open)}</span><span>高 ${f(p.high)}</span><span>低 ${f(p.low)}</span><span>收 ${f(p.price)}</span>`
}
function kLegend(p){
  return [5,10,20].map((n,i)=>'<span style="color:'+['#ffc775','#ad9aff','#7ebcff'][i]+'">MA'+n+' '+fmt(p['ma'+n])+'</span>').join('')+'<span>量 '+(p.volume==null?'—':p.volume>=10000?(p.volume/10000).toFixed(2)+'万':Math.round(p.volume))+'</span>'
}
function inspectBar(e){
  const r=$('.kChart').getBoundingClientRect(),n=chartRows.length
  const i=e?Math.max(0,Math.min(n-1,Math.floor((e.clientX-r.left)*366/r.width*n/318))):n-1
  const p=chartRows[i]
  if(!p)return
  $('#ohlc').innerHTML=kText(p);$('#means').innerHTML=kLegend(p)
  $('#kCursor').setAttribute('d',e?'M'+(318*(i+.5)/n)+' 8V177':'')
}
function candlesChart(q,data){
  const store=kCache.get(q.id+chartMode),all=currentSeries(q,data)
  if(!all.length)return '<p class="noMinutes">'+(store?.failed?'暂未获取数据，请刷新重试':'加载行情中…')+'</p>'
  offset=Math.max(0,Math.min(offset,all.length-visibleBars))
  const end=all.length-offset
  chartRows=all.slice(Math.max(0,end-visibleBars),end)
  const a=chartRows,last=a.at(-1),N=a.length,dx=318/N
  const vals=a.flatMap(p=>[p.high,p.low,p.price,p.open,p.ma5,p.ma10,p.ma20]).filter(v=>v>0)
  const lo=Math.min(...vals),hi=Math.max(...vals)
  const x=i=>dx*(i+.5),y=v=>hi===lo?70:9+(hi-(v||lo))/(hi-lo)*122
  const maxV=Math.max(1,...a.map(p=>p.volume||0))
  const digits=lo<10?3:2
  let svg='<svg class="chart kChart" viewBox="0 0 366 197" font-size="10" fill="#a0aabc" onmousemove="inspectBar(event)" onmouseleave="inspectBar(null)">'
  for(let i=0;i<=4;i++){
    const v=lo+(hi-lo)*i/4
    if(hi===lo&&i!==2)continue
    svg+=`<path d="M0 ${y(v)}H318" stroke="#383e4a" stroke-dasharray="3 3"/><text x="323" y="${y(v)+3}">${v.toFixed(digits)}</text>`
  }
  a.forEach((p,i)=>{
    if(!(p.open>0&&p.high>0&&p.low>0))return
    const up=p.price>=p.open,c=up?'#ff8076':'#69ddbb',width=Math.max(1,dx*.67)
    const top=Math.min(y(p.price),y(p.open)),height=Math.max(1,Math.abs(y(p.price)-y(p.open)))
    svg+=`<g stroke="${c}"><path d="M${x(i)} ${y(p.high)}V${y(p.low)}"/>
      <rect x="${x(i)-width/2}" y="${top}" width="${width}" height="${height}" fill="${up?'#1e222e':c}"/>
      ${p.volume>0?'<path stroke-width="'+width+'" d="M'+x(i)+' 177v-'+Math.max(1,p.volume*33/maxV)+'"/>':''}</g>`
  })
  for(const [k,col] of [['ma5','#ffc775'],['ma10','#ad9aff'],['ma20','#7ebcff']]){
    const line=a.map((p,i)=>p[k]?x(i)+','+y(p[k]):'').join(' ')
    svg+='<polyline points="'+line+'" stroke="'+col+'" fill="none" stroke-width="1.2"/>'
  }
  const label=p=>p.date.length>10?p.date.slice(5):p.date
  svg+=`<text x="323" y="160">成交量</text><text y="193">${label(a[0])}</text><text x="318" text-anchor="end" y="193">${label(last)}</text><path id="kCursor" stroke="#bac9db" stroke-dasharray="3 3"/></svg>`
  const tag=chartMode==='daily'?bars[q.id]?.adjusted?'前复权':'原始价':isMinuteK(chartMode)?'周期结束时间':store.adjusted?'前复权':'原始价'
  const warn=store?.derived?'日线合成 · '+tag:store?.failed?'刷新失败 · 缓存':store&&store.date!==q.date?'截至 '+store.date:tag
  const tools=[['back','‹',end<=N,'更早'],['forward','›',!offset,'更晚'],['more','−',visibleBars>=120||visibleBars>=all.length,'显示更多 K 线'],['less','+',visibleBars<=12,'放大 K 线'],['latest','最新',!offset,'回到最新']]
  return `<div class="readBar" id="ohlc">${kText(last)}</div><div class="readBar" id="means">${kLegend(last)}</div>
    ${svg}<div class="row kTools"><small>${warn}</small><i></i>${tools.map(([key,caption,off,title])=>`<button class="alt" title="${title}" onclick="moveChart('${key}')" ${off?'disabled':''}>${caption}</button>`).join('')}</div>`
}

function technicalPanel(data){
  const q=data.at(-1)
  function signal(key,up,down){
    const hit=op=>E.test({parts:[{key,op}]},data)
    return hit('up')?up:hit('down')?down:''
  }
  const cross=signal('dif','金叉','死叉')
  const groups=[
    ['MACD',cross|| (q.hist==null?'':q.hist>0?'DIF 在 DEA 上方':q.hist<0?'DIF 在 DEA 下方':'双线持平'),['DIF','DEA','柱值'],['dif','dea','hist']],
    ['KDJ',q.k>=80?'K 超买区':q.k<=20?'K 超卖区':q.k!=null?'K 中性区':'',['K','D','J'],['k','d','j']],
    ['布林带',q.price>q.bollUp?'在上轨上方':q.price<q.bollDown?'在下轨下方':q.ma20?'轨道内':'',['上轨','中轨','下轨'],['bollUp','ma20','bollDown']]
  ]
  const source=bars[q.id]?.backup?'新浪 · 未复权':data.length>1?'腾讯 · '+(bars[q.id]?.adjusted?'前复权':'原始价'):'等待历史日线'
  const help=!busy&&data.length<2&&!state.backupDaily?'<button class="link" onclick="settings()">日线不可用，前往设置查看备用数据源 ›</button>':''
  return help+'<div class="spread section"><h3>日线信号</h3><small>'+source+' · 最多 40 日</small></div>'+groups.map(([label,status,keys,fields],index)=>{
    const rows=data.slice(-40).filter(p=>fields.every(f=>Number.isFinite(p[f])))
    const values=rows.flatMap(p=>fields.map(f=>p[f]))
    const min=Math.min(...values),range=Math.max(...values)-min||1
    const lines=fields.map((f,i)=>'<polyline stroke="'+['#b4f6cb','#f8c878','#b9a4ff'][i]+'" points="'+rows.map((p,n)=>(n*112/(rows.length-1||1))+','+(32-30*(p[f]-min)/range)).join(' ')+'"/>').join('')
    return '<div class="card pad mb"><div class="spread"><h4>'+label+'</h4><span class="dim">'+(status||'数据不足')+'</span></div><div class="spread mt"><div class="techValues">'+fields.map((f,i)=>'<span>'+keys[i]+'<b>'+(Number.isFinite(q[f])?q[f].toFixed(index?2:3):'—')+'</b></span>').join('')+'</div><svg width="114" height="34" viewBox="-1 0 114 34" fill="none" stroke-width="1.4">'+lines+'</svg></div></div>'
  }).join('')+'<small>日线参数 12/26/9 · 9/3/3 · 20/2。盘中信号可能变化。</small>'
}
