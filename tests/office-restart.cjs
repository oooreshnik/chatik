'use strict'
const {execFileSync}=require('node:child_process'),path=require('node:path')
const env=require('../main/working-profiles').launchEnv(process.env)
env.OFFICE_TEST_MARKER=require('node:crypto').randomUUID()
function run(stage){
 const result=execFileSync(require('electron'),[require.resolve('./workshops-22-maya-electron.cjs')],{
  env:{...env,QA24:stage},windowsHide:true,encoding:'utf8',timeout:250000
 })
 const lines=result.trim().split(/\r?\n/)
 for(const line of lines)if(line.startsWith('PASS '))console.log(line)
 return lines.find(line=>path.isAbsolute(line)&&path.basename(line).startsWith('chatik22-maya-workshop-full-'))
}
env.OFFICE_TEST_HOME=run('office')
run('office-reopen')
