// Windows 10+ launcher. The only writable grant is on a disposable copy, never on a user's directory.
using System;
using System.IO;
using System.Text;
using System.Runtime.InteropServices;
using System.ComponentModel;
using System.Security.AccessControl;
using System.Security.Principal;

class ProjectProcess {
    const string Kernel = "kernel32.dll";
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int CreateAppContainerProfile(string name, string display, string desc, IntPtr capabilities, int count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode)] static extern int DeleteAppContainerProfile(string name);
    [DllImport("advapi32.dll")] static extern IntPtr FreeSid(IntPtr sid);
    [DllImport(Kernel, SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport(Kernel, SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
    [DllImport(Kernel, SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr bytes);
    [DllImport(Kernel, SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list, int flags, IntPtr attr, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
    [DllImport(Kernel, CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string app, StringBuilder line, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref Startup startup, out ProcessInfo process);
    [DllImport(Kernel)] static extern uint WaitForSingleObject(IntPtr handle, uint time);
    [DllImport(Kernel)] static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
    [DllImport(Kernel)] static extern IntPtr GetStdHandle(int id);
    [DllImport(Kernel,SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
    [DllImport(Kernel)] static extern bool CloseHandle(IntPtr handle);
    [StructLayout(LayoutKind.Sequential)] struct Limits {
        public long perProcess, perJob;
        public uint flags;
        public UIntPtr minSize, maxSize;
        public uint active;
        public UIntPtr affinity;
        public uint priority, scheduling;
        public long a,b,c,d,e,f;
        public UIntPtr processMemory,jobMemory,peakProcess,peakJob;
    }
    [StructLayout(LayoutKind.Sequential)] struct Startup {
        public int cb;
        public IntPtr reserved, desktop, title;
        public int x,y,w,h,cols,rows,fill,flags;
        public short show, reservedSize;
        public IntPtr reservedData, input, output, error, list;
    }
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo { public IntPtr process,thread; public int pid,tid; }
    [StructLayout(LayoutKind.Sequential)] struct Caps { public IntPtr sid, caps; public int count,reserved; }
    [StructLayout(LayoutKind.Sequential)] struct Entry { public IntPtr sid; public int attr; }
    static IntPtr Pack(object data) {
        IntPtr mem = Marshal.AllocHGlobal(Marshal.SizeOf(data));
        Marshal.StructureToPtr(data,mem,false);
        return mem;
    }
    static void Check(bool ok) { if(!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }
    static void Attribute(IntPtr list, int id, object data) {
        Check(UpdateProcThreadAttribute(list,0,(IntPtr)id,Pack(data),(IntPtr)Marshal.SizeOf(data),IntPtr.Zero,IntPtr.Zero));
    }
    static IntPtr Std(int id) {
        IntPtr h=GetStdHandle(id);
        Check(SetHandleInformation(h,1,1));
        return h;
    }
    static int Main(string[] args) {
        string profile=null;
        IntPtr sid=IntPtr.Zero;
        IntPtr job=IntPtr.Zero;
        try {
            var parent = System.Diagnostics.Process.GetProcessById(int.Parse(args[4]));
            var cancelPath = Path.Combine(Environment.CurrentDirectory, "cancel");
            if(args[0]!="project" && args[0]!="full") return 125;
            bool isolated=args[0]=="project";
            var startup = new Startup { cb=Marshal.SizeOf(typeof(Startup)), flags=256, input=Std(-10),output=Std(-11),error=Std(-12) };
            IntPtr bytes=IntPtr.Zero;
            int count=isolated?3:2;
            InitializeProcThreadAttributeList(IntPtr.Zero,count,0,ref bytes);
            startup.list=Marshal.AllocHGlobal(bytes);
            Check(InitializeProcThreadAttributeList(startup.list,count,0,ref bytes));
            IntPtr handles=Marshal.AllocHGlobal(IntPtr.Size*3);
            Marshal.Copy(new [] { startup.input, startup.output, startup.error },0,handles,3);
            Check(UpdateProcThreadAttribute(startup.list,0,(IntPtr)0x20002,handles,(IntPtr)(IntPtr.Size*3),IntPtr.Zero,IntPtr.Zero));
            job=CreateJobObject(IntPtr.Zero,null);
            Check(job!=IntPtr.Zero);
            var limits=new Limits { flags=0x2000 }; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            Check(SetInformationJobObject(job,9,ref limits,Marshal.SizeOf(limits)));
            Attribute(startup.list,0x2000D,job);
            if(isolated) {
                string name="Faber.Run."+Guid.NewGuid().ToString("N");
                Marshal.ThrowExceptionForHR(CreateAppContainerProfile(name,name,name,IntPtr.Zero,0,out sid));
                profile=name;
                var acl=Directory.GetAccessControl(args[1]);
                acl.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(sid),FileSystemRights.Modify,
                    InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));
                Directory.SetAccessControl(args[1],acl);
                var internet=new SecurityIdentifier("S-1-15-3-1");
                byte[] buffer=new byte[internet.BinaryLength];
                internet.GetBinaryForm(buffer,0);
                var cap=Marshal.AllocHGlobal(buffer.Length);
                Marshal.Copy(buffer,0,cap,buffer.Length);
                Attribute(startup.list,0x20009,new Caps {sid=sid,caps=Pack(new Entry {sid=cap,attr=4}),count=1});
            }
            ProcessInfo pi;
            if (parent.HasExited || File.Exists(cancelPath)) return 130;
            string shell=Path.Combine(Environment.SystemDirectory,"cmd.exe");
            var line=new StringBuilder("\""+shell+"\" /d /s /c \""+args[3]+"\"");
            Check(CreateProcess(shell,line,IntPtr.Zero,IntPtr.Zero,true,0x08080000,IntPtr.Zero,Path.GetFullPath(args[2]),ref startup,out pi));
            CloseHandle(pi.thread);
            uint wait;
            while ((wait=WaitForSingleObject(pi.process,100))==258) {
                if(parent.HasExited || File.Exists(cancelPath)) return 130;
            }
            Check(wait==0);
            uint status;
            Check(GetExitCodeProcess(pi.process,out status));
            CloseHandle(pi.process);
            return unchecked((int)status);
        } catch(Exception ex) {
            Console.Error.WriteLine("Faber launcher: "+ex.Message);
            return 125;
        } finally {
            if(job!=IntPtr.Zero) CloseHandle(job);
            if(profile!=null) DeleteAppContainerProfile(profile);
            if(sid!=IntPtr.Zero) FreeSid(sid);
        }
    }
}
