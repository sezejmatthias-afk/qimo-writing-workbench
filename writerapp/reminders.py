"""Windows 登录启动与本机提醒。只响应作者在设置里主动勾选的选项。"""
from pathlib import Path
import os
import sys
import hashlib
import subprocess
import threading
import time

def available():
    return sys.platform=='win32' and bool(getattr(sys,'frozen',False))

def _name(root):
    path=os.path.normcase(str(Path(root).resolve()))
    return 'Qimo_Morning_'+hashlib.sha256(path.encode('utf-8')).hexdigest()[:16]

def _command(root):
    return subprocess.list2cmdline([str(Path(sys.executable).resolve()),'--no-open','--data-dir',str(Path(root).resolve())])

RUN_KEY=r'Software\Microsoft\Windows\CurrentVersion\Run'

def startup(root):
    if not available():return False
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,RUN_KEY) as key:
            return winreg.QueryValueEx(key,_name(root))[0]==_command(root)
    except OSError:return False

def set_startup(root,enabled):
    if not available():
        if enabled:raise OSError('本机启动只支持打包的 Windows 程序')
        return
    import winreg
    cmd=_command(root)
    if enabled and len(cmd)>258:raise OSError('程序路径过长')
    if enabled==startup(root):return
    with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER,RUN_KEY,0,winreg.KEY_SET_VALUE) as key:
        if enabled:winreg.SetValueEx(key,_name(root),0,winreg.REG_SZ,cmd)
        else:
            try:winreg.DeleteValue(key,_name(root))
            except FileNotFoundError:pass

def send(title,message,html,icon):
    """在临时通知区域图标上发送原生提醒。记录系统接收请求，不推测用户阅读状态。"""
    if sys.platform!='win32':return False
    accepted=threading.Event()
    def worker():
        import win32api,win32con,win32gui
        module=win32api.GetModuleHandle(None)
        cb=win32con.WM_USER+73
        name='QimoMorning_'+str(os.getpid())
        hwnd=None
        handle=None
        def on_click(hwnd,msg,w,l):
            if l==win32con.WM_USER+5 and Path(html).is_file():
                os.startfile(str(html))
            return 0
        wc=win32gui.WNDCLASS()
        wc.hInstance=module
        wc.lpszClassName=name
        wc.lpfnWndProc={cb:on_click}
        try:
            atom=win32gui.RegisterClass(wc)
            hwnd=win32gui.CreateWindow(atom,'栖墨',0,0,0,0,0,0,0,module,None)
            handle=win32gui.LoadImage(0,str(icon),win32con.IMAGE_ICON,0,0,win32con.LR_LOADFROMFILE|win32con.LR_DEFAULTSIZE)
            flags=win32gui.NIF_ICON|win32gui.NIF_TIP|win32gui.NIF_MESSAGE
            win32gui.Shell_NotifyIcon(win32gui.NIM_ADD,(hwnd,1,flags,cb,handle,'栖墨 · 写作晨报'))
            win32gui.Shell_NotifyIcon(win32gui.NIM_MODIFY,
                (hwnd,1,flags|win32gui.NIF_INFO,cb,handle,'栖墨',message[:210],12000,title[:48],win32gui.NIIF_INFO))
            accepted.set()
            until=time.monotonic()+22
            while time.monotonic()<until:
                win32gui.PumpWaitingMessages()
                time.sleep(.1)
        finally:
            if hwnd:
                try:win32gui.Shell_NotifyIcon(win32gui.NIM_DELETE,(hwnd,1))
                except Exception:pass
                win32gui.DestroyWindow(hwnd)
            if handle:win32gui.DestroyIcon(handle)
            try:win32gui.UnregisterClass(name,module)
            except Exception:pass
    threading.Thread(target=worker,name='qimo-reminder',daemon=True).start()
    return accepted.wait(3)
