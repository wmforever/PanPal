'use strict'
// No future observations are used by rank(). All inputs come from the selected day's pool.
const Board=(()=>{
  const number=v=>v!==null&&v!==''&&Number.isFinite(+v)&&+v>=0?+v:null
  function time(v){
    if(number(v)===null)return null
    const s=String(v).padStart(6,'0')
    if(!/^\d{6}$/.test(s)||+s.slice(2,4)>59||+s.slice(4)>59||+s<91500||+s>150100)return null
    return s.slice(0,2)+':'+s.slice(2,4)+':'+s.slice(4)
  }
  function parse(text,broken=false){
    let d
    try{const json=JSON.parse(text);if(json.rc!==0)return null;d=json.data}catch{return null}
    if(!Array.isArray(d?.pool)||number(d.tc)===null)return null
    const map=new Map()
    for(const r of d.pool){
      if(!r||!/^\d{6}$/.test(r.c)||!r.n)continue
      const id=(/^(4|8|92)/.test(r.c)?'bj':r.m===1?'sh':'sz')+r.c
      if(map.has(id))continue
      const fund=number(r.fund),cap=number(r.ltsz)
      map.set(id,{id,code:r.c,name:String(r.n),sector:String(r.hybk||'未分类'),price:r.p>0?r.p/1000:null,
        boards:broken?0:number(r.lbc),first:time(r.fbt),last:time(r.lbt),opens:number(r.zbc),
        turnover:number(r.hs),ratio:cap&&fund!==null?fund*100/cap:null,fund,amount:number(r.amount),
        change:r.zdp!=null&&Number.isFinite(+r.zdp)?+r.zdp:null})
    }
    return {rows:[...map.values()],total:+d.tc,complete:map.size===+d.tc&&d.pool.length===map.size}
  }
  function factors(p,sectorCount){
    const ratio=p.ratio,opens=p.opens
    return [
      ['连板高度',p.boards>=3?20:p.boards===2?15:5,20,p.boards+' 板'],
      ['封单占流通市值',ratio>=3?25:ratio>=1?18:ratio>=0.5?10:4,25,ratio.toFixed(2)+'%'],
      ['开板次数',opens===0?20:opens===1?12:opens===2?6:0,20,opens+' 次'],
      ['首次封板',p.first<'09:31'?15:p.first<'10:00'?12:p.first<'11:31'?8:3,15,p.first],
      ['末次封板',p.last<'10:00'?10:p.last<'11:31'?7:p.last<'14:00'?4:1,10,p.last],
      ['同行业涨停数',sectorCount>=4?10:sectorCount>=2?6:0,10,sectorCount+' 只']
    ]
  }
  function rank(rows){
    const count=new Map()
    for(const p of rows)count.set(p.sector,(count.get(p.sector)||0)+1)
    return rows.map(p=>{
      const sectorCount=p.sector==='未分类'?0:count.get(p.sector)
      const valid=p.boards>=1&&Number.isInteger(p.boards)&&p.first&&p.last&&p.first<=p.last&&p.ratio!==null&&p.opens!==null&&sectorCount>0
      const parts=valid?factors(p,sectorCount):[]
      const score=valid?parts.reduce((n,f)=>n+f[1],0):null
      return {...p,score,parts,sectorCount}
    }).sort((a,b)=>(b.score??-1)-(a.score??-1)||b.ratio-a.ratio||a.id.localeCompare(b.id))
  }
  function progress(before,after){
    if(!before?.complete||!after?.complete)return []
    const today=new Map(after.rows.map(p=>[p.id,p.boards]))
    const groups=new Map()
    for(const p of before.rows){
      if(!p.boards)continue
      const g=groups.get(p.boards)||{stage:p.boards,n:0,hits:0}
      g.n++
      if(today.get(p.id)===p.boards+1)g.hits++
      groups.set(p.boards,g)
    }
    return [...groups.values()].sort((a,b)=>a.stage-b.stage)
  }
  return {time,parse,rank,progress}
})()
if(typeof module!=='undefined')module.exports=Board
