'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const marketKinds=new Set(['quote','history','rawDaily','dailyBackup','search','notices','minutes','limitPool','brokenPool','week','month','m1','m5','m15','m30','m60','m120'])
function urls(kind,codes){
  if(!marketKinds.has(kind)||!Array.isArray(codes)||!codes.every(c=>typeof c==='string'))return []
  const [id,start,end]=codes
  if(kind==='search')return id&&id.length<=30?['https://smartbox.gtimg.cn/s3/?v=2&q='+encodeURIComponent(id)+'&t=all']:[]
  if(kind==='notices')return /^\d{6}$/.test(id)&&[start,end].every(x=>/^20\d\d-\d\d-\d\d$/.test(x))?
    ['https://np-anotice-stock.eastmoney.com/api/security/ann?sr=-1&page_size=8&page_index=1&ann_type=A&stock_list='+id+'&begin_time='+start+'&end_time='+end]:[]
  if(kind==='limitPool'||kind==='brokenPool')return /^20\d{6}$/.test(id)?
    ['https://push2ex.eastmoney.com/'+(kind==='limitPool'?'getTopicZTPool':'getTopicZBPool')+'?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=1000&sort=fbt:asc&date='+id]:[]
  if(!id||codes.length>42||!codes.every(c=>/^(sh|sz|bj)\d{6}$/.test(c)))return []
  if(kind==='quote')return ['https://qt.gtimg.cn/q='+codes.join(',')]
  if(kind==='dailyBackup')return ['https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol='+id+'&scale=240&ma=no&datalen=180']
  const base='https://ifzq.gtimg.cn/appstock/app/',alt='https://web.ifzq.gtimg.cn/appstock/app/'
  if(kind==='minutes')return [alt,base].map(u=>u+'day/query?code='+id)
  if(kind.startsWith('m')&&kind!=='month')return [base+'kline/mkline?param='+id+','+kind+',,180']
  return [base,alt].map(u=>u+'fqkline/get?param='+id+','+(['week','month'].includes(kind)?kind:'day')+',,,180,'+(kind==='rawDaily'?'':'qfq'))
}
async function body(response,max){
  let size=0
  const chunks=[]
  for await(const chunk of response.body){
    size+=chunk.length
    if(size>max)throw Error('response limit')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
async function market(kind,ids){
  const list=urls(kind,ids)
  for(const url of list){
    try{
      const r=await fetch(url,{signal:AbortSignal.timeout(8000),redirect:'error'})
      if(!r.ok)continue
      const data=await body(r,1000000)
      let text
      try{text=new TextDecoder(kind==='quote'?'gb18030':'utf8',{fatal:true}).decode(data)}
      catch{text=new TextDecoder('gb18030').decode(data)}
      if(list.length===1||text.trimStart().startsWith('{'))return text
    }catch{}
  }
  return ''
}
function endpoint(provider,address=''){
  switch(provider){
    case 'openai':return 'https://api.openai.com/v1/responses'
    case 'deepseek':return 'https://api.deepseek.com/chat/completions'
    case 'ollama':return 'http://127.0.0.1:11434/v1/chat/completions'
    case 'qwen':if(/^[a-zA-Z0-9-]{1,64}$/.test(address))return 'https://'+address+'.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions'
      break
    case 'custom':try{
      const u=new URL(address)
      if(address.length<=400&&u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.endsWith('/chat/completions'))return u.href
    }catch{}
  }
  return null
}
function save(dir,name,raw){
  JSON.parse(raw)
  const file=path.join(dir,name+'.json'),tmp=file+'.'+randomUUID()
  fs.writeFileSync(tmp,raw,{mode:0o600,flag:'wx'})
  try{fs.renameSync(tmp,file)}finally{fs.rmSync(tmp,{force:true})}
}
function load(dir,name,fallback=''){
  try{
    const raw=fs.readFileSync(path.join(dir,name+'.json'),'utf8')
    JSON.parse(raw)
    return raw
  }catch(err){if(err.code==='ENOENT')return fallback;throw err}
}
function aiService(dir,safe,call,testing){
  const profiles=JSON.parse(load(dir,'providers','{}'))
  const available=()=>safe.isEncryptionAvailable()&&(process.platform!=='linux'||safe.getSelectedStorageBackend()!=='basic_text')
  const config=(error='')=>{
    const items={}
    for(const id of ['openai','deepseek','qwen','ollama','custom']){
      const {model='',address='',secret}=profiles[id]||{}
      items[id]={model,address,ready:!!(model&&(id==='ollama'||secret))}
    }
    call('configured',profiles.active||'openai',items,error)
  }
  let active=null
  function edit(m){
    if(active)return config('请等待分析完成。')
    const {provider:id,address='',key='',model=''}=m
    if(!endpoint(id,address))return config('请检查接口地址或工作空间 ID。')
    const previous=profiles[id]||{}
    const profile={model,address}
    if(m.type==='deleteAI'){
      if(previous.address!==address)return config('接口已更改。')
      profile.model=previous.model||''
    }else{
      if(!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}$/.test(model)||model.startsWith('sk-'))return config('请检查模型 ID。')
      if(id!=='ollama'){
        if(!available())return config('系统密钥存储不可用，请解锁系统钥匙串。也可以使用本机 Ollama。')
        if(key&&(!/^[!-~]{1,1023}$/.test(key)||(id==='openai'&&!key.startsWith('sk-'))))return config('请核对密钥格式。')
        profile.secret=key?safe.encryptString(key).toString('base64'):previous.address===address&&previous.secret
        if(!profile.secret)return config('请填写此接口的 API Key。')
      }
    }
    const next={...profiles,[id]:profile}
    if(m.type==='setAI')next.active=id
    save(dir,'providers',JSON.stringify(next))
    Object.assign(profiles,next)
    config()
  }
  async function analyze(m){
    const reply=(ok,result)=>call('aiResult',m.token,ok,result)
    if(testing)return reply(true,'测试回包 <b>仅文本</b>')
    const id=profiles.active,p=profiles[id]
    if(!p||id!==m.provider||active||typeof m.input!=='string'||Buffer.byteLength(m.input)>=24000)return reply(false,'请核对模型设置，或等待当前请求完成。')
    const url=endpoint(id,p.address)
    if(!url)return reply(false,'接口配置无效。')
    const ctl=active=new AbortController()
    const timeout=setTimeout(()=>ctl.abort(),75000)
    try{
      const headers={'Content-Type':'application/json'}
      if(id!=='ollama'){
        if(!available()||!p.secret)return reply(false,'请解锁系统密钥存储，或重新设置密钥。')
        headers.Authorization='Bearer '+safe.decryptString(Buffer.from(p.secret,'base64'))
      }
      const scope=['review','research'].includes(m.scope)?m.scope:'stock'
      const instructions=require('./prompts.json')[scope]
      const payload=id==='openai'?{model:p.model,instructions,input:m.input,store:false,max_output_tokens:scope==='review'?3500:1800}:
        {model:p.model,messages:[{role:'system',content:instructions},{role:'user',content:m.input}],stream:false}
      const res=await fetch(url,{method:'POST',headers,body:JSON.stringify(payload),redirect:'error',signal:ctl.signal})
      if(active!==ctl)return
      if(!res.ok)return reply(false,'模型服务请求失败（HTTP '+res.status+'），请检查密钥、模型与额度。')
      const result=JSON.parse((await body(res,2000000)).toString())
      if(active!==ctl)return
      const text=id==='openai'?result.status==='completed'&&result.output?.flatMap(x=>x.content||[]).map(x=>x.text||x.refusal).join('\n'):
        result.choices?.[0]?.finish_reason!=='length'&&result.choices?.[0]?.message?.content
      if(typeof text==='string'&&text.trim())reply(true,text.trim())
      else reply(false,'未收到完整的模型回答。')
    }catch{if(active===ctl)reply(false,'请检查网络连接、密钥存储与模型接口。')}
    finally{clearTimeout(timeout);if(active===ctl)active=null}
  }
  return {config,edit,analyze,cancel(){const ctl=active;active=null;ctl?.abort()}}
}
module.exports={urls,marketKinds,market,load,save,endpoint,aiService}
