'use strict'
const minutesCache=new Map()
let chartMode='minute'
async function fetchMinutes(id,force=false){
  const q=quotes[id],cached=minutesCache.get(id)
  if(!q)return
  const minute=q.date+' '+q.time.slice(0,5)
  if(!force&&cached?.minute===minute&&cached.rows.length)return
  const raw=await ask('minutes',[id])
  if(!tracked().includes(id)||quotes[id]?.date!==q.date)return
  const sessions=MarketData.sessions(raw,q)
  const rows=sessions.find(d=>d.date===q.date)?.rows||[]
  if(rows.length)minutesCache.set(id,{rows,sessions,minute,date:q.date})
  else if(!cached||cached.date!==q.date)minutesCache.set(id,{rows:[],minute,date:q.date})
}
async function refreshMinutes(ids,force){
  const queue=[...ids]
  await Promise.all(Array.from({length:Math.min(4,queue.length)},async()=>{
    while(queue.length)await fetchMinutes(queue.shift(),force)
  }))
  render()
}
function intraday(id){
  const cache=minutesCache.get(id),q=quotes[id]
  return q&&cache?.date===q.date?MarketData.attach(cache.rows,q):[]
}
function spark(id){
  const q=quotes[id],a=intraday(id)
  if(!a.length)return '<span class="spark dim">—</span>'
  const mid=q.prev,range=Math.max(.001,...a.map(p=>Math.abs(p.price-mid)))
  const x=p=>2+74*p.t/Math.max(1,a.at(-1).t),y=p=>15-13*(p.price-mid)/range
  const pts=a.map(p=>x(p).toFixed(1)+','+y(p).toFixed(1)).join(' ')
  return '<svg class="spark '+tone(q.pct)+'" viewBox="0 0 78 30"><path d="M0 15H78" stroke="#697182" stroke-dasharray="3 2"/><polyline points="'+pts+'" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><circle cx="'+x(a.at(-1))+'" cy="'+y(a.at(-1))+'" fill="currentColor" r="1.8"/></svg>'
}
function readable(v){return Number.isFinite(v)?v.toFixed(Math.abs(v*100-Math.round(v*100))>0.000001?3:2):'—'}
function minuteChart(q){
  const a=intraday(q.id)
  if(!a.length)return '<p class="noMinutes">'+(minutesCache.has(q.id)?'该报价日暂时没有可用分时数据':busy?'正在载入分时…':'暂无分时数据，请刷新')+'</p>'
  const ref=q.prev, last=a.at(-1)
  const span=Math.max(.001,ref*.001,q.high>0?Math.abs(q.high-ref):0,q.low>0?Math.abs(q.low-ref):0,...a.flatMap(p=>[Math.abs(p.price-ref),Math.abs((p.avg??ref)-ref)]))
  const places=[ref,...a.map(p=>p.price)].some(v=>Math.abs(v*100-Math.round(v*100))>.00001)?3:2
  const bound=Math.ceil(span*10**places-1e-8)/10**places
  const X=t=>48+270*(t/240),Y=v=>66-57*(v-ref)/bound
  const vMax=Math.max(1,...a.map(p=>p.volume))
  const pts=k=>a.filter(p=>p[k]!=null).map(p=>X(p.t).toFixed(2)+','+Y(p[k]).toFixed(2)).join(' ')
  let grid='',vol=''
  for(const k of [1,.5,0,-.5,-1]){
    const v=ref+bound*k,y=Y(v),c=k>0?'#ff8076':k<0?'#69ddbb':'#b1bbcb'
    grid+='<path d="M48 '+y+'H318" stroke="'+(k===0?'#7a8498':'#373f50')+'" stroke-dasharray="'+(k===0?'4 2':'2 3')+'"/>'
    if(Number.isInteger(k))grid+='<g fill="'+c+'"><text x="44" text-anchor="end" y="'+(y+3)+'">'+v.toFixed(places)+'</text><text x="322" y="'+(y+3)+'">'+pct((v/ref-1)*100)+'</text></g>'
  }
  for(const t of [0,60,120,180,240])grid+='<path d="M'+X(t)+' 9V161" stroke="#343c4d"/>'
  a.forEach((p,i)=>{
    if(!p.volume)return
    const c=p.price>=(a[i-1]?.price??ref)?'#ff8076':'#69ddbb'
    vol+='<path d="M'+X(p.t)+' 161v-'+Math.max(1,29*p.volume/vMax)+'" stroke="'+c+'"/>'
  })
  const late=MarketData.slot(q.time.slice(0,5).replace(':',''))-last.t>1
  const mean=a.some(p=>p.avg!=null)
  const line=pts('price')
  return `<div class="minuteKey"><span id="minuteRead">${pointText(last)}</span><small>${late?'分时延迟':'昨收 '+ref.toFixed(places)}</small></div>
  <svg class="chart intraday" viewBox="0 0 366 180" fill="#9ea9bd" font-size="10" onmousemove="readPoint(event)" onmouseleave="readPoint(null)">
    <defs><linearGradient id="tint" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#79baff" stop-opacity=".23"/><stop offset="1" stop-color="#79baff" stop-opacity=".015"/></linearGradient></defs>
    ${grid}
    <polygon points="${X(a[0].t)},123 ${line} ${X(last.t)},123" fill="url(#tint)"/>
    <polyline points="${line}" fill="none" stroke="#85c1ff" stroke-width="1.55" stroke-linejoin="round"/>
    ${mean?'<polyline points="'+pts('avg')+'" fill="none" stroke="#f8c878" stroke-width="1.3" stroke-linejoin="round"/>':''}
    <circle cx="${X(last.t)}" cy="${Y(last.price)}" fill="#85c1ff" r="2.4"/>
    ${vol}<text x="44" y="150" text-anchor="end">成交量</text>
    <text x="48" y="176" text-anchor="middle">09:30</text><text x="183" y="176" text-anchor="middle">11:30 / 13:00</text><text x="318" y="176" text-anchor="middle">15:00</text>
    <path id="cursor" stroke="#a5b5cc" stroke-dasharray="3 3"/>
  </svg>`
}
function pointText(p){
  return p.time+'　<span style="color:#85c1ff">价格 '+readable(p.price)+'</span>'+(p.avg?'　<span class="gold">均价 '+p.avg.toFixed(3)+'</span>':'')
}
function readPoint(event){
  const a=intraday(selected)
  if(!a.length)return
  const cursor=$('#cursor')
  if(!event){cursor.removeAttribute('d');$('#minuteRead').innerHTML=pointText(a.at(-1));return}
  const r=event.currentTarget.getBoundingClientRect(),t=((event.clientX-r.left)*366/r.width-48)*240/270
  const p=a.reduce((best,p)=>Math.abs(p.t-t)<Math.abs(best.t-t)?p:best)
  $('#minuteRead').innerHTML=pointText(p)
  cursor.setAttribute('d','M'+(48+270*p.t/240)+' 9V161')
}
