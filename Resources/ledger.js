'use strict'
// User-entered fills and position snapshots are kept together in the same atomic state write.
// Fill amounts are integer fen. Unit cost retains the precision of imported holdings.
const Ledger=(()=>{
  const stats=typeof module==='undefined'?Stats:require('./stats')
  const fees=typeof module==='undefined'?DayStudy:require('./intraday')
  const cents=v=>Math.round(v*100+1e-7)
  const sum=(rows,fn)=>rows.reduce((v,r)=>v+fn(r),0)
  const available=(p,day)=>p&&day>=p.day?p.qty-(p.day===day?p.added:0):0
  function validDay(day){
    return /^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day
  }
  // Newest first on disk. Carry realized P&L within a position, including a
  // same-day sell-out and buyback. A later re-entry starts a separate cycle.
  function costHistory(trades){
    const cycles=new Map(),byTrade=new Map()
    for(let i=trades.length-1;i>=0;i--){
      const t=trades[i],prior=cycles.get(t.id)
      const continued=t.before||prior?.closed===t.day
      const before=continued?(prior?.carry||0):0
      const carry=before+(t.realized||0)
      byTrade.set(t,{before,carry})
      cycles.set(t.id,{carry:t.corrected?(t.correctedCarry||0):carry,
        closed:!t.after&&!t.corrected?t.day:null})
    }
    return {cycles,byTrade}
  }
  function basis(p,carry=0,marketValue=null){
    if(!p)return null
    // Use the exact same cent allocation as a sale, then divide only for display.
    const balance=cents(p.qty*p.cost)-carry
    const net=balance/100
    const profit=Number.isFinite(marketValue)?(cents(marketValue)-balance)/100:null
    return {carry,realized:carry/100,net,unit:net/p.qty,profit,
      rate:net>0.0000001&&profit!=null?profit*100/net:null}
  }
  function currentBasis(state,id){
    const p=state.holdings[id]
    if(!p)return null
    return basis(p,costHistory(state.trades).cycles.get(id)?.carry)
  }
  // Both numbers must come from one broker snapshot. Do not mix a historical
  // floating P&L with a newer quote or round the displayed unit cost back in.
  function reconcile(state,id,value,profit){
    const p=state.holdings[id],old=currentBasis(state,id)
    if(!p||!stats.holdingValid(p))return {error:'请先核对持仓数量'}
    if(value<=0||![value,profit].every(x=>Number.isFinite(x)&&Number.isSafeInteger(cents(x))&&Math.abs(x*100-cents(x))<1e-6))
      return {error:'请填写正市值及带正负号的盈亏，最多两位小数'}
    const net=cents(value)-cents(profit),moving=net+old.carry
    const position={...p,cost:moving/100/p.qty,reconciliation:{
      original:p.reconciliation?.original??p.cost,value:cents(value),profit:cents(profit)}}
    if(!Number.isSafeInteger(net)||!Number.isSafeInteger(moving)||!stats.holdingValid(position)||cents(position.cost*p.qty)!==moving)
      return {error:'反推的移动成本无效，请核对市值、盈亏符号和持股数'}
    return {position,net:net/100,unit:net/100/p.qty,delta:(net-cents(old.net))/100}
  }
  function undoReconciliation(state,id){
    const p=state.holdings[id]
    if(!p?.reconciliation)return false
    const {reconciliation,...original}=p
    state.holdings[id]={...original,cost:reconciliation.original}
    return true
  }
  function previewBasis(state,row){
    const previous=costHistory(state.trades).cycles.get(row.id)
    const carry=row.before||previous?.closed===row.day?(previous?.carry||0):0
    return basis(row.after,carry+(row.realized||0))
  }
  function preview(state,x,today){
    const {id,name,qty,price,day,side,manualFee,prev}=x
    const before=state.holdings[id]||null,sell=side==='sell'
    if(!/^(sh|sz|bj)\d{6}$/.test(id)||!['buy','sell'].includes(side)||!name)return {error:'请选择股票'}
    if(!validDay(day)||day>today)return {error:'请选择有效的成交日期，不能晚于今天'}
    const last=state.trades.find(t=>t.id===id)
    if(day<last?.day||day<before?.day)return {error:'请按日期顺序记账，成交日不能早于当前持仓快照或上一笔成交'}
    if(!Number.isSafeInteger(qty)||qty<1||qty>1e10)return {error:'成交数量须为正整数'}
    if(!Number.isFinite(price)||price<=0||price>1e7)return {error:'请填写实际成交价格'}
    if(before&&!stats.holdingValid(before))return {error:'请先校正原持仓的数量和成本'}
    if(sell&&qty>available(before,day))return {error:'超过可卖股数，当日新增股份不可卖出'}
    if(!before&&Object.keys(state.holdings).length>=36)return {error:'最多记录 36 只持仓'}
    const gross=cents(price*qty)
    if(!Number.isSafeInteger(gross)||gross<1)return {error:'成交金额超出可记账范围'}
    if(manualFee!=null&&(!Number.isFinite(manualFee)||manualFee<0||manualFee>1e8||
      Math.abs(cents(manualFee)-manualFee*100)>1e-6))return {error:'请填写非负费用，最多两位小数'}
    const rates={...fees.defaults,...state.feeRates}
    const charges=manualFee==null?fees.legFees(gross,sell,rates):null
    const fee=charges?charges.commission+charges.tax+charges.transfer:cents(manualFee)
    if(!Number.isSafeInteger(fee)||fee<0||!Number.isSafeInteger(gross+fee))return {error:'请检查费用设置'}
    if(prev!=null&&(!Number.isFinite(prev)||prev<=0||prev>1e7))return {error:'昨收须为正数，也可以留空'}
    const cash=sell?gross-fee:-(gross+fee)
    const oldQty=before?.qty||0,oldCost=before?.cost||0
    const oldAdded=before?.day===day?before.added:0
    const nextQty=oldQty+(sell?-qty:qty)
    const added=oldAdded+(sell?0:qty)
    const entry=added?(oldAdded*(before?.entry||0)+(sell?0:-cash/100))/added:0
    const cost=sell?oldCost:(oldQty*oldCost-cash/100)/nextQty
    const after=nextQty?{name,qty:nextQty,cost,added,entry,day}:null
    if(after&&(!stats.holdingValid(after)||!Number.isSafeInteger(cents(nextQty*cost))))return {error:'成交后数量或成本超出范围'}
    // Allocate any sub-fen rounding residual to the remaining position.
    const basis=sell?cents(oldQty*oldCost)-cents(nextQty*oldCost):0
    const realized=sell?cash-basis:null
    return {id,name,side,qty,price,day,gross,fee,charges,cash,realized,prev:prev||null,before,after}
  }
  function record(state,x,today){
    const row=preview(state,x,today)
    if(row.error)return row
    row.key=Math.max(Date.now(),(state.trades[0]?.key||0)+1)
    if(row.after)state.holdings[x.id]=row.after
    else delete state.holdings[x.id]
    state.trades.unshift(row)
    return row
  }
  function lockOnCorrection(state,id,carry=0){
    const last=state.trades.find(t=>t.id===id)
    if(last){last.corrected=true;last.correctedCarry=carry}
  }
  function canUndo(state,row){
    if(!row||row.corrected||state.trades.find(t=>t.id===row.id)!==row)return false
    if(!row.after&&row.before&&Object.keys(state.holdings).length>=36)return false
    return JSON.stringify(state.holdings[row.id]||null)===JSON.stringify(row.after)
  }
  function undo(state,row){
    if(!canUndo(state,row))return false
    if(row.before)state.holdings[row.id]=row.before
    else delete state.holdings[row.id]
    state.trades.splice(state.trades.indexOf(row),1)
    return true
  }
  // Match buys and sells in entry order, separately for each security and date.
  function paired(rows){
    const groups=new Map()
    for(const r of rows){
      const key=r.id+'|'+r.day
      if(!groups.has(key))groups.set(key,{id:r.id,name:r.name,day:r.day,buy:[],sell:[]})
      groups.get(key)[r.side].push(r)
    }
    const result=[]
    for(const g of groups.values()){
      const qty=Math.min(sum(g.buy,r=>r.qty),sum(g.sell,r=>r.qty))
      if(!qty)continue
      function allocated(legs,k){
        let left=qty,total=0
        for(let i=legs.length-1;i>=0&&left;i--){
          const leg=legs[i],n=Math.min(leg.qty,left)
          total+=Math.round(leg[k]*(n/leg.qty))
          left-=n
        }
        return total
      }
      const buy=allocated(g.buy,'gross'),sell=allocated(g.sell,'gross')
      const fee=allocated(g.buy,'fee')+allocated(g.sell,'fee')
      result.push({id:g.id,name:g.name,day:g.day,qty,buy,sell,fee,net:sell-buy-fee})
    }
    return result
  }
  function summary(holdings,trades,quotes,failed=new Set(),reference=''){
    const ids=Object.keys(holdings)
    const latestFill=trades.reduce((d,t)=>t.day>d?t.day:d,'')
    const day=[reference,latestFill,...ids.map(id=>quotes[id]?.date||'')].sort().at(-1)
    const entries=new Map(),{cycles}=costHistory(trades)
    const entry=id=>{
      if(!entries.has(id))entries.set(id,{realized:0,daily:0,paired:0,dayFees:0})
      return entries.get(id)
    }
    for(const id of ids){
      const p=holdings[id],q=quotes[id],item=entry(id)
      item.v=failed.has(id)||(p.added>0&&q&&p.day>q.date)?null:stats.value(p,q)
      item.basis=basis(p,cycles.get(id)?.carry,item.v?.value)
      item.daily=item.v&&q.date===day?cents(item.v.daily)/100:null
    }
    for(const r of trades){
      const item=entry(r.id)
      if(r.day===day)item.dayFees+=r.fee
      if(r.side!=='sell')continue
      item.realized+=r.realized/100
      if(r.day!==day||item.daily==null)continue
      const q=quotes[r.id]
      const prev=r.prev||(!failed.has(r.id)&&q?.date===day?q.prev:null)
      item.daily=prev>0?(cents(item.daily)+r.cash-cents(prev*r.qty))/100:null
    }
    const today=trades.filter(r=>r.day===day)
    const pairs=paired(today)
    for(const t of pairs){
      const e=entry(t.id),legs=today.filter(r=>r.id===t.id)
      e.paired=t.net/100
      const start=legs.at(-1).before
      if(start&&holdings[t.id]?.qty===start.qty&&!legs.some(r=>r.corrected)){
        e.reduction=e.paired/start.qty
      }
    }
    const items=[...entries.values()]
    // Entry prices include buy charges, and sale cash is net of sell charges.
    // Add each recorded fee back once only for the pre-fee reference figure.
    for(const e of items){
      e.referenceDaily=e.daily==null?null:(cents(e.daily)+e.dayFees)/100
      e.dayFees/=100
    }
    const dailyTotal=k=>items.every(e=>e[k]!=null)?sum(items,e=>cents(e[k]))/100:null
    const total=k=>ids.every(id=>entry(id).v)?sum(ids,id=>entry(id).v[k]):null
    const realized=sum(trades,t=>t.realized||0)/100
    const profit=ids.every(id=>entry(id).v)?sum(ids,id=>{
      const v=entry(id).v
      return cents(v.value)-cents(v.cost)
    })/100:null
    const invested=sum(ids,id=>cents(entry(id).basis.net))/100
    const openProfit=profit==null?null:sum(ids,id=>cents(entry(id).basis.profit))/100
    return {day,entries,value:total('value'),cost:total('cost'),profit,realized,invested,openProfit,
      daily:dailyTotal('daily'),referenceDaily:dailyTotal('referenceDaily'),dayFees:dailyTotal('dayFees'),
      estimatedFees:today.some(t=>t.charges!=null),
      cumulative:profit==null?null:(cents(realized)+cents(profit))/100,paired:sum(pairs,t=>t.net)/100}
  }
  return {available,preview,record,paired,summary,lockOnCorrection,canUndo,undo,costHistory,basis,currentBasis,previewBasis,reconcile,undoReconciliation}
})()
if(typeof module!=='undefined')module.exports=Ledger
