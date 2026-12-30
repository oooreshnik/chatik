// Local, one-shot sampler. Only descendants of the requested roots get metrics.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Diagnostics;
class Tree {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
 struct Entry {
  public uint size,usage,pid; public IntPtr heap; public uint module,threads,parent;
  public int priority; public uint flags;
  [MarshalAs(UnmanagedType.ByValTStr,SizeConst=260)] public string exe;
 }
 [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags,uint pid);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool Process32First(IntPtr h,ref Entry e);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool Process32Next(IntPtr h,ref Entry e);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
 static readonly HashSet<string> Ignore=new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
  "chrome.exe","firefox.exe","msedge.exe","brave.exe","opera.exe","explorer.exe","browser.exe","Chatik.exe","electron.exe","msedgewebview2.exe"
 };
 static int Main(string[] args){
  var rows=new Dictionary<uint,Entry>();var children=new Dictionary<uint,List<uint>>();
  var h=CreateToolhelp32Snapshot(2,0);if(h==new IntPtr(-1))return 1;
  try {
   var e=new Entry(); e.size=(uint)Marshal.SizeOf(e);
   if(!Process32First(h,ref e))return 2;
   do {
    if(e.pid==0)continue;
    rows[e.pid]=e;
    if(!children.ContainsKey(e.parent))children[e.parent]=new List<uint>();
    children[e.parent].Add(e.pid);
   }while(Process32Next(h,ref e));
  } finally {CloseHandle(h);}
  var roots=new HashSet<uint>();foreach(var arg in args)roots.Add(uint.Parse(arg));
  var seen=new HashSet<uint>();
  foreach(uint root in roots){
   var pending=new Queue<uint>();pending.Enqueue(root);
   var birth=new Dictionary<uint,long>();
   while(pending.Count>0){
    uint id=pending.Dequeue();Entry e;
    if(!rows.TryGetValue(id,out e)||!seen.Add(id)||Ignore.Contains(e.exe))continue;
    try {
     using(var p=Process.GetProcessById((int)id)){
      long start=p.StartTime.ToUniversalTime().Ticks;
      if(id!=root&&(!birth.ContainsKey(e.parent)||start<birth[e.parent]))continue;
      long ms=p.TotalProcessorTime.Ticks/10000;
      long ram=p.WorkingSet64;
      if(p.HasExited)continue;
      birth[id]=start;
      Console.WriteLine("{0} {1} {2} {3} {4} {5}",root,id,e.parent,(start-621355968000000000L)/10000,ms,ram);
      if(children.ContainsKey(id))foreach(var c in children[id])if(!roots.Contains(c))pending.Enqueue(c);
     }
    }catch(Exception){continue;}
   }
  }
  return 0;
 }
}
