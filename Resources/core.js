'use strict'
const Engine = (() => {
  const labels = {price:'最新价',pct:'涨跌幅',rsi:'RSI 6',ma5:'MA 5',ma10:'MA 10',ma20:'MA 20',ma60:'MA 60',dif:'MACD',k:'KDJ K',j:'KDJ J',bollUp:'布林上轨',bollDown:'布林下轨'}
  const compare={ma5:'股价',ma10:'股价',ma20:'股价',ma60:'股价',bollUp:'股价',bollDown:'股价',dif:'DIF'}
  const symbols = {ge:'≥',le:'≤',up:'上穿',down:'下穿'}
  function code(input) {
    const s = input.trim().toLowerCase()
    if (/^(sh|sz|bj)\d{6}$/.test(s)) return s
    if (!/^\d{6}$/.test(s)) return null
    if (/^[569]/.test(s) && !s.startsWith('92')) return 'sh'+s
    if (/^(4|8|92)/.test(s)) return 'bj'+s
    return 'sz'+s
  }
  function day(s) { return s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8) }
  function clock(now = Date.now()) {
    const d=new Date(now+8*3600000),iso=d.toISOString(),date=iso.slice(0,10),time=iso.slice(11,19)
    const m=d.getUTCHours()*60+d.getUTCMinutes()
    return {date,time,open:d.getUTCDay()>0&&d.getUTCDay()<6&&((m>=570&&m<=690)||(m>=780&&m<=900))}
  }
  function parse(raw) {
    const result={}
    for (const m of raw.matchAll(/v_((?:sh|sz|bj)\d{6})="([^"]*)"/g)) {
      const a=m[2].split('~'),stamp=a[30]
      if(!/^\d{14}$/.test(stamp)||a[2]!==m[1].slice(2)||!(+a[3]>0&&+a[4]>0)||!a[32]?.trim()||!isFinite(+a[32])||!a[1])continue
      const date=day(stamp),time=stamp.slice(8,10)+':'+stamp.slice(10,12)+':'+stamp.slice(12)
      result[m[1]]={id:m[1],name:a[1],price:+a[3],prev:+a[4],volume:+a[6]||0,pct:+a[32],open:+a[5],lower:+a[48]>0?+a[48]:null,upper:+a[47]>0?+a[47]:null,kind:a[61]||'',high:+a[33],low:+a[34],date,time,ms:Date.parse(date+'T'+time+'+08:00')}
    }
    return result
  }
  function live(q,now=Date.now()) {
    const t=clock(now)
    return !!(q&&t.open&&t.date===q.date&&now-q.ms>=-15000&&now-q.ms<=120000&&
      ((q.time>='09:30'&&q.time<'11:31')||(q.time>='13:00'&&q.time<'15:01')))
  }
  function series(rows,q) {
    const data=rows.filter(a=>Array.isArray(a)&&/^\d{4}-\d\d-\d\d$/.test(a[0])&&a.slice(1,5).length===4&&a.slice(1,5).every(x=>+x>0&&isFinite(+x))&&(!q||a[0]<q.date))
      .map(a=>({date:a[0],open:+a[1],price:+a[2],high:+a[3],low:+a[4]}))
    if(q) data.push({...q})
    return indicators(data)
  }
  function indicators(data){
    let gain=0,loss=0,fast=data[0]?.price,slow=fast,signal=0,k=50,d=50
    data.forEach((p,i)=>{
      for(const n of [5,10,20,60])if(i>=n-1)p['ma'+n]=data.slice(i+1-n,i+1).reduce((s,b)=>s+b.price,0)/n
      fast+=(p.price-fast)*2/13
      slow+=(p.price-slow)*2/27
      const dif=fast-slow
      signal+=(dif-signal)/5
      if(i>=25)Object.assign(p,{dif,dea:signal,hist:2*(dif-signal)})
      if(i>=19){
        const width=2*Math.sqrt(data.slice(i-19,i+1).reduce((s,b)=>s+(b.price-p.ma20)**2,0)/20)
        p.bollUp=p.ma20+width
        p.bollDown=p.ma20-width
      }
      if(i>=8){
        const recent=data.slice(i-8,i+1)
        const hi=Math.max(...recent.map(b=>b.high)),lo=Math.min(...recent.map(b=>b.low))
        if(hi>=p.price&&p.price>=lo&&lo>0){
          const rsv=hi===lo?50:100*(p.price-lo)/(hi-lo)
          k=(2*k+rsv)/3
          d=(2*d+k)/3
          Object.assign(p,{k,d,j:3*k-2*d})
        }
      }
      if(i) {
        const diff=p.price-data[i-1].price
        if(p.pct==null)p.pct=+(diff/data[i-1].price*100).toFixed(2)
        gain=(gain*5+Math.max(0,diff))/6
        loss=(loss*5+Math.max(0,-diff))/6
        if(i>=6)p.rsi=gain+loss===0?50:100*(gain/(gain+loss))
      }
    })
    return data
  }
  function test(rule,points,i=points.length-1) {
    const res=rule.parts.map(c=>{
      const p=points[i],prev=points[i-1]
      const diff=o=>c.key==='dif'?o?.dif-o?.dea:compare[c.key]?o?.price-o?.[c.key]:o?.[c.key]-c.value
      const v=+diff(p).toFixed(10),old=+diff(prev).toFixed(10)
      if(!Number.isFinite(v)||(['up','down'].includes(c.op)&&!Number.isFinite(old)))return null
      return {ge:v>=0,le:v<=0,up:old<=0&&v>0,down:old>=0&&v<0}[c.op]
    })
    return res.includes(null)?null:rule.any?res.some(Boolean):res.every(Boolean)
  }
  function describe(c) {
    if(c.key==='dif')return 'MACD · DIF '+symbols[c.op]+' DEA'
    return compare[c.key]?'股价 '+symbols[c.op]+' '+labels[c.key]:
      labels[c.key]+' '+symbols[c.op]+' '+c.value+(c.key==='pct'?'%':'')
  }
  function summary(r) {return r.parts.map(describe).join(r.any?' 或 ':' 且 ')}
  function check(rule,points,now=Date.now()) {
    if(!rule.on||!live(points.at(-1),now))return false
    const hit=test(rule,points)
    if(hit===null)return false
    const date=clock(now).date
    const notify=hit&&(!rule.active||rule.date!==date)&&now-(rule.last||0)>=300000
    rule.active=hit;rule.date=date
    if(notify)rule.last=now
    return notify
  }
  return {labels,compare,symbols,code,clock,parse,live,series,indicators,test,describe,summary,check}
})()
if(typeof module!=='undefined')module.exports=Engine
