if(process.platform==='win32'){
 const path=require('node:path')
 require('node:child_process').execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
 ['/nologo','/optimize+','/platform:x64','/out:resource-tree.exe','resource-tree.cs'],{cwd:__dirname,windowsHide:true,stdio:'inherit'})
}
