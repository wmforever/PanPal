'use strict'
const MarketData=(()=>{
  function suggestions(raw) {
    const match=raw.match(/v_hint\s*=\s*"([^"]*)"/)
    if(!match)return []
    const seen=new Set(),items=[]
    for(const row of match[1].split('^')){
      const [market,code,label,,type]=row.split('~')
      const id=market+code
      if(!/^(sh|sz|bj)\d{6}$/.test(id)||!label||seen.has(id))continue
      seen.add(id)
      const name=label.replace(/\\u([0-9a-f]{4})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
      items.push({id,name,type})
    }
    return items
  }
  // Minutes since the open excluding the lunch break.
  function slot(hhmm){
    if(!/^\d{4}$/.test(hhmm)||+hhmm.slice(2)>59)return null
    const m=+hhmm.slice(0,2)*60 + +hhmm.slice(2)
    if(m>=570&&m<=690)return m-570
    if(m>=780&&m<=900)return m-660
    return null
  }
  function sessions(raw,q){
    let data
    try{data=JSON.parse(raw).data[q.id].data}catch{return []}
    if(!Array.isArray(data))return []
    const days=new Map()
    for(const source of data){
      if(!/^\d{8}$/.test(source?.date)||!Array.isArray(source.data))continue
      const date=source.date.replace(/^(....)(..)(..)$/,'$1-$2-$3')
      if(date>q.date||days.has(date))continue
      const rows=parseSession(source,{id:q.id,time:date===q.date?q.time:'15:00:00'})
      if(rows.length)days.set(date,{date,prev:+source.prec||null,rows})
    }
    return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-5)
  }
  function minutes(raw,q){
    return sessions(raw,q).find(day=>day.date===q.date)?.rows||[]
  }
  function parseSession(source,q){
    const byTime=new Map()
    for(const line of source.data){
      if(typeof line!=='string')continue
      const [hhmm,price,vol,amount]=line.trim().split(/\s+/)
      const t=slot(hhmm)
      if(t==null||!(+price>0&&Number.isFinite(+price))||hhmm>q.time.replaceAll(':','').slice(0,4))continue
      const avg=+amount/(100*+vol)
      const avgValid=avg>+price*0.5&&avg<+price*1.5&&q.id!=='sh000001'&&!q.id.startsWith('sz399')
      byTime.set(hhmm,{t,time:hhmm.slice(0,2)+':'+hhmm.slice(2),price:+price,avg:avgValid?avg:null,total:vol&&Number.isFinite(+vol)&&+vol>=0?+vol:null})
    }
    let last=0
    return Array.from(byTime.values()).sort((a,b)=>a.time.localeCompare(b.time)).map(p=>{
      const volume=p.total==null||last==null?null:Math.max(0,p.total-last);last=p.total
      return {...p,volume}
    })
  }
  function attach(rows,q){
    if(!rows.length)return []
    const hhmm=q.time.slice(0,5),t=slot(hhmm.replace(':',''))
    if(t===null)return rows
    const a=rows.filter(p=>p.time<=hhmm),end=a.at(-1)
    if(!end)return []
    if(end.time===hhmm)a[a.length-1]={...end,price:q.price}
    else if(t-end.t<=1)a.push({t,time:hhmm,price:q.price,volume:0,avg:null})
    return a
  }
  function candles(rows){
    const unique=new Map()
    for(const r of rows||[]){
      if(!Array.isArray(r))continue
      const stamp=String(r[0])
      if(!/^(?:\d{4}-\d{2}-\d{2}|\d{12})$/.test(stamp))continue
      const [open,price,high,low,volume]=r.slice(1,6).map(Number)
      if(![open,price,high,low].every(v=>Number.isFinite(v)&&v>0)||low>Math.min(open,price)||high<Math.max(open,price))continue
      const date=stamp.replace(/^(....)(..)(..)(..)(..)$/,'$1-$2-$3 $4:$5')
      unique.set(date,{date,open,price,high,low,volume:volume>=0?volume:null})
    }
    return [...unique.values()].sort((a,b)=>a.date.localeCompare(b.date))
  }
  function averages(series){
    return series.map((p,i)=>{
      const item={...p}
      for(const n of [5,10,20,60]){
        if(i>=n-1)item['ma'+n]=series.slice(i+1-n,i+1).reduce((sum,r)=>sum+r.price,0)/n
      }
      return item
    })
  }
  function backupDaily(raw){
    const data=JSON.parse(raw)
    if(!Array.isArray(data))throw Error('日线格式错误')
    const rows=candles(data.filter(Boolean).map(r=>[r.day,r.open,r.close,r.high,r.low,+r.volume/100]))
    if(!rows.length)throw Error('日线为空')
    return {backup:true,day:rows.map(p=>[p.date,p.open,p.price,p.high,p.low,p.volume])}
  }
  function aggregate(data,mode){
    const groups=new Map()
    for(const p of data){
      const d=new Date(p.date+'T00:00:00Z')
      d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7)
      const key=mode==='month'?p.date.slice(0,7):d.toISOString().slice(0,10)
      const row=groups.get(key)
      if(!row)groups.set(key,{date:p.date,open:p.open,high:p.high,low:p.low,price:p.price,volume:p.volume})
      else{
        row.date=p.date;row.high=Math.max(row.high,p.high);row.low=Math.min(row.low,p.low)
        row.price=p.price;row.volume=row.volume==null||p.volume==null?null:row.volume+p.volume
      }
    }
    // The leading period can start part way through the week or month.
    return averages([...groups.values()].slice(1))
  }
  return {suggestions,slot,minutes,attach,sessions,candles,averages,backupDaily,aggregate}
})()
if(typeof module!=='undefined')module.exports=MarketData
