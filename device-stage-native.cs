// Native Windows staging primitive, candidate only. No production CLI, user data,
// download, sockets, launch, credentials, actual module directory, or Dot access.
// This helper's only entry point is isolated synthetic --self-test. Main's app-
// pinned release, durable scoped consent journal/recovery and private IPC remain
// separate promotion gates; a native kernel proof alone is not an install grant.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

internal static partial class DeviceStageNative {
    const uint READ_ATTR=0x80, READ_CONTROL=0x20000, SYNCHRONIZE=0x100000, FILE_TRAVERSE=0x20, FILE_LIST=1;
    const uint ALL=0x1f01ff, SHARE_READ=1, SHARE_WRITE=2, SHARE_DELETE=4;
    const uint OPEN=1, CREATE=2, DIR=1, NONDIR=0x40, SYNC=0x20, OPEN_REPARSE=0x200000;
    const uint ATTRIBUTE_NORMAL=0x80, ATTRIBUTE_DIR=0x10, ATTRIBUTE_REPARSE=0x400;
    const uint OBJ_CASE_INSENSITIVE=0x40, OBJ_DONT_REPARSE=0x1000;
    const uint BACKUP_SEMANTICS=0x02000000, OPEN_REPARSE_WIN32=0x00200000;
    const int FileRenameInformation=10, FileLinkInformation=11, FileDispositionInfo=4, FileNamesInformation=12;
    const int MAX_EXE=64*1024*1024, MAX_MANIFEST=64*1024;
    const string Manifest="manifest.json", Exe="ChatikBridge.exe";
    static readonly SecurityIdentifier Owner=WindowsIdentity.GetCurrent().User;

