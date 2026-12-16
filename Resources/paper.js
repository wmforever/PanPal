'use strict'
// Local paper accounts only. Money is recorded in fen and cost includes entry fees.
const Paper=(()=>{
  const initial=10000000
  const account=()=>({balance:initial,positions:{},fills:[],curve:[],enabled:false,stop:0,take:0})
  const isStock=id=>/^(sh(60|68)|sz(00|30))\d{4}$|^bj(4|8|92)\d{4,5}$/.test(id)&&id.length===8
  function available(p,day){
    return !p||day<p.day?0:p.qty-(p.day===day?p.locked:0)
  }
  function order(a,q,side,qty,reason,live,commit=true){
    if(!live||!q||!Number.isFinite(q.price)||q.price<=0||!(q.volume>0))return {error:'需要交易时段内有成交的最新报价'}
    const {id,price,date,time,name}=q,p=a.positions[id],buy=side==='buy'
    if(!isStock(id)||q.kind==='ZS'||!['buy','sell'].includes(side))return {error:'仅支持沪深京 A 股模拟'}
    if(!Number.isSafeInteger(qty)||qty<=0||qty%100||qty>100000000)return {error:'股数须为 100 的正整数倍，最多 1 亿股'}
    if(buy&&q.upper&&price>=q.upper||!buy&&q.lower&&price<=q.lower)return {error:'涨停不模拟买入，跌停不模拟卖出'}
    if(!buy&&qty>available(p,date))return {error:'可卖股数不足，当日买入次日才可卖出'}
    if(!p&&Object.keys(a.positions).length>=36)return {error:'最多同时模拟持有 36 只'}
    const amount=Math.round(price*qty*100)
    const fee=Math.max(500,Math.round(amount*0.00025))+(buy?0:Math.round(amount*0.0005))
    const delta=(buy?-amount:amount)-fee
    if(a.balance+delta<0)return {error:'可用模拟资金不足'}
    const cost=buy?-delta:Math.round(p.cost*qty/p.qty)
    const fill={id,name,side,price,qty,date,time,fee,delta,reason,profit:buy?null:delta-cost}
    if(!commit)return fill
    a.balance+=delta
    if(buy){
      a.positions[id]={name,qty:(p?.qty||0)+qty,cost:(p?.cost||0)+cost,day:date,
        locked:(p?.day===date?p.locked:0)+qty}
    }else if(qty===p.qty)delete a.positions[id]
    else{p.qty-=qty;p.cost-=cost}
    a.fills.unshift(fill)
    return fill
  }
  function equity(a,quotes){
    let total=a.balance
    const dates=new Set()
    for(const [id,p] of Object.entries(a.positions)){
      const q=quotes[id]
      if(!(q?.price>0))return null
      dates.add(q.date)
      total+=Math.round(q.price*p.qty*100)
    }
    return dates.size>1?null:total
  }
  function mark(a,quotes,date){
    if(!a.fills.length||Object.keys(a.positions).some(id=>quotes[id]?.date!==date))return
    const total=equity(a,quotes)
    if(total===null)return
    if(a.curve.at(-1)?.date===date)a.curve.pop()
    a.curve.push({date,total})
  }
  function stats(a){
    const sales=a.fills.filter(x=>x.side==='sell')
    let peak=initial,drawdown=0
    for(const {total} of a.curve){
      peak=Math.max(peak,total)
      drawdown=Math.max(drawdown,100*(1-total/peak))
    }
    return {drawdown,win:sales.length?100*sales.filter(x=>x.profit>0).length/sales.length:null,
      realized:sales.reduce((s,x)=>s+x.profit,0),fees:a.fills.reduce((s,x)=>s+x.fee,0)}
  }
  function picks(rows,source,prev,today){
    if(!prev||prev>=today)return []
    const cutoff=Date.parse(today+'T09:15:00+08:00')
    const result=new Set(),groups=new Set()
    const eligible=rows.filter(r=>r.source===source&&r.day===prev&&!r.partial&&!r.replay&&!r.incomplete&&
      r.created<cutoff&&r.created>=Date.parse(prev+'T15:05:00+08:00')&&[0,1].includes(r.mode))
    for(const r of eligible.sort((a,b)=>a.created-b.created)){
      if(groups.has(r.mode))continue
      groups.add(r.mode)
      for(const p of r.picks)if(isStock(p.id)&&(source==='rules'||p.call==='上涨'))result.add(p.id)
    }
    return [...result].slice(0,5)
  }
  function scan(a,source,ids,quotes,live){
    if(!a.enabled)return []
    const fills=[]
    for(const [id,p] of Object.entries(a.positions)){
      const q=quotes[id]
      if(!q||!live(q))continue
      const qty=available(p,q.date),gain=100*(q.price*p.qty*100/p.cost-1)
      const exit=a.stop&&gain<=-a.stop?'止损':a.take&&gain>=a.take?'止盈':
        source!=='manual'&&q.time>='14:50'?'次日尾盘':''
      if(qty&&exit){
        const trade=order(a,q,'sell',qty,exit,true)
        if(!trade.error)fills.push(trade)
      }
    }
    if(source!=='manual')for(const id of ids){
      const q=quotes[id]
      if(!q||!live(q)||q.time<'09:35'||q.time>='10:00'||a.positions[id]||
        a.fills.some(f=>f.id===id&&f.date===q.date))continue
      const qty=Math.floor(Math.min(19990,a.balance/100-10)/q.price/100)*100
      if(qty>0){
        const trade=order(a,q,'buy',qty,source==='ai'?'AI 看涨':'规则入选',true)
        if(!trade.error)fills.push(trade)
      }
    }
    return fills
  }
  return {account,initial,isStock,available,order,equity,mark,stats,picks,scan}
})()
if(typeof module!=='undefined')module.exports=Paper
