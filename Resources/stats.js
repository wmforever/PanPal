'use strict'
const Stats=(()=>{
  function holdingValid(p){
    return Number.isSafeInteger(p.qty)&&p.qty>0&&p.qty<=1e10&&Number.isFinite(p.cost)&&p.cost>=0&&p.cost<=1e7&&
      Number.isSafeInteger(p.added)&&p.added>=0&&p.added<=p.qty&&(!p.added||Number.isFinite(p.entry)&&p.entry>0&&p.entry<=1e7)
  }
  function value(p,q){
    if(!q||!(q.price>0&&q.prev>0)||!holdingValid(p))return null
    const value=p.qty*q.price,cost=p.qty*p.cost,profit=value-cost
    const added=q.date===p.day?p.added:0
    const daily=(q.price-q.prev)*(p.qty-added)+(q.price-(p.entry||0))*added
    return {value,cost,profit,daily,rate:cost?profit*100/cost:null}
  }
  const radarDefaults={on:true,move:true,volume:true,limit:true,minutes:5,pct:2,multiple:3,cooldown:5}
  function observe(q,rows,config){
    const m=+q.time.slice(0,2)*60 + +q.time.slice(3,5)
    const start=m>=780?780:570,end=m>=780?900:690
    const n=config.minutes
    let move=null,multiple=null
    const stamp=p=>+p.time.slice(0,2)*60 + +p.time.slice(3,5)
    const local=new Map(rows.filter(p=>stamp(p)>=start&&stamp(p)<=end).map(p=>[stamp(p),p]))
    const base=local.get(m-n)
    if(base?.price>0&&m<=end)move=100*(q.price/base.price-1)
    // Compare two complete, consecutive windows of cumulative volume.
    const t=m-1,a=local.get(t-2*n),b=local.get(t-n),c=local.get(t)
    if(a&&b&&c&&[a,b,c].every(item=>Number.isFinite(item.total))&&a.total>=0&&b.total>a.total&&c.total>=b.total&&m<=end)multiple=(c.total-b.total)/(b.total-a.total)
    const sealed=q.upper>q.prev&&q.price<=q.upper+0.0001?Math.abs(q.price-q.upper)<0.0001:null
    return {move,multiple,sealed}
  }
  function events(q,obs,cfg,mem,now){
    if(!cfg.on||q.ms<=mem.ms)return []
    const fresh=mem.day!==q.date
    if(fresh){mem.day=q.date;mem.active={};mem.sent={};mem.sealed=null}
    const out=[],n=cfg.minutes
    const check=(key,hit,label,detail)=>{
      if(hit==null)return
      if(hit&&!mem.active[key]&&(mem.sent[key]==null||now-mem.sent[key]>=cfg.cooldown*60000)){
        out.push({key,label,detail})
        mem.sent[key]=now
      }
      mem.active[key]=hit
    }
    if(cfg.move&&obs.move!=null){
      check('up',obs.move+1e-8>=cfg.pct,'急涨',n+' 分钟 +'+obs.move.toFixed(2)+'%')
      check('down',obs.move-1e-8<=-cfg.pct,'急跌',n+' 分钟 '+obs.move.toFixed(2)+'%')
    }
    if(cfg.volume&&obs.multiple!=null)check('vol',obs.multiple>=cfg.multiple,'放量',n+' 分钟量为前段 '+obs.multiple.toFixed(2)+' 倍')
    if(cfg.limit&&obs.sealed!==null){
      check('seal',obs.sealed,mem.sealed===false?'触及涨停':'涨停','报价达到涨停价 '+q.upper)
      check('break',!obs.sealed&&mem.sealed===true,'开板','从涨停价 '+q.upper+' 回落')
      mem.sealed=obs.sealed
    }
    mem.ms=q.ms
    return out
  }
  function splitReport(text,candidates){
    const match=/^\s*方向判断\s*[:：]?\s*(\{[^\n]*\})\s*$/m.exec(text)
    const calls={}
    if(!match)return {text,calls}
    try{
      const raw=JSON.parse(match[1])
      for(const p of candidates)if(['上涨','下跌','观望'].includes(raw[p.id.slice(2)]))calls[p.id]=raw[p.id.slice(2)]
    }catch{}
    return {text:text.replace(match[0],'').trim()||text,calls}
  }
  function nextDate(days,day,now){
    const i=days.indexOf(day),next=days[i+1]
    if(i<0||!next||next>now.date||next===now.date&&now.time<'15:10')return null
    return next
  }
  function result(rows,day,next,id,pool,call){
    if(!Array.isArray(rows))return null
    const p=rows.find(r=>r[0]===day),q=rows.find(r=>r[0]===next)
    if(!(p?.[2]>0&&q?.[2]>0&&Number.isFinite(+p[2])&&Number.isFinite(+q[2])))return null
    const gain=(+q[2]/+p[2]-1)*100
    const hit=['上涨','下跌'].includes(call)?(call==='上涨'?gain>0:gain<0):null
    const match=pool?.rows.find(r=>r.id===id)
    const continued=pool?.complete&&pool.rows.length&&!pool.partial&&(!match||match.boards>0)?!!match&&match.boards>=2:null
    return {day:next,close:+p[2],nextClose:+q[2],gain,hit,continued}
  }
  function summarize(records){
    // Keep the first real-time snapshot per group and day. Count each security once a day.
    const seen=new Set(),unique=new Set(),samples=[],daily=new Map()
    for(const r of [...records].sort((a,b)=>a.created-b.created)){
      if(r.replay)continue
      const key=r.day+r.mode+r.source
      if(seen.has(key))continue
      seen.add(key)
      for(const p of r.picks){
        const sample=r.day+p.id
        if(unique.has(sample))continue
        unique.add(sample)
        if(!p.outcome)continue
        samples.push(p)
        if(!daily.has(r.day))daily.set(r.day,[])
        daily.get(r.day).push(p.outcome.gain)
      }
    }
    const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null
    let equity=1,peak=1,drawdown=0
    for(const day of [...daily.keys()].sort()){
      equity*=1+mean(daily.get(day))/100
      peak=Math.max(peak,equity)
      drawdown=Math.max(drawdown,(1-equity/peak)*100)
    }
    const ratio=(set,pred)=>({hits:set.filter(pred).length,n:set.length})
    return {n:samples.length,days:daily.size,pending:unique.size-samples.length,
      accuracy:ratio(samples.filter(p=>p.outcome.hit!=null),p=>p.outcome.hit),
      up:ratio(samples,p=>p.outcome.gain>0),limit:ratio(samples.filter(p=>p.boards>0&&p.outcome.continued!=null),p=>p.outcome.continued),
      avg:mean(samples.map(p=>p.outcome.gain)),drawdown:daily.size?drawdown:null}
  }
  return {holdingValid,value,radarDefaults,observe,events,splitReport,nextDate,result,summarize}
})()
if(typeof module!=='undefined')module.exports=Stats
