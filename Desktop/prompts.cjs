// Use the same three analysis prompts on all platforms.
const fs=require('node:fs')
const swift=fs.readFileSync('OpenAI.swift','utf8')
const prompts={}
for(const [scope,name] of Object.entries({stock:'instructions',review:'boardInstructions',research:'researchInstructions'})){
  const body=swift.split('static let '+name+'="""')[1]?.split('"""')[0]?.trim()
  if(!body)throw Error('Missing prompt: '+name)
  prompts[scope]=body.replace(/^    /gm,'')
}
fs.writeFileSync('Desktop/prompts.json',JSON.stringify(prompts))
