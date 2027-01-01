// DEV one-shot installation/verification entrypoint. No activation/launch,
// networking, pairing, credentials, Dot paths or arbitrary write targets. Main
// owns native user confirmation and the immutable reviewed catalog. Same Windows
// account is the explicit DEV trust boundary; not protection against hostile
// processes already running as that principal. All package bytes are independently
// checked against compile-time pins, and the actual device must be paired separately.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

internal static partial class DeviceStageNative {
    const string ModuleId="chatik-bridge",Platform="win32-x64",Protocol="chatik-v10/1",Namespace="ChatikDeviceBridge-V10";
    const int MaxArchive=128*1024*1024;
    const string QaFingerprintSource="chatik-native-install-fixture-target-v1";
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);
    [DllImport("kernel32.dll")] static extern uint GetFileType(IntPtr h);
    static bool PrivatePipes(){return GetFileType(GetStdHandle(-10))==3&&GetFileType(GetStdHandle(-11))==3;}
    static long NowMs(){return (long)(DateTime.UtcNow-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds;}
    static bool CatalogValid(){return IsVersion(DeviceStageNativeCatalog.Version)&&IsHash(DeviceStageNativeCatalog.ArchiveSha)&&IsHash(DeviceStageNativeCatalog.ManifestSha)&&IsHash(DeviceStageNativeCatalog.ExeSha)&&DeviceStageNativeCatalog.ArchiveBytes>0&&DeviceStageNativeCatalog.ArchiveBytes<=MaxArchive&&DeviceStageNativeCatalog.ManifestBytes>0&&DeviceStageNativeCatalog.ManifestBytes<=MAX_MANIFEST&&DeviceStageNativeCatalog.ExeBytes>0&&DeviceStageNativeCatalog.ExeBytes<=MAX_EXE;}
    sealed class InstallRequest {public string Profile,OwnerBinding,Consent,Operation,Scope,TargetFingerprint;public long Confirmed,Expires;public byte[] ManifestBytes,ExeBytes;}
    static string ReadAsciiLine(Stream s){var b=new List<byte>();for(int i=0;i<1024;i++){int v=s.ReadByte();Require(v>=0,"truncated request");if(v==10)return Encoding.ASCII.GetString(b.ToArray());Require(v>=32&&v<=126,"noncanonical request");b.Add((byte)v);}throw new InvalidDataException("request header bound");}
    static byte[] ReadExact(Stream s,int len){Require(len>0&&len<=MaxArchive,"archive bound");byte[] b=new byte[len];int pos=0;while(pos<len){int n=s.Read(b,pos,len-pos);Require(n>0,"truncated archive");pos+=n;}Require(s.ReadByte()==-1,"trailing request bytes");return b;}
    static long DecimalLong(string s){long n;Require(Int64.TryParse(s,NumberStyles.None,CultureInfo.InvariantCulture,out n)&&n>0&&n.ToString(CultureInfo.InvariantCulture)==s,"timestamp/length syntax");return n;}
    static bool Fresh(InstallRequest r){long now=NowMs();return r.Confirmed<=now&&now-r.Confirmed<=300000&&r.Expires>now&&r.Expires-r.Confirmed<=300000;}
    static string ScopeDigest(InstallRequest r){
        // Identical ASCII key order/values to the trusted main scope. IDs are
        // strictly restricted; no JSON escaping or duplicate keys possible.
        string body="{\"action\":\"stage-managed-module\",\"profileId\":\""+r.Profile+"\",\"scopeBinding\":\""+r.OwnerBinding+"\",\"moduleId\":\""+ModuleId+"\",\"version\":\""+DeviceStageNativeCatalog.Version+"\",\"platform\":\""+Platform+"\",\"protocol\":\""+Protocol+"\",\"archiveSha256\":\""+DeviceStageNativeCatalog.ArchiveSha+"\",\"manifestSha256\":\""+DeviceStageNativeCatalog.ManifestSha+"\",\"targetFingerprint\":\""+r.TargetFingerprint+"\"}";
        return Hash(Encoding.ASCII.GetBytes(body));
    }
    static uint Crc(byte[] b){uint n=0xffffffff;foreach(byte v in b){n^=v;for(int k=0;k<8;k++)n=(n&1)!=0?0xedb88320^(n>>1):n>>1;}return n^0xffffffff;}
    static uint U32(byte[] b,int at){return BitConverter.ToUInt32(b,at);}
    static ushort U16(byte[] b,int at){return BitConverter.ToUInt16(b,at);}
    static bool BytesAt(byte[] b,int at,byte[] value){if(at<0||at>b.Length-value.Length)return false;for(int i=0;i<value.Length;i++)if(b[at+i]!=value[i])return false;return true;}
    static bool IsPe64(byte[] b){if(b.Length<64||b[0]!=77||b[1]!=90)return false;uint at=U32(b,0x3c);return at>=64&&at<=b.Length-26&&U32(b,(int)at)==0x4550&&U16(b,(int)at+4)==0x8664&&U16(b,(int)at+24)==0x20b&&(U16(b,(int)at+22)&2)!=0&&(U16(b,(int)at+22)&0x2000)==0;}
    static byte[][] ValidateExactZip(byte[] b){
        Require(b.Length==DeviceStageNativeCatalog.ArchiveBytes&&Hash(b)==DeviceStageNativeCatalog.ArchiveSha&&b.Length>=22,"archive pin mismatch");int end=b.Length-22;
        Require(U32(b,end)==0x06054b50&&U16(b,end+4)==0&&U16(b,end+6)==0&&U16(b,end+8)==2&&U16(b,end+10)==2&&U16(b,end+20)==0,"archive EOCD");
        uint cdOff=U32(b,end+16),cdSize=U32(b,end+12);Require(cdOff>0&&cdOff<=end&&(ulong)cdOff+cdSize==(ulong)end,"archive directory bounds");int cd=(int)cdOff,local=0;var outBytes=new byte[2][];
        string[] names={Manifest,Exe};int[] sizes={DeviceStageNativeCatalog.ManifestBytes,DeviceStageNativeCatalog.ExeBytes};string[] pins={DeviceStageNativeCatalog.ManifestSha,DeviceStageNativeCatalog.ExeSha};
        for(int i=0;i<2;i++){
            byte[] name=Encoding.ASCII.GetBytes(names[i]);int n=sizes[i];Require(cd+46+name.Length<=end&&U32(b,cd)==0x02014b50&&U16(b,cd+4)==20&&U16(b,cd+6)==20&&U16(b,cd+8)==0&&U16(b,cd+10)==0&&U16(b,cd+12)==0&&U16(b,cd+14)==33,"archive central header");uint crc=U32(b,cd+16);
            Require(U32(b,cd+20)==n&&U32(b,cd+24)==n&&U16(b,cd+28)==name.Length&&U16(b,cd+30)==0&&U16(b,cd+32)==0&&U16(b,cd+34)==0&&U16(b,cd+36)==0&&U32(b,cd+38)==0x20&&U32(b,cd+42)==local&&BytesAt(b,cd+46,name),"archive member pin/attrs");
            int dataAt=local+30+name.Length, dataEnd=dataAt+n;Require(dataEnd<=cdOff&&U32(b,local)==0x04034b50&&U16(b,local+4)==20&&U16(b,local+6)==0&&U16(b,local+8)==0&&U16(b,local+10)==0&&U16(b,local+12)==33&&U32(b,local+14)==crc&&U32(b,local+18)==n&&U32(b,local+22)==n&&U16(b,local+26)==name.Length&&U16(b,local+28)==0&&BytesAt(b,local+30,name),"archive local member");
            byte[] data=new byte[n];Buffer.BlockCopy(b,dataAt,data,0,n);Require(Crc(data)==crc&&Hash(data)==pins[i],"archive payload pin/CRC");outBytes[i]=data;local=dataEnd;cd+=46+name.Length;
        }
        Require(cd==end&&local==cdOff&&IsPe64(outBytes[1]),"archive exact extent/PE");return outBytes;
    }
    static InstallRequest Request(Stream s,string expectedTarget){
        Require(CatalogValid(),"embedded DEV catalog unavailable");string[] f=ReadAsciiLine(s).Split('|');Require(f.Length==10&&f[0]=="CDI1"&&Regex.IsMatch(f[1],@"\A[A-Za-z0-9._:-]{1,256}\z")&&IsHash(f[2])&&IsOpaque(f[3])&&IsOpaque(f[4])&&IsHash(f[5])&&IsHash(f[8])&&f[8]==expectedTarget&&DecimalLong(f[9])==DeviceStageNativeCatalog.ArchiveBytes,"invalid scoped request");
        InstallRequest r=new InstallRequest{Profile=f[1],OwnerBinding=f[2],Consent=f[3],Operation=f[4],Scope=f[5],Confirmed=DecimalLong(f[6]),Expires=DecimalLong(f[7]),TargetFingerprint=f[8]};Require(Fresh(r)&&ScopeDigest(r)==r.Scope,"owner scope expired/mismatched");
        byte[][] package=ValidateExactZip(ReadExact(s,DeviceStageNativeCatalog.ArchiveBytes));r.ManifestBytes=package[0];r.ExeBytes=package[1];Require(Fresh(r),"owner scope expired after package validation");return r;
    }
    static bool Missing(Exception e){IOException io=e as IOException;Win32Exception w=io==null?null:io.InnerException as Win32Exception;return w!=null&&(w.NativeErrorCode==2||w.NativeErrorCode==3);}
    static SafeFileHandle ExistingPrivateDir(SafeFileHandle parent,string name,bool write){SafeFileHandle h=Relative(parent,name,true,write?ALL:FILE_LIST|FILE_TRAVERSE|READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ|SHARE_WRITE,OPEN,null);try{Private(h);Require(String.Equals(FinalName(h),Path.Combine(FinalName(parent),name),StringComparison.Ordinal),"private namespace mismatch");return h;}catch{h.Dispose();throw;}}
    static SafeFileHandle EnsurePrivateDir(SafeFileHandle parent,string name){try{return ExistingPrivateDir(parent,name,true);}catch(Exception e){if(!Missing(e))throw;}return CreatePrivate(parent,name,true,false);}
    static string LocalRoot(){string p=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);Require(!String.IsNullOrEmpty(p)&&String.Equals(Path.GetFullPath(p),p,StringComparison.OrdinalIgnoreCase)&&p.EndsWith(@"\AppData\Local",StringComparison.OrdinalIgnoreCase),"local app-data root unsupported");return p;}
    static string TargetPath(string local){return Path.Combine(local,Namespace,"packages",ModuleId,DeviceStageNativeCatalog.Version);}
    static bool ExactInstalled(SafeFileHandle parent){using(SafeFileHandle d=ExistingPrivateDir(parent,DeviceStageNativeCatalog.Version,false)){
        Require(Names(d).SetEquals(new[]{Manifest,Exe}),"installed file set mismatch");try{using(SafeFileHandle m=Relative(d,Manifest,false,FILE_LIST|READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ,OPEN,null)){VerifyPinned(m,DeviceStageNativeCatalog.ManifestSha,DeviceStageNativeCatalog.ManifestBytes);}using(SafeFileHandle e=Relative(d,Exe,false,FILE_LIST|READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ,OPEN,null)){VerifyPinned(e,DeviceStageNativeCatalog.ExeSha,DeviceStageNativeCatalog.ExeBytes);}}catch(Exception){throw new InvalidDataException("installed contents unverified");}return true;
    }}
    sealed class Receipt {public string Status,Reason;public bool Verified;public Receipt(string s,string r,bool v){Status=s;Reason=r;Verified=v;}}
    static Receipt InstallCore(SafeFileHandle module,SafeFileHandle journal,InstallRequest r){
        Require(Fresh(r),"expired confirmation before claim");NativeJournal claim=null;Stage stage=null;bool intent=false;
        try{
            claim=new NativeJournal(journal,r.Consent,r.Scope,r.Operation,DeviceStageNativeCatalog.Version,DeviceStageNativeCatalog.ArchiveSha,DeviceStageNativeCatalog.ManifestSha,DeviceStageNativeCatalog.ManifestBytes,DeviceStageNativeCatalog.ExeSha,DeviceStageNativeCatalog.ExeBytes);
            stage=new Stage(module,DeviceStageNativeCatalog.Version);claim.StageCreated(stage);stage.Write(Manifest,r.ManifestBytes,DeviceStageNativeCatalog.ManifestSha);stage.Write(Exe,r.ExeBytes,DeviceStageNativeCatalog.ExeSha);stage.Seal();claim.Sealed(stage);
            if(!Fresh(r)){stage.Rollback();claim.Aborted(stage);return new Receipt("blocked","consent-expired-before-promotion",false);}
            claim.Intent(stage);intent=true;int error;if(!stage.Promote(out error)){claim.NotPromoted(stage);stage.Rollback();claim.Aborted(stage);return new Receipt("blocked","no-overwrite-promotion-refused",false);}
            claim.Committed(stage);return new Receipt("staged","pinned-package-committed-inactive",true);
        }catch{
            // Before durable rename intent a verified owned stage can be removed.
            // After intent, retain journal/possible target for read-only observation.
            if(!intent&&stage!=null&&!stage.NativeDisposed&&claim!=null){try{stage.Rollback();if(claim.State=="S1"||claim.State=="S2")claim.Aborted(stage);}catch{}}
            return new Receipt("unknown","transaction-unconfirmed",false);
        }finally{if(stage!=null)stage.Dispose();if(claim!=null)claim.Dispose();}
    }
    static int Emit(Receipt receipt,InstallRequest request){
        string scope=request==null?"":request.Scope,operation=request==null?"":HashText("chatik-operation-v1|"+request.Operation);
        // Every interpolated token is fixed enum or hash/validated catalog data.
        Console.WriteLine("{\"version\":1,\"status\":\""+receipt.Status+"\",\"reason\":\""+receipt.Reason+"\",\"moduleId\":\""+ModuleId+"\",\"releaseVersion\":\""+DeviceStageNativeCatalog.Version+"\",\"scopeDigest\":\""+scope+"\",\"operationDigest\":\""+operation+"\",\"archiveSha256\":\""+DeviceStageNativeCatalog.ArchiveSha+"\",\"verified\":"+(receipt.Verified?"true":"false")+",\"activation\":\"not-attempted\"}");
        return receipt.Status=="staged"||receipt.Status=="verified"||receipt.Status=="not-installed"?0:receipt.Status=="blocked"?2:1;
    }
    static int QaFixture(InstallRequest r){
        string temp=Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\');using(Chain chain=new Chain(temp))using(SafeFileHandle root=CreatePrivate(chain.Last,"chatik-dev-install-qa-"+Guid.NewGuid().ToString("N"),true,false)){
            Receipt result;using(SafeFileHandle journal=CreatePrivate(root,"journal-fixture",true,false)){
                result=InstallCore(root,journal,r);Require(result.Status=="staged"&&result.Verified&&ExactInstalled(root),"fixture install proof missing");JournalSnapshot snap=NativeJournal.Read(journal,r.Consent);Require(Reconcile(root,snap)=="committed-observed-inactive","fixture journal commit missing");TestOnlyRemoveTree(root,snap.Version,snap);TestOnlyRemoveJournal(journal,r.Consent);Require(Names(journal).Count==0,"fixture journal cleanup");MarkDelete(journal);
            }Require(Names(root).Count==0,"fixture root cleanup");MarkDelete(root);return Emit(result,r);
        }
    }
    static int DevMain(string[] args){
        if(args.Length!=1||!CatalogValid()||!PrivatePipes())return 2;
        try{
            if(args[0]=="--qa-install-fixture"&&DeviceStageNativeCatalog.QaFixtureEnabled&&!DeviceStageNativeCatalog.DevEnabled){using(Stream input=Console.OpenStandardInput())return QaFixture(Request(input,HashText(QaFingerprintSource)));}
            if(!DeviceStageNativeCatalog.DevEnabled||DeviceStageNativeCatalog.QaFixtureEnabled)return 2;
            string local=LocalRoot();
            if(args[0]=="--install-dev"){
                InstallRequest r;using(Stream input=Console.OpenStandardInput())r=Request(input,Hash(Encoding.UTF8.GetBytes(TargetPath(local))));
                // No paths or pins from the request; only the embedded candidate in
                // this distinct fixed package namespace. No pairing/activation.
                using(Chain chain=new Chain(local))using(SafeFileHandle ns=EnsurePrivateDir(chain.Last,Namespace))using(SafeFileHandle packages=EnsurePrivateDir(ns,"packages"))using(SafeFileHandle module=EnsurePrivateDir(packages,ModuleId))using(SafeFileHandle journal=EnsurePrivateDir(module,"journal")){return Emit(InstallCore(module,journal,r),r);}
            }
            if(args[0]=="--verify-dev"){
                using(Stream input=Console.OpenStandardInput())Require(input.ReadByte()==-1,"verify input must be empty");
                try{using(Chain chain=new Chain(local))using(SafeFileHandle ns=ExistingPrivateDir(chain.Last,Namespace,false))using(SafeFileHandle packages=ExistingPrivateDir(ns,"packages",false))using(SafeFileHandle module=ExistingPrivateDir(packages,ModuleId,false)){return Emit(new Receipt("verified","pinned-package-observed-inactive",ExactInstalled(module)),null);}}
                catch(Exception e){if(Missing(e))return Emit(new Receipt("not-installed","active-package-absent",false),null);return Emit(new Receipt("unknown","package-unverified",false),null);}
            }
            return 2;
        }catch{return Emit(new Receipt("blocked","invalid-or-unavailable-dev-request",false),null);}
    }
}