    [StructLayout(LayoutKind.Sequential)] struct US { public ushort Length,MaximumLength; public IntPtr Buffer; }
    [StructLayout(LayoutKind.Sequential)] struct OA { public int Length; public IntPtr RootDirectory,ObjectName; public uint Attributes; public IntPtr SecurityDescriptor,SecurityQualityOfService; }
    [StructLayout(LayoutKind.Sequential)] struct IOS { public IntPtr Status; public UIntPtr Information; }
    [StructLayout(LayoutKind.Sequential)] struct FTime { public uint Low,High; }
    [StructLayout(LayoutKind.Sequential)] struct Info {
        public uint Attributes; public FTime Creation,Access,Write; public uint Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;
    }
    [DllImport("ntdll.dll")] static extern int NtCreateFile(out IntPtr h,uint access,ref OA oa,out IOS io,IntPtr alloc,uint attrs,uint share,uint disposition,uint options,IntPtr ea,uint eaLen);
    [DllImport("ntdll.dll")] static extern int NtQueryDirectoryFile(SafeFileHandle h,IntPtr ev,IntPtr apc,IntPtr ctx,out IOS io,IntPtr data,uint len,int cls,[MarshalAs(UnmanagedType.U1)]bool one,IntPtr filter,[MarshalAs(UnmanagedType.U1)]bool restart);
    [DllImport("ntdll.dll")] static extern int NtSetInformationFile(SafeFileHandle h,out IOS io,IntPtr data,uint len,int cls);
    [DllImport("ntdll.dll")] static extern uint RtlNtStatusToDosError(int status);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFileW(string path,uint access,uint share,IntPtr sa,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out Info info);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder name,uint size,uint flags);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool WriteFile(SafeFileHandle h,byte[] buffer,uint count,out uint written,IntPtr ov);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool ReadFile(SafeFileHandle h,byte[] buffer,uint count,out uint read,IntPtr ov);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool SetFilePointerEx(SafeFileHandle h,long distance,out long result,uint method);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool FlushFileBuffers(SafeFileHandle h);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool SetFileInformationByHandle(SafeFileHandle h,int cls,IntPtr data,uint size);
    [DllImport("advapi32.dll",SetLastError=true)] static extern uint GetSecurityInfo(SafeFileHandle h,uint objectType,uint securityInfo,out IntPtr owner,out IntPtr group,out IntPtr dacl,out IntPtr sacl,out IntPtr sd);
    [DllImport("advapi32.dll")] static extern uint GetSecurityDescriptorLength(IntPtr sd);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
    [DllImport("kernel32.dll",SetLastError=true)] [return:MarshalAs(UnmanagedType.Bool)] static extern bool DeviceIoControl(SafeFileHandle h,uint code,byte[] input,uint inSize,IntPtr output,uint outSize,out uint returned,IntPtr overlapped);

    static void Check(bool v,string label) { if(!v)throw new IOException(label,new Win32Exception(Marshal.GetLastWin32Error())); }
    static void Require(bool v,string label) { if(!v)throw new InvalidDataException(label); }
    static void NtCheck(int code,string label) { if(code<0)throw new IOException(label,new Win32Exception((int)RtlNtStatusToDosError(code))); }
    static string Hash(byte[] bytes) { using(SHA256 h=SHA256.Create()){return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();} }
    static bool Component(string n) {
        if(String.IsNullOrEmpty(n)||n.Length>255||n=="."||n==".."||n.EndsWith(".")||n.EndsWith(" "))return false;
        if(n.IndexOfAny(new char[]{'\\','/',':','<','>','"','|','?','*','\0'})>=0)return false;
        foreach(char c in n)if(c<32)return false;
        string head=n.Split('.')[0].ToUpperInvariant();
        if(head=="CON"||head=="PRN"||head=="AUX"||head=="NUL"||head=="CONIN$"||head=="CONOUT$")return false;
        if(head.Length==4&&(head.StartsWith("COM")||head.StartsWith("LPT"))&&Char.IsDigit(head[3]))return false;
        return true;
    }
    static byte[] Security(bool foreign) {
        string sid=Owner.Value;
        RawSecurityDescriptor sd=new RawSecurityDescriptor("O:"+sid+"D:P(A;;FA;;;"+sid+")"+(foreign?"(A;;FR;;;WD)":""));
        var b=new byte[sd.BinaryLength];sd.GetBinaryForm(b,0);return b;
    }
    static Info Stat(SafeFileHandle h) {Info i;Check(GetFileInformationByHandle(h,out i),"handle info");return i;}
    static ulong Size(Info i){return ((ulong)i.SizeHigh<<32)|i.SizeLow;}
    static bool Same(Info a,Info b){return a.Volume==b.Volume&&a.IndexHigh==b.IndexHigh&&a.IndexLow==b.IndexLow;}
    static void CheckKind(SafeFileHandle h,bool directory,uint? volume) {
        Info i=Stat(h);Require((i.Attributes&ATTRIBUTE_REPARSE)==0,"reparse rejected");
        Require(((i.Attributes&ATTRIBUTE_DIR)!=0)==directory,"wrong native file kind");
        Require(directory||i.Links==1,"hard link rejected");Require(!volume.HasValue||i.Volume==volume.Value,"cross volume rejected");
    }
    static void Private(SafeFileHandle h) {
        IntPtr owner,group,dacl,sacl,sd;uint error=GetSecurityInfo(h,1,1|4,out owner,out group,out dacl,out sacl,out sd);
        if(error!=0)throw new IOException("ACL read",new Win32Exception((int)error));
        try{
            uint len=GetSecurityDescriptorLength(sd);Require(len>0&&len<=65536,"ACL size");byte[] b=new byte[(int)len];Marshal.Copy(sd,b,0,b.Length);
            RawSecurityDescriptor s=new RawSecurityDescriptor(b,0);
            Require(Owner.Equals(s.Owner)&&(s.ControlFlags&ControlFlags.DiscretionaryAclProtected)!=0&&(s.ControlFlags&ControlFlags.DiscretionaryAclPresent)!=0,"owner/protected ACL required");
            Require(s.DiscretionaryAcl!=null&&s.DiscretionaryAcl.Count==1,"foreign ACL rejected");
            CommonAce ace=s.DiscretionaryAcl[0] as CommonAce;
            Require(ace!=null&&ace.AceQualifier==AceQualifier.AccessAllowed&&ace.SecurityIdentifier.Equals(Owner)&&ace.AceFlags==AceFlags.None&&ace.AccessMask==(int)ALL,"owner-only exact ACL required");
        }finally{if(sd!=IntPtr.Zero)LocalFree(sd);}
    }
    static string FinalName(SafeFileHandle h) {
        StringBuilder b=new StringBuilder(32768);uint n=GetFinalPathNameByHandleW(h,b,(uint)b.Capacity,0);
        Require(n>0&&n<b.Capacity,"canonical handle path unavailable");string s=b.ToString();
        Require(s.StartsWith(@"\\?\",StringComparison.Ordinal)&&s.Length>6&&s[5]==':',"not local DOS volume");return s.Substring(4);
    }
    static SafeFileHandle Relative(SafeFileHandle parent,string name,bool directory,uint access,uint share,uint disposition,byte[] security) {
        Require(!parent.IsInvalid&&!parent.IsClosed&&Component(name),"unsafe relative component");
        IntPtr text=IntPtr.Zero,unp=IntPtr.Zero,sdp=IntPtr.Zero,raw=IntPtr.Zero;
        try{
            text=Marshal.StringToHGlobalUni(name);US us=new US();us.Length=(ushort)(name.Length*2);us.MaximumLength=(ushort)(us.Length+2);us.Buffer=text;
            unp=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(US)));Marshal.StructureToPtr(us,unp,false);
            if(security!=null){sdp=Marshal.AllocHGlobal(security.Length);Marshal.Copy(security,0,sdp,security.Length);}
            OA oa=new OA();oa.Length=Marshal.SizeOf(typeof(OA));oa.RootDirectory=parent.DangerousGetHandle();oa.ObjectName=unp;oa.Attributes=OBJ_CASE_INSENSITIVE|OBJ_DONT_REPARSE;oa.SecurityDescriptor=sdp;
            IOS ios;int status=NtCreateFile(out raw,access,ref oa,out ios,IntPtr.Zero,ATTRIBUTE_NORMAL,share,disposition,(directory?DIR:NONDIR)|SYNC|OPEN_REPARSE,IntPtr.Zero,0);
            NtCheck(status,"relative no-reparse open/create");SafeFileHandle h=new SafeFileHandle(raw,true);raw=IntPtr.Zero;
            if(h.IsInvalid){h.Dispose();throw new IOException("invalid native handle");}
            try{CheckKind(h,directory,Stat(parent).Volume);return h;}catch{h.Dispose();throw;}
        }finally{GC.KeepAlive(parent);if(raw!=IntPtr.Zero)new SafeFileHandle(raw,true).Dispose();if(sdp!=IntPtr.Zero)Marshal.FreeHGlobal(sdp);if(unp!=IntPtr.Zero)Marshal.FreeHGlobal(unp);if(text!=IntPtr.Zero)Marshal.FreeHGlobal(text);}
    }
    // Pin every ancestor with DELETE sharing denied; no path traversal after open.
    sealed class Chain:IDisposable {
        readonly List<SafeFileHandle> handles=new List<SafeFileHandle>();
        public SafeFileHandle Last {get{return handles[handles.Count-1];}}
        public Chain(string abs) {
            Require(abs.Length>=3&&abs[1]==':'&&abs[2]=='\\'&&String.Equals(Path.GetFullPath(abs),abs,StringComparison.OrdinalIgnoreCase)&&abs.IndexOf('/')<0,"absolute local canonical root required");
            Require(abs.IndexOf(':',2)<0,"ADS rejected");string drive=abs.Substring(0,3);
            try{
                SafeFileHandle h=CreateFileW(@"\\?\"+drive,READ_ATTR|READ_CONTROL|FILE_TRAVERSE|SYNCHRONIZE,SHARE_READ|SHARE_WRITE,IntPtr.Zero,3,BACKUP_SEMANTICS|OPEN_REPARSE_WIN32,IntPtr.Zero);Check(!h.IsInvalid,"local volume root open");handles.Add(h);CheckKind(h,true,null);
                string expected=drive;
                if(abs.Length>3)foreach(string n in abs.Substring(3).Split('\\')){
                    Require(Component(n),"unsafe ancestor");SafeFileHandle next=Relative(Last,n,true,READ_ATTR|READ_CONTROL|FILE_TRAVERSE|SYNCHRONIZE,SHARE_READ|SHARE_WRITE,OPEN,null);handles.Add(next);
                    expected=Path.Combine(expected,n);Require(String.Equals(FinalName(next),expected,StringComparison.Ordinal),"canonical ancestor mismatch");
                }
            }catch{Dispose();throw;}
        }
        public void Dispose(){for(int i=handles.Count-1;i>=0;i--)handles[i].Dispose();handles.Clear();}
    }
    static SafeFileHandle CreatePrivate(SafeFileHandle parent,string name,bool directory,bool foreign) {
        SafeFileHandle h=Relative(parent,name,directory,ALL,SHARE_READ| (directory?SHARE_WRITE:0),CREATE,Security(foreign));
        if(!foreign)try{Private(h);}catch{h.Dispose();throw;}return h;
    }
    static void WritePinned(SafeFileHandle h,byte[] bytes,string digest,int max) {
        Require(bytes!=null&&bytes.Length>0&&bytes.Length<=max&&Hash(bytes)==digest,"pin/size rejected");Private(h);CheckKind(h,false,null);
        uint written;Check(WriteFile(h,bytes,(uint)bytes.Length,out written,IntPtr.Zero)&&written==bytes.Length,"exact write");Check(FlushFileBuffers(h),"file flush");
    }
    static void VerifyPinned(SafeFileHandle h,string digest,int bytes) {
        Private(h);CheckKind(h,false,null);Require(Size(Stat(h))==(ulong)bytes,"size changed");long pos;Check(SetFilePointerEx(h,0,out pos,0)&&pos==0,"seek exact file");
        byte[] b=new byte[bytes];uint read;Check(ReadFile(h,b,(uint)b.Length,out read,IntPtr.Zero)&&read==b.Length,"exact read");Require(Hash(b)==digest,"digest changed");
    }
    static HashSet<string> Names(SafeFileHandle dir) {
        var names=new HashSet<string>(StringComparer.Ordinal);IntPtr buf=Marshal.AllocHGlobal(65536);bool restart=true;
        try{for(int query=0;query<5;query++){
            IOS io;int status=NtQueryDirectoryFile(dir,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,out io,buf,65536,FileNamesInformation,false,IntPtr.Zero,restart);restart=false;
            if(status==unchecked((int)0x80000006))return names;NtCheck(status,"bounded directory enumeration");
            long used=(long)io.Information.ToUInt64();Require(used>=12&&used<=65536,"enumeration bounds");int at=0;
            while(true){Require(at>=0&&at+12<=used,"directory entry bounds");int next=Marshal.ReadInt32(buf,at),bytes=Marshal.ReadInt32(buf,at+8);Require(bytes>0&&bytes<=510&&(bytes&1)==0&&at+12+bytes<=used,"directory name bounds");string n=Marshal.PtrToStringUni(IntPtr.Add(buf,at+12),bytes/2);
                if(n!="."&&n!=".."){Require(Component(n)&&names.Add(n)&&names.Count<=4,"unexpected directory entries");}
                if(next==0)break;Require(next>=12+bytes&&at+next<used,"directory offset invalid");at+=next;
            }
        }throw new IOException("directory enumeration did not finish");}finally{Marshal.FreeHGlobal(buf);}
    }
    static void MarkDelete(SafeFileHandle h) {
        IntPtr b=Marshal.AllocHGlobal(1);try{Marshal.WriteByte(b,1);Check(SetFileInformationByHandle(h,FileDispositionInfo,b,1),"handle-only delete");}finally{Marshal.FreeHGlobal(b);}
    }
    static bool RenameNoReplace(SafeFileHandle stage,SafeFileHandle parent,string target,out int error) {
        Require(Component(target),"unsafe final component");Require(String.Equals(Path.GetDirectoryName(FinalName(stage)),FinalName(parent),StringComparison.Ordinal),"same-parent rename required");byte[] n=Encoding.Unicode.GetBytes(target);
        // Native FILE_RENAME_INFORMATION x64, same-directory simple name with
        // RootDirectory NULL. Caller retains certified parent and stage handles.
        // https://learn.microsoft.com/windows-hardware/drivers/ddi/ntifs/ns-ntifs-_file_rename_information
        int bytes=24+n.Length+2;IntPtr b=Marshal.AllocHGlobal(bytes);try{for(int i=0;i<bytes;i++)Marshal.WriteByte(b,i,0);Marshal.WriteInt32(b,16,n.Length);Marshal.Copy(n,0,IntPtr.Add(b,20),n.Length);
            IOS ios;int status=NtSetInformationFile(stage,out ios,b,(uint)bytes,FileRenameInformation);error=status<0?(int)RtlNtStatusToDosError(status):0;return status>=0;
        }finally{GC.KeepAlive(parent);Marshal.FreeHGlobal(b);}
    }
    // Self-test only: generate an actual same-directory hardlink from the exact
    // synthetic file handle. Production staging never creates links.
    static void TestOnlyCreateHardlink(SafeFileHandle h,SafeFileHandle parent,string name){
        Require(Component(name)&&String.Equals(Path.GetDirectoryName(FinalName(h)),FinalName(parent),StringComparison.Ordinal),"unsafe fixture hardlink");byte[] n=Encoding.Unicode.GetBytes(name);int bytes=24+n.Length+2;
        IntPtr b=Marshal.AllocHGlobal(bytes);try{for(int i=0;i<bytes;i++)Marshal.WriteByte(b,i,0);Marshal.WriteInt32(b,16,n.Length);Marshal.Copy(n,0,IntPtr.Add(b,20),n.Length);IOS ios;NtCheck(NtSetInformationFile(h,out ios,b,(uint)bytes,FileLinkInformation),"synthetic handle-relative hardlink");}finally{GC.KeepAlive(parent);Marshal.FreeHGlobal(b);}
    }
    // No production activation/recovery or installer entrypoint. This primitive
    // is intended to be called only after independent main consent + pin gates.
    sealed class Stage:IDisposable {
        readonly SafeFileHandle parent,dir;readonly Info identity;readonly string original,target;
        readonly Dictionary<string,SafeFileHandle> files=new Dictionary<string,SafeFileHandle>(StringComparer.Ordinal);
        readonly Dictionary<string,string> hashes=new Dictionary<string,string>(StringComparer.Ordinal);
        readonly Dictionary<string,int> sizes=new Dictionary<string,int>(StringComparer.Ordinal);
        readonly Dictionary<string,Info> identities=new Dictionary<string,Info>(StringComparer.Ordinal);
        bool sealedFiles,promoted,ambiguous,disposed,rolledBack,renameFailed,commitVerified;
        public Stage(SafeFileHandle p,string approvedVersion){parent=p;CheckKind(p,true,null);Private(p);Require(approvedVersion!=null&&Regex.IsMatch(approvedVersion,@"\A[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}(?:-[a-z][a-z0-9-]{0,19})?\z"),"invalid pinned target version");target=approvedVersion;original="stage-"+Guid.NewGuid().ToString("N");dir=CreatePrivate(parent,original,true,false);identity=Stat(dir);}
        public string Original {get{return original;}}
        public SafeFileHandle Handle {get{return dir;}}
        public bool NativeSealed {get{return sealedFiles;}}
        public bool NativePromoted {get{return promoted;}}
        public bool NativeDisposed {get{return disposed;}}
        public bool NativeRolledBack {get{return rolledBack;}}
        public bool NativeRenameFailed {get{return renameFailed;}}
        public bool NativeCommitVerified {get{return commitVerified;}}
        public string Target {get{return target;}}
        public bool MatchesPins(string m,int mb,string e,int eb){return hashes.Count==2&&sizes.Count==2&&hashes[Manifest]==m&&sizes[Manifest]==mb&&hashes[Exe]==e&&sizes[Exe]==eb;}
        public void Write(string name,byte[] bytes,string pin){
            Require(!disposed&&!sealedFiles&&!promoted&&((name==Manifest)||(name==Exe))&&!files.ContainsKey(name),"unapproved stage file");int max=name==Manifest?MAX_MANIFEST:MAX_EXE;
            Require(bytes!=null&&bytes.Length>0&&bytes.Length<=max&&Hash(bytes)==pin,"pin rejected before create");SafeFileHandle h=CreatePrivate(dir,name,false,false);files.Add(name,h);WritePinned(h,bytes,pin,max);hashes.Add(name,pin);sizes.Add(name,bytes.Length);identities.Add(name,Stat(h));
        }
        public void Seal(){
            Require(!disposed&&!sealedFiles&&!promoted&&files.Count==2&&hashes.Count==2,"incomplete stage");Private(dir);CheckKind(dir,true,Stat(parent).Volume);Require(Same(Stat(dir),identity),"stage identity changed");
            HashSet<string> names=Names(dir);Require(names.SetEquals(new[]{Manifest,Exe}),"extra stage file rejected");foreach(string n in files.Keys)VerifyPinned(files[n],hashes[n],sizes[n]);
            Check(FlushFileBuffers(dir),"stage directory flush");sealedFiles=true;
        }
        void VerifyExactChildren(){
            Require(Names(dir).SetEquals(new[]{Manifest,Exe})&&files.Count==2,"stage contents changed");
            foreach(string n in files.Keys){Require(Same(Stat(files[n]),identities[n]),"file identity changed");VerifyPinned(files[n],hashes[n],sizes[n]);}
        }
        void ReopenExactChildren(){
            Require(NativeNameMatchesEitherStageOrFinal(),"stage path ambiguous");Private(dir);CheckKind(dir,true,Stat(parent).Volume);
            foreach(string n in new[]{Manifest,Exe}){SafeFileHandle h=Relative(dir,n,false,ALL,SHARE_READ,OPEN,null);files.Add(n,h);}
            VerifyExactChildren();
        }
        bool NativeNameMatchesEitherStageOrFinal(){return String.Equals(Path.GetDirectoryName(FinalName(dir)),FinalName(parent),StringComparison.Ordinal)&&Same(Stat(dir),identity);}
        public bool Promote(out int error){
            Require(!disposed&&sealedFiles&&!promoted&&!ambiguous&&Component(target)&&target!="."&&target!=original,"invalid promotion");Private(parent);Private(dir);CheckKind(dir,true,Stat(parent).Volume);Require(Same(Stat(dir),identity),"stage changed");VerifyExactChildren();
            // NTFS prohibits directory rename with open descendant handles. The
            // private owner-only directory and its parent stay pinned; close only
            // these two verified child handles, then immediately re-open and verify
            // IDs, ACL and digest on either result. Same-user hostile code can still
            // race a closed child; never consider this proof of activation safety.
            foreach(var pair in files)pair.Value.Dispose();files.Clear();
            bool ok=RenameNoReplace(dir,parent,target,out error);if(!ok){
                try{Require(String.Equals(FinalName(dir),Path.Combine(FinalName(parent),original),StringComparison.Ordinal)&&Same(Stat(dir),identity),"rename ambiguous");ReopenExactChildren();}
                catch{ambiguous=true;throw;}renameFailed=true;return false;
            }
            // From here no rollback/delete by production code even if a check fails.
            promoted=true;
            Require(String.Equals(FinalName(dir),Path.Combine(FinalName(parent),target),StringComparison.Ordinal)&&Same(Stat(dir),identity),"rename confirmation failed");ReopenExactChildren();
            Check(FlushFileBuffers(dir),"promoted directory flush");Check(FlushFileBuffers(parent),"parent directory flush");commitVerified=true;return true;
        }
        public void Rollback(){
            Require(!disposed&&!promoted&&!ambiguous&&Same(Stat(dir),identity)&&String.Equals(FinalName(dir),Path.Combine(FinalName(parent),original),StringComparison.Ordinal),"rollback blocked after possible promotion");Private(dir);CheckKind(dir,true,Stat(parent).Volume);
            foreach(var pair in files){CheckKind(pair.Value,false,identity.Volume);Private(pair.Value);MarkDelete(pair.Value);pair.Value.Dispose();}
            files.Clear();Require(Names(dir).Count==0,"unknown files prohibit rollback");MarkDelete(dir);dir.Dispose();rolledBack=true;disposed=true;
        }
        // Test harness only: removes a successful *synthetic* stage by its own
        // retained handles. Never called by or exposed as production rollback.
        public void TestOnlyCleanSynthetic(){
            Require(!disposed&&promoted&&Same(Stat(dir),identity),"not a promoted synthetic stage");foreach(var pair in files){MarkDelete(pair.Value);pair.Value.Dispose();}files.Clear();Require(Names(dir).Count==0,"unexpected synthetic child");MarkDelete(dir);dir.Dispose();disposed=true;
        }
        public void Dispose(){if(disposed)return;foreach(var pair in files)pair.Value.Dispose();dir.Dispose();disposed=true;}
    }
    static bool IsHash(string s){return s!=null&&Regex.IsMatch(s,@"\A[0-9a-f]{64}\z");}
    static bool IsVersion(string s){return s!=null&&Regex.IsMatch(s,@"\A[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}(?:-[a-z][a-z0-9-]{0,19})?\z");}
    static bool IsOpaque(string s){return s!=null&&Regex.IsMatch(s,@"\A[A-Za-z0-9_-]{1,128}\z");}
    static string HashText(string s){return Hash(Encoding.ASCII.GetBytes(s));}
    static string ClaimName(string consentId){Require(IsOpaque(consentId),"invalid consent ID");return "claim-"+HashText("chatik-device-consent-v1|"+consentId);}
    static byte[] ReadBoundedPrivate(SafeFileHandle h,int max){
        Private(h);CheckKind(h,false,null);ulong len=Size(Stat(h));Require(len>0&&len<=(ulong)max,"bounded journal/file size");
        long pos;Check(SetFilePointerEx(h,0,out pos,0)&&pos==0,"read-only exact seek");byte[] b=new byte[(int)len];uint read;Check(ReadFile(h,b,(uint)b.Length,out read,IntPtr.Zero)&&read==b.Length,"read-only exact bytes");return b;
    }
    sealed class JournalSnapshot {
        public string Claim,Scope,Operation,Version,Archive,ManifestPin,ExePin,State,StageName,LastHash;
        public int ManifestBytes,ExeBytes;public Info StageIdentity;
    }
    // Native durable one-use claim only. The caller must independently verify a
    // real trusted release and owner grant BEFORE constructing this object. The
    // QA CLI cannot grant authorization. Main integration stays unimplemented.
    // A claim filename is keyed solely by opaque consent ID (hashed), not scope;
    // replay under a different profile/digest cannot create another claim. Claim
    // is never deleted/overwritten by production, even if crash leaves it empty.
    sealed class NativeJournal:IDisposable {
        const int Max=8192;
        readonly SafeFileHandle parent,file;readonly Info fileIdentity;readonly JournalSnapshot current;int length;bool disposed;
        public string Name {get{return current.Claim;}}
        public string State {get{return current.State;}}
        static string Seed(string name){return HashText("chatik-install-journal-v1|"+name);}
        public NativeJournal(SafeFileHandle dir,string consentId,string scope,string operation,string version,string archive,string manifestPin,int manifestBytes,string exePin,int exeBytes){
            Private(dir);CheckKind(dir,true,null);Require(IsHash(scope)&&IsOpaque(operation)&&IsVersion(version)&&IsHash(archive)&&IsHash(manifestPin)&&IsHash(exePin)&&manifestBytes>0&&manifestBytes<=MAX_MANIFEST&&exeBytes>0&&exeBytes<=MAX_EXE,"invalid journal scope");
            parent=dir;string name=ClaimName(consentId);current=new JournalSnapshot{Claim=name,Scope=scope,Operation=HashText("chatik-operation-v1|"+operation),Version=version,Archive=archive,ManifestPin=manifestPin,ExePin=exePin,ManifestBytes=manifestBytes,ExeBytes=exeBytes,State="C1",LastHash=Seed(name)};
            file=CreatePrivate(parent,name,false,false);fileIdentity=Stat(file);
            try{AppendRaw(String.Join("|",new[]{"C1",scope,current.Operation,version,archive,manifestPin,exePin,manifestBytes.ToString(CultureInfo.InvariantCulture),exeBytes.ToString(CultureInfo.InvariantCulture)}));}
            catch{file.Dispose();throw;} // keep any partial claim consumed, never remove it
        }
        void AppendRaw(string body){
            Require(!disposed&&Same(Stat(file),fileIdentity)&&Size(Stat(file))==(ulong)length,"journal file changed");Private(file);CheckKind(file,false,Stat(parent).Volume);Private(parent);
            string next=HashText(current.LastHash+"|"+body);byte[] b=Encoding.ASCII.GetBytes(body+"|"+next+"\n");Require(length+b.Length<=Max,"journal capacity");uint written;Check(WriteFile(file,b,(uint)b.Length,out written,IntPtr.Zero)&&written==b.Length,"durable claim write");Check(FlushFileBuffers(file),"durable claim flush");Check(FlushFileBuffers(parent),"journal directory flush");length+=b.Length;current.LastHash=next;
        }
        static string Hex(uint n){return n.ToString("x8",CultureInfo.InvariantCulture);}
        static bool Transition(string before,string after){return before=="C1"&&after=="S1"||before=="S1"&&(after=="S2"||after=="A1")||before=="S2"&&(after=="I1"||after=="A1")||before=="I1"&&(after=="D1"||after=="N1")||before=="N1"&&after=="A1";}
        void Record(string next,Stage stage){
            Require(Transition(current.State,next),"illegal journal transition");
            if(next=="S1"){
                Require(!stage.NativeDisposed&&!stage.NativePromoted&&stage.Target==current.Version&&Regex.IsMatch(stage.Original,@"\Astage-[a-f0-9]{32}\z"),"invalid stage identity");current.StageName=stage.Original;current.StageIdentity=Stat(stage.Handle);
            }else if(next!="A1"){
                Require(!stage.NativeDisposed&&stage.Original==current.StageName&&Same(Stat(stage.Handle),current.StageIdentity),"journal stage identity mismatch");
                if(next=="S2"||next=="I1"||next=="N1"||next=="D1")Require(stage.MatchesPins(current.ManifestPin,current.ManifestBytes,current.ExePin,current.ExeBytes),"stage pins differ from claim");
                if(next=="S2"||next=="I1"||next=="N1")Require(stage.NativeSealed&&!stage.NativePromoted,"unsealed or promoted stage");
                if(next=="N1")Require(stage.NativeRenameFailed,"not-promoted assertion lacks native failure");
                if(next=="D1")Require(stage.NativePromoted&&stage.NativeCommitVerified,"commit lacks verified native promotion");
            }else Require(stage.NativeDisposed&&stage.NativeRolledBack&&!stage.NativePromoted&&stage.Original==current.StageName,"abort requires verified rollback");
            Info i=current.StageIdentity;AppendRaw(String.Join("|",new[]{next,current.StageName,Hex(i.Volume),Hex(i.IndexHigh),Hex(i.IndexLow)}));current.State=next;
        }
        public void StageCreated(Stage s){Record("S1",s);} public void Sealed(Stage s){Record("S2",s);} public void Intent(Stage s){Record("I1",s);} public void Committed(Stage s){Record("D1",s);} public void NotPromoted(Stage s){Record("N1",s);} public void Aborted(Stage s){Record("A1",s);}
        public void TestOnlyCorruptTail(){ byte[] b=Encoding.ASCII.GetBytes("partial");uint written;Check(WriteFile(file,b,(uint)b.Length,out written,IntPtr.Zero)&&written==b.Length,"partial test record");Check(FlushFileBuffers(file),"partial record flush"); }
        static int ParseSize(string s,int max){int n;Require(Int32.TryParse(s,NumberStyles.None,CultureInfo.InvariantCulture,out n)&&n>0&&n<=max&&n.ToString(CultureInfo.InvariantCulture)==s,"journal size syntax");return n;}
        static uint ParseHex(string s){uint n=0;Require(s.Length==8&&UInt32.TryParse(s,NumberStyles.AllowHexSpecifier,CultureInfo.InvariantCulture,out n)&&Hex(n)==s,"journal identity syntax");return n;}
        public static JournalSnapshot Read(SafeFileHandle parent,string consentId){
            Private(parent);string name=ClaimName(consentId);byte[] b;
            using(SafeFileHandle h=Relative(parent,name,false,FILE_LIST|READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ,OPEN,null)){b=ReadBoundedPrivate(h,Max);}
            foreach(byte c in b)Require(c==10||c>=32&&c<=126,"noncanonical journal bytes");string text=Encoding.ASCII.GetString(b);Require(text.EndsWith("\n",StringComparison.Ordinal),"partial journal record");
            string[] lines=text.Substring(0,text.Length-1).Split('\n');Require(lines.Length>=1&&lines.Length<=7,"journal record count");
            JournalSnapshot s=new JournalSnapshot{Claim=name,LastHash=Seed(name)};
            for(int i=0;i<lines.Length;i++){
                string[] f=lines[i].Split('|');int at=lines[i].LastIndexOf('|');Require(at>0&&IsHash(f[f.Length-1])&&HashText(s.LastHash+"|"+lines[i].Substring(0,at))==f[f.Length-1],"journal checksum chain");
                if(i==0){Require(f.Length==10&&f[0]=="C1"&&IsHash(f[1])&&IsHash(f[2])&&IsVersion(f[3])&&IsHash(f[4])&&IsHash(f[5])&&IsHash(f[6]),"claim record invalid");s.State="C1";s.Scope=f[1];s.Operation=f[2];s.Version=f[3];s.Archive=f[4];s.ManifestPin=f[5];s.ExePin=f[6];s.ManifestBytes=ParseSize(f[7],MAX_MANIFEST);s.ExeBytes=ParseSize(f[8],MAX_EXE);}
                else{
                    Require(f.Length==6&&Transition(s.State,f[0])&&Regex.IsMatch(f[1],@"\Astage-[a-f0-9]{32}\z"),"journal transition invalid");Info identity=new Info{Volume=ParseHex(f[2]),IndexHigh=ParseHex(f[3]),IndexLow=ParseHex(f[4])};
                    if(f[0]=="S1"){s.StageName=f[1];s.StageIdentity=identity;}else Require(s.StageName==f[1]&&Same(s.StageIdentity,identity),"journal stage identity changed");s.State=f[0];
                }s.LastHash=f[f.Length-1];
            }return s;
        }
        public void Dispose(){if(!disposed){file.Dispose();disposed=true;}}
    }
    static string ProbeStage(SafeFileHandle parent,string name,JournalSnapshot s,bool verifyFiles){
        try{using(SafeFileHandle d=Relative(parent,name,true,FILE_LIST|READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ|SHARE_WRITE,OPEN,null)){
            Private(d);Require(String.Equals(FinalName(d),Path.Combine(FinalName(parent),name),StringComparison.Ordinal),"stage path changed");if(!Same(Stat(d),s.StageIdentity))return "different";
            if(verifyFiles){Require(Names(d).SetEquals(new[]{Manifest,Exe}),"stage file set changed");using(SafeFileHandle m=Relative(d,Manifest,false,FILE_LIST|READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ,OPEN,null)){VerifyPinned(m,s.ManifestPin,s.ManifestBytes);}using(SafeFileHandle e=Relative(d,Exe,false,FILE_LIST|READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ,OPEN,null)){VerifyPinned(e,s.ExePin,s.ExeBytes);}}
            return "verified";
        }}catch(IOException e){Win32Exception w=e.InnerException as Win32Exception;return w!=null&&(w.NativeErrorCode==2||w.NativeErrorCode==3)?"absent":"unknown";}catch(InvalidDataException){return "unknown";}
    }
    // Read-only observation. Even an exact target after an interrupted intent is
    // not a durable commit authorization. No automatic replay, rollback, adoption
    // or service launch; a separately authorized main recovery decision is needed.
    static string Reconcile(SafeFileHandle parent,JournalSnapshot s){
        Private(parent);if(s.State=="C1")return "claim-consumed-stage-unrecorded";
        string stage=ProbeStage(parent,s.StageName,s,s.State!="S1"&&s.State!="A1"),target=ProbeStage(parent,s.Version,s,s.State!="S1"&&s.State!="A1");
        if(s.State=="S1"&&stage=="verified"&&target=="absent")return "unsealed-stage-review";
        if(s.State=="S2"&&stage=="verified"&&target=="absent")return "sealed-uncommitted";
        if(s.State=="I1"&&stage=="verified"&&target=="absent")return "rename-not-observed";
        if(s.State=="I1"&&stage=="absent"&&target=="verified")return "committed-observed-unrecorded";
        if(s.State=="D1"&&stage=="absent"&&target=="verified")return "committed-observed-inactive";
        if(s.State=="N1"&&stage=="verified"&&(target=="absent"||target=="different"))return "not-promoted-recorded";
        if(s.State=="A1"&&stage=="absent"&&(target=="absent"||target=="different"))return "aborted-recorded";
        return "reconciliation-unknown";
    }
    static void TestOnlyRemoveJournal(SafeFileHandle parent,string consentId){using(SafeFileHandle h=Relative(parent,ClaimName(consentId),false,ALL,SHARE_READ,OPEN,null)){Private(h);MarkDelete(h);}}
    static void TestOnlyRemoveTree(SafeFileHandle parent,string name,JournalSnapshot s){using(SafeFileHandle d=Relative(parent,name,true,ALL,SHARE_READ|SHARE_WRITE,OPEN,null)){
        Private(d);Require(Same(Stat(d),s.StageIdentity)&&Names(d).SetEquals(new[]{Manifest,Exe}),"synthetic cleanup identity");
        foreach(string n in new[]{Manifest,Exe})using(SafeFileHandle h=Relative(d,n,false,ALL,SHARE_READ,OPEN,null)){VerifyPinned(h,n==Manifest?s.ManifestPin:s.ExePin,n==Manifest?s.ManifestBytes:s.ExeBytes);MarkDelete(h);}
        Require(Names(d).Count==0,"synthetic cleanup extra file");MarkDelete(d);
    }}
    static NativeJournal FixtureClaim(SafeFileHandle journal,string consent,string version){
        byte[] m=Encoding.ASCII.GetBytes("synthetic manifest only"),e=Encoding.ASCII.GetBytes("not executable; native staging fixture only");
        return new NativeJournal(journal,consent,HashText("fixture-scope"),"fixture-operation",version,HashText("fixture-archive"),Hash(m),m.Length,Hash(e),e.Length);
    }
    static int JournalTests(SafeFileHandle root){int count=0;
        using(SafeFileHandle journal=CreatePrivate(root,"journal-fixture",true,false)){
            using(NativeJournal claim=FixtureClaim(journal,"consent-claim-only","0.1.1-candidate")){}
            JournalSnapshot snap=NativeJournal.Read(journal,"consent-claim-only");Require(Reconcile(root,snap)=="claim-consumed-stage-unrecorded","claim restart not conservative");count++;
            Require(ExpectReject(delegate{using(NativeJournal again=FixtureClaim(journal,"consent-claim-only","0.1.2-candidate")){} }),"consent scope replay accepted");count++;
            TestOnlyRemoveJournal(journal,"consent-claim-only");
            using(NativeJournal claim=FixtureClaim(journal,"consent-before-rename","0.1.3-candidate"))using(Stage stage=new Stage(root,"0.1.3-candidate")){
                claim.StageCreated(stage);Require(ExpectReject(delegate{claim.Intent(stage);}),"premature intent accepted");count++;Fill(stage);stage.Seal();claim.Sealed(stage);claim.Intent(stage);
                // Simulate process interruption before rename: keep verified staged files.
            }
            snap=NativeJournal.Read(journal,"consent-before-rename");Require(Reconcile(root,snap)=="rename-not-observed","pre-rename recovery incorrect");count++;TestOnlyRemoveTree(root,snap.StageName,snap);TestOnlyRemoveJournal(journal,"consent-before-rename");
            using(NativeJournal claim=FixtureClaim(journal,"consent-after-rename","0.1.4-candidate"))using(Stage stage=new Stage(root,"0.1.4-candidate")){
                claim.StageCreated(stage);Fill(stage);stage.Seal();claim.Sealed(stage);claim.Intent(stage);int error;Require(stage.Promote(out error),"fixture rename failed"); // simulated interruption before commit record
            }
            snap=NativeJournal.Read(journal,"consent-after-rename");Require(Reconcile(root,snap)=="committed-observed-unrecorded","post-rename recovery falsely committed");count++;TestOnlyRemoveTree(root,snap.Version,snap);TestOnlyRemoveJournal(journal,"consent-after-rename");
            using(NativeJournal claim=FixtureClaim(journal,"consent-committed","0.1.5-candidate"))using(Stage stage=new Stage(root,"0.1.5-candidate")){
                claim.StageCreated(stage);Fill(stage);stage.Seal();claim.Sealed(stage);claim.Intent(stage);int error;Require(stage.Promote(out error),"fixture rename failed");claim.Committed(stage);
            }
            snap=NativeJournal.Read(journal,"consent-committed");Require(Reconcile(root,snap)=="committed-observed-inactive","durable inactive commit missing");count++;TestOnlyRemoveTree(root,snap.Version,snap);TestOnlyRemoveJournal(journal,"consent-committed");
            using(NativeJournal claim=FixtureClaim(journal,"consent-aborted","0.1.6-candidate"))using(Stage stage=new Stage(root,"0.1.6-candidate")){
                claim.StageCreated(stage);Fill(stage);stage.Seal();claim.Sealed(stage);stage.Rollback();claim.Aborted(stage);
            }
            snap=NativeJournal.Read(journal,"consent-aborted");Require(Reconcile(root,snap)=="aborted-recorded","abort recovery incorrect");count++;Require(ExpectReject(delegate{using(NativeJournal again=FixtureClaim(journal,"consent-aborted","0.1.6-candidate")){} }),"aborted consent replay accepted");count++;TestOnlyRemoveJournal(journal,"consent-aborted");
            using(NativeJournal claim=FixtureClaim(journal,"consent-corruption","0.1.7-candidate")){claim.TestOnlyCorruptTail();}
            Require(ExpectReject(delegate{NativeJournal.Read(journal,"consent-corruption");}),"partial journal accepted");Require(ExpectReject(delegate{using(NativeJournal again=FixtureClaim(journal,"consent-corruption","0.1.7-candidate")){} }),"corrupt consent replay accepted");count++;TestOnlyRemoveJournal(journal,"consent-corruption");
            Require(Names(journal).Count==0,"journal fixture cleanup incomplete");MarkDelete(journal);
        }return count;
    }
    static bool ExpectReject(Action action){try{action();return false;}catch(IOException){return true;}catch(InvalidDataException){return true;}}
    static void Fill(Stage s){byte[] m=Encoding.ASCII.GetBytes("synthetic manifest only"),e=Encoding.ASCII.GetBytes("not executable; native staging fixture only");s.Write(Manifest,m,Hash(m));s.Write(Exe,e,Hash(e));}
    static bool CreateJunction(SafeFileHandle handle,string target){
        // Isolated fixture only. Mount point target is another owned scratch dir.
        byte[] sub=Encoding.Unicode.GetBytes(@"\??\"+target),print=Encoding.Unicode.GetBytes(target);
        int payload=8+sub.Length+2+print.Length+2;byte[] b=new byte[8+payload];
        Array.Copy(BitConverter.GetBytes(0xa0000003u),0,b,0,4);Array.Copy(BitConverter.GetBytes((ushort)payload),0,b,4,2);
        Array.Copy(BitConverter.GetBytes((ushort)sub.Length),0,b,10,2);Array.Copy(BitConverter.GetBytes((ushort)(sub.Length+2)),0,b,12,2);Array.Copy(BitConverter.GetBytes((ushort)print.Length),0,b,14,2);Array.Copy(sub,0,b,16,sub.Length);Array.Copy(print,0,b,16+sub.Length+2,print.Length);
        uint returned;return DeviceIoControl(handle,0x000900a4,b,(uint)b.Length,IntPtr.Zero,0,out returned,IntPtr.Zero);
    }
    static int RunTest(){
        Require(Environment.Is64BitProcess&&Environment.OSVersion.Platform==PlatformID.Win32NT,"Windows x64 only");string temp=Path.GetFullPath(Path.GetTempPath()).TrimEnd('\\');
        int count=0;bool junctionTest=false,hardlinkTest=false;SafeFileHandle root=null;
        using(Chain chain=new Chain(temp)){
            root=CreatePrivate(chain.Last,"chatik-native-stage-qa-"+Guid.NewGuid().ToString("N"),true,false);
            try{
                Private(root);count++;
                Require(ExpectReject(delegate{using(Stage rejected=new Stage(root,"../Dot")){} }),"unsafe pinned target accepted");count++;
                using(SafeFileHandle foreign=CreatePrivate(root,"foreign-acl",true,true)){Require(ExpectReject(delegate{Private(foreign);}),"foreign ACL accepted");MarkDelete(foreign);count++;}
                using(SafeFileHandle target=CreatePrivate(root,"junction-target",true,false)){
                    using(SafeFileHandle junction=CreatePrivate(root,"junction-fixture",true,false)){
                        if(CreateJunction(junction,FinalName(target))){Require(ExpectReject(delegate{using(SafeFileHandle rejected=Relative(root,"junction-fixture",true,READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ|SHARE_WRITE|SHARE_DELETE,OPEN,null)){} }),"junction open accepted");junctionTest=true;count++;}
                        MarkDelete(junction);
                    }MarkDelete(target);
                }
                // Hardlink test uses two exact scratch names, never user files.
                using(SafeFileHandle file=CreatePrivate(root,"hard-source",false,false)){
                    byte[] data=Encoding.ASCII.GetBytes("synthetic hardlink fixture");WritePinned(file,data,Hash(data),256);TestOnlyCreateHardlink(file,root,"hard-alias");
                    Require(ExpectReject(delegate{CheckKind(file,false,Stat(root).Volume);}),"hardlink identity accepted");
                }
                Require(ExpectReject(delegate{using(SafeFileHandle rejected=Relative(root,"hard-alias",false,READ_ATTR|READ_CONTROL|SYNCHRONIZE,SHARE_READ|SHARE_WRITE|SHARE_DELETE,OPEN,null)){} }),"hardlink open accepted");hardlinkTest=true;count++;
                // Remove only exact synthetic links, checked by relative handles.
                RemoveFixtureLink(root,"hard-source");RemoveFixtureLink(root,"hard-alias");
                using(Stage stage=new Stage(root,"0.1.0-candidate")){
                    Fill(stage);
                    // A second writable opening must fail while pinned file handle exists.
                    Require(ExpectReject(delegate{using(SafeFileHandle rejected=Relative(stage.Handle,Exe,false,ALL,SHARE_READ|SHARE_WRITE|SHARE_DELETE,OPEN,null)){} }),"concurrent write open accepted");count++;
                    using(SafeFileHandle extra=CreatePrivate(stage.Handle,"unexpected.txt",false,false)){Require(ExpectReject(stage.Seal),"extra file accepted");MarkDelete(extra);count++;}
                    stage.Seal();stage.Rollback();
                }
                using(Stage stage=new Stage(root,"0.1.0-candidate")){Require(ExpectReject(delegate{stage.Write("../other",new byte[]{1},Hash(new byte[]{1}));}),"unsafe name accepted");Require(ExpectReject(delegate{stage.Write(Manifest,new byte[]{1},"bad");}),"bad digest accepted");Fill(stage);stage.Seal();stage.Rollback();count+=3;}
                using(SafeFileHandle existing=CreatePrivate(root,"0.1.0-existing",true,false)){
                    Info before=Stat(existing);using(Stage stage=new Stage(root,"0.1.0-existing")){Fill(stage);stage.Seal();int error;Require(!stage.Promote(out error),"overwrote existing target");Require(Same(before,Stat(existing)),"existing target changed");stage.Rollback();count++;}MarkDelete(existing);
                }
                using(Stage stage=new Stage(root,"0.1.0-candidate")){Fill(stage);stage.Seal();int error;Require(stage.Promote(out error),"native rename rejected: "+error);Require(ExpectReject(stage.Rollback),"rollback allowed after promote");stage.TestOnlyCleanSynthetic();count+=2;}
                count+=JournalTests(root);
                Require(Names(root).Count==0,"fixture cleanup incomplete");MarkDelete(root);root.Dispose();root=null;
                Console.WriteLine("native-stage-self-test ok count="+count+" junction="+(junctionTest?"tested":"unavailable")+" hardlink="+(hardlinkTest?"tested":"unavailable"));return 0;
            }finally{if(root!=null)root.Dispose();}
        }
    }
    // Self-test cleanup only, open exact known regular private fixture link with
    // no reparse and verify its name/ACL; no recursive or path-based delete.
    static void RemoveFixtureLink(SafeFileHandle parent,string n){
        IntPtr text=IntPtr.Zero,unp=IntPtr.Zero,raw=IntPtr.Zero;
        try{text=Marshal.StringToHGlobalUni(n);US us=new US();us.Length=(ushort)(n.Length*2);us.MaximumLength=(ushort)(us.Length+2);us.Buffer=text;unp=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(US)));Marshal.StructureToPtr(us,unp,false);
            OA oa=new OA();oa.Length=Marshal.SizeOf(typeof(OA));oa.RootDirectory=parent.DangerousGetHandle();oa.ObjectName=unp;oa.Attributes=OBJ_CASE_INSENSITIVE|OBJ_DONT_REPARSE;IOS ios;
            int status=NtCreateFile(out raw,ALL,ref oa,out ios,IntPtr.Zero,ATTRIBUTE_NORMAL,SHARE_READ|SHARE_WRITE,OPEN,NONDIR|SYNC|OPEN_REPARSE,IntPtr.Zero,0);NtCheck(status,"synthetic fixture link open");using(SafeFileHandle h=new SafeFileHandle(raw,true)){raw=IntPtr.Zero;Info i=Stat(h);Require((i.Attributes&(ATTRIBUTE_DIR|ATTRIBUTE_REPARSE))==0&&i.Volume==Stat(parent).Volume,"unsafe synthetic link");Private(h);Require(String.Equals(FinalName(h),Path.Combine(FinalName(parent),n),StringComparison.Ordinal),"fixture link path mismatch");MarkDelete(h);}
        }finally{GC.KeepAlive(parent);if(raw!=IntPtr.Zero)new SafeFileHandle(raw,true).Dispose();if(unp!=IntPtr.Zero)Marshal.FreeHGlobal(unp);if(text!=IntPtr.Zero)Marshal.FreeHGlobal(text);}
    }
    public static int Main(string[] args){if(args.Length!=1||args[0]!="--self-test")return DevMain(args);try{return RunTest();}catch(Exception e){Console.Error.WriteLine("native-stage-self-test blocked: "+e.Message+(e.InnerException==null?"":" / "+e.InnerException.Message));return 1;}}
}
