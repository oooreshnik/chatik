if(process.platform==='win32'){
 const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),catalog=require('./main/device-release-catalog-29')
 if(catalog.trustedRelease){const helper=path.join(__dirname,'build','ChatikDeviceStageNative.exe');const st=fs.lstatSync(helper);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size!==catalog.helperBytes||crypto.createHash('sha256').update(fs.readFileSync(helper)).digest('hex')!==catalog.helperSha256)throw Error('Missing or altered reviewed DEV helper. Run device-stage-native-build-dev.py with exact approved pins and update build catalog before packaging.')}
 require('node:child_process').execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),
 ['/nologo','/optimize+','/platform:x64','/out:resource-tree.exe','resource-tree.cs'],{cwd:__dirname,windowsHide:true,stdio:'inherit'})
}
