'use strict'
const DayStudy=(()=>{
  const engine=typeof module==='undefined'?Engine:require('./core')
  const round=(n,d=3)=>Number.isFinite(n)?+n.toFixed(d):null
  const change=(to,from)=>to>0&&from>0?round(100*(to/from-1)):null
  const minute=t=>+t.slice(0,2)*60+ +t.slice(3,5)
  const session=m=>m>=570&&m<=690?570:m>=780&&m<=900?780:null
  function cutoff(q){
    const m=minute(q.time)
    return m>=900?900:m>=780?m:m>=690?690:m
  }
  function interval(q,rows,n){
    const end=cutoff(q),start=session(end)
    if(start==null||end<start+n)return null
    const limit=start+Math.floor((end-start)/n)*n
    const list=rows.filter(r=>{
      const m=minute(r.date.slice(11)),d=r.date.slice(0,10),s=session(m)
      return r.date.length===16&&s!==null&&m>s&&(m-s)%n===0&&(d<q.date||d===q.date&&m<=limit)
    })
    const last=list.at(-1)
    if(!last||!last.date.startsWith(q.date)||minute(last.date.slice(11))!==limit)return null
    const p=engine.indicators(list.map(r=>({...r}))).at(-1)
    const previous=list.at(-2)
    const adjacent=previous?.date.startsWith(q.date)&&minute(previous.date.slice(11))===limit-n&&limit-n>start
    return {截至:p.date.slice(11),收盘:p.price,本根涨跌百分比:change(p.price,p.open),
      成交量手:p.volume,较前一根量倍数:adjacent&&previous.volume>0&&p.volume!=null?round(p.volume/previous.volume,2):null,
      MA5:round(p.ma5),MA10:round(p.ma10),MA20:round(p.ma20),RSI6:round(p.rsi,2),
      DIF:round(p.dif,4),DEA:round(p.dea,4),MACD柱:round(p.hist,4),K:round(p.k,2),D:round(p.d,2),J:round(p.j,2)}
  }
  function pivots(q,five){
    const lows=[],highs=[]
    const a=five.filter(r=>r.date.startsWith(q.date+' ')&&minute(r.date.slice(11))<=cutoff(q))
    for(let i=1;i<a.length-1;i++){
      const [left,p,right]=a.slice(i-1,i+2)
      const m=minute(p.date.slice(11))
      if(session(m)==null||m%5||minute(left.date.slice(11))!==m-5||minute(right.date.slice(11))!==m+5)continue
      if(p.low<left.low&&p.low<=right.low&&p.low<q.price)lows.push({价:p.low,时间:p.date.slice(11)})
      if(p.high>left.high&&p.high>=right.high&&p.high>q.price)highs.push({价:p.high,时间:p.date.slice(11)})
    }
    return {支撑参考:lows.sort((a,b)=>b.价-a.价)[0]||null,压力参考:highs.sort((a,b)=>a.价-b.价)[0]||null}
  }
  function observe(q,rows,five,fifteen){
    const end=cutoff(q),start=session(end)
    const valid=rows.filter(r=>minute(r.time)<=end&&session(minute(r.time))!==null)
    const last=valid.at(-1)
    const lag=last?end-minute(last.time):null
    const usable=last&&lag<=1&&session(minute(last.time))===start
    const vwap=usable&&last.total>0&&q.kind!=='ZS'?last.avg:null
    const range=q.low>0&&q.high>=q.price&&q.low<=q.price?round(q.high-q.low):null
    const checkpoints=valid.filter(p=>minute(p.time)%15===0||p===last)
    const data={分时抽样列:['时间','价格','均价','累计量手'],分时抽样:checkpoints.map(p=>[p.time,p.price,round(p.avg),p.total]),
      日期:q.date,报价时间:q.time,分时截至:last?.time||null,分时可用:!!usable,
      开盘:q.open||null,最高:q.high||null,最低:q.low||null,高低差元:range,
      振幅百分比:range!=null&&q.prev>0?round(range*100/q.prev):null,相对开盘百分比:change(q.price,q.open),
      VWAP:round(vwap),偏离均价百分比:change(q.price,vwap),累计量手:usable?last.total:null,
      五分钟:interval(q,five,5),十五分钟:interval(q,fifteen,15),...pivots(q,five)}
    const byMinute=new Map(valid.map(p=>[minute(p.time),p]))
    for(const n of [5,15]){
      const m=usable?minute(last.time):0
      const p=byMinute.get(m-n),before=byMinute.get(m-2*n)
      const same=p&&start!==null&&m-n>=start
      const volume=same&&Number.isFinite(p.total)&&Number.isFinite(last.total)&&last.total>=p.total?last.total-p.total:null
      const prevVol=before&&m-2*n>=start&&p&&Number.isFinite(p.total)&&Number.isFinite(before.total)&&p.total>=before.total?p.total-before.total:null
      data['近'+n+'分钟']={涨跌百分比:same?change(last.price,p.price):null,成交量手:volume,
        对前等长时段量倍数:volume!=null&&prevVol>0?round(volume/prevVol,2):null}
    }
    return data
  }

  // Rate inputs are per 10,000. Calculate each charge separately in fen.
  const defaults={qty:1000,commission:2.5,minimum:5,stamp:5,transfer:0.1,gap:0.05,first:'buy'}
  function legFees(amount,sell,{commission,minimum,stamp,transfer}){
    const rate=v=>Math.round(amount*v/10000+1e-8)
    return {commission:Math.max(Math.round(minimum*100),rate(commission)),
      tax:sell?rate(stamp):0,transfer:rate(transfer)}
  }
  function estimate(x){
    const {qty,price,gap,first,commission,minimum,stamp,transfer}=x
    const cents=n=>Math.round(n*100)
    const money=n=>Number.isFinite(n)&&Math.abs(n*100-cents(n))<1e-7
    if(!Number.isSafeInteger(qty)||qty<=0||qty>1e7||!money(price)||price<=0||price>100000||
      !money(gap)||Math.abs(gap)>100000||!['buy','sell'].includes(first)||
      !money(minimum)||minimum<0||minimum>10000||
      ![commission,stamp,transfer].every(v=>Number.isFinite(v)&&v>=0&&v<=100))return null
    const base=cents(price),forward=first==='buy'
    function calc(diff){
      const buy=forward?base:base-diff,sell=forward?base+diff:base
      const left=legFees(buy*qty,false,x),right=legFees(sell*qty,true,x)
      const buyFee=left.commission,sellFee=right.commission
      const tax=right.tax,other=left.transfer+right.transfer
      const total=buyFee+sellFee+tax+other
      return {buy:buy/100,sell:sell/100,buyFee:buyFee/100,sellFee:sellFee/100,tax:tax/100,
        transfer:other/100,total:total/100,gross:diff*qty/100,net:(diff*qty-total)/100}
    }
    const result=calc(cents(gap))
    if(result.buy<=0||result.sell<=0)return null
    let lo=0,hi=forward?10000000:base-1
    if(calc(hi).net<0)return {...result,threshold:null}
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2)
      if(calc(mid).net>=0)hi=mid
      else lo=mid+1
    }
    return {...result,threshold:lo/100}
  }
  function scenario(input){
    const r=estimate(input)
    if(!r)return null
    return {假设顺序:input.first==='buy'?'先买后卖':'先卖后买',假设首笔价:input.price,
      假设卖减买每股价差:input.gap,每股往返成本元:round(r.total/input.qty,5),
      保本最小价差元:r.threshold,假设每股净差元:round(r.net/input.qty,5)}
  }
  return {interval,observe,pivots,defaults,legFees,estimate,scenario}
})()
if(typeof module!=='undefined')module.exports=DayStudy
