"""晨报时钟、归档与去重。服务无网页时也可以运行。"""
import datetime as dt
import re
import threading
from pathlib import Path
from . import reminders
from .errors import ApiError
from .localfiles import atomic,read_json
from .morning import make_issue,render_issue
from .subscriptions import Subscriptions

def build_note(state,date,web_root):
    return render_issue(make_issue(state,date,Path(web_root)))

def _day(key):
    try:
        if not re.fullmatch(r'20[0-9]{2}-[0-9]{2}-[0-9]{2}',key):raise ValueError
        return dt.date.fromisoformat(key)
    except (TypeError,ValueError):
        raise ApiError(400,'晨报日期无效') from None

class MorningDesk:
    def __init__(self,server):
        self.server=server
        self.root=Path(server.store.data_dir)
        self.folder=self.root/'晨报'
        self.path=self.folder/'设置与推送.json'
        self.lock=threading.RLock()
        self.wake=threading.Event()
        self.prefs=read_json(self.path,{'clock':'07:30','native':False,'days':{}})
        self.ready=False
        self.error=''
        self.deferred=None

    def _file(self,key,suffix):
        _day(key)
        p=self.folder/(key+suffix)
        if p.is_symlink() or p.resolve().parent!=self.folder.resolve():raise ApiError(400,'无效晨报文件')
        return p

    def archive(self):
        out=[]
        for p in sorted(self.folder.glob('????-??-??.html'),reverse=True):
            key=p.stem
            try:
                if not self._file(key,'.html').is_file():continue
                day=self.prefs['days'].get(key,{})
                time=day.get('time') or dt.datetime.fromtimestamp(p.stat().st_mtime).strftime('%H:%M')
                out.append(dict(date=key,time=time,title=day.get('title') or '写作晨报'))
            except (ApiError,OSError):pass
        return out

    def issue(self,date):
        news,changes=self.server.sources.context(date)
        used=set();week=set();recent_changes=set()
        for key,row in self.prefs['days'].items():
            if key>=date.isoformat():continue
            links=row.get('urls',[])
            used.update(links)
            if (date-_day(key)).days<7:
                week.update(links)
                recent_changes.update(row.get('changes',[]))
        changes=[s for s in changes if s not in recent_changes]
        data=make_issue(self.server.store.get_state(),date,Path(self.server.web_root),
                        news=news,changes=changes,used=list(used))
        data['news']=data['news'][:max(0,2-len(week))]
        return data

    def day(self,key):
        with self.lock:
            if not self._file(key,'.html').is_file():raise ApiError(404,'未找到这一期晨报')
            return {'issue':read_json(self._file(key,'.json'))}

    def file(self,key):
        with self.lock:
            p=self._file(key,'.html')
            if not p.is_file():raise ApiError(404,'未找到这一期晨报')
            return p.read_bytes()

    def status(self,now=None):
        now=now or dt.datetime.now()
        with self.lock:
            key=now.date().isoformat()
            row=self.prefs['days'].get(key,{})
            return dict(clock=self.prefs['clock'],native=self.prefs['native'],
                        ready=self.ready,delivered=bool(row.get('delivered')),date=key,
                        generated=self._file(key,'.html').is_file(),error=self.error,
                        title=row.get('title',''),autoStart=reminders.startup(self.root),canStart=reminders.available())

    def view(self):
        with self.lock:
            now=dt.datetime.now()
            return dict(**self.status(now),archive=self.archive(),issue=self.issue(now.date()))

    def generate(self,now,*,replace=False):
        with self.lock:
            key=now.date().isoformat()
            html=self._file(key,'.html')
            if html.is_file() and not replace:return False
            issue=self.issue(now.date())
            page=render_issue(issue)
            atomic(self._file(key,'.json'),issue)
            atomic(html,page)
            row=self.prefs['days'].setdefault(key,{})
            row.update(title=issue['tip'][0],time=now.strftime('%H:%M'),
                       changes=list(dict.fromkeys(row.get('changes',[])+issue['changes'])),
                       urls=list(dict.fromkeys(row.get('urls',[])+[x['url'] for x in issue['news']])))
            atomic(self.path,self.prefs)
            self.error=''
            return True

    def configure(self,body):
        if not isinstance(body,dict) or not isinstance(body.get('clock'),str) or not re.fullmatch(
                r'(?:[01]\d|2[0-3]):[0-5]\d',body['clock']) or any(type(body.get(k)) is not bool for k in ('native','autoStart')):
            raise ApiError(400,'请选择有效的时间与开关')
        with self.lock:
            changed=reminders.startup(self.root)!=body['autoStart']
            new={**self.prefs,'clock':body['clock'],'native':body['native']}
            try:
                if changed:reminders.set_startup(self.root,body['autoStart'])
                atomic(self.path,new)
            except OSError:
                raise ApiError(422,'登录启动或设置无法保存，请检查程序路径和资料目录。') from None
            self.prefs=new
            self.error=''
            self.wake.set()
            return {'ok':True}

    def send(self,now):
        key=str(now.date())
        with self.lock:
            if not self.prefs['native'] or not self._file(key,'.html').is_file():return
            row=self.prefs['days'].setdefault(key,{})
            if row.get('attempt') or row.get('delivered'):return
            row['attempt']=now.isoformat(timespec='seconds')
            atomic(self.path,self.prefs)
            msg=row.get('title','今日待办与核对提醒')+' · 点击查看本机晨报'
            ok=reminders.send('栖墨 · 写作晨报',msg,self._file(key,'.html'),Path(self.server.web_root)/'assets'/'qimo.ico')
            if ok:row['delivered']=True
            else:self.error='晨报已归档，系统通知未能发出。可改用浏览器提醒。'
            atomic(self.path,self.prefs)

    def tick(self,now):
        due=dt.datetime.combine(now.date(),dt.time.fromisoformat(self.prefs['clock']))
        # 提前十分钟检查到期的公开来源。晚启动先补查，异常网页不阻塞晨报。
        if now>=due-dt.timedelta(minutes=10):
            started=self.server.sources.scheduled(now)
            if started and now>=due:self.deferred=now
        if now<due:return False
        if self.deferred and self.server.sources.running and (now-self.deferred).total_seconds()<90 and not self.server.sources.data.get('paused'):
            return False
        done=self.generate(now)
        self.send(now)
        return done

def attach(server):
    if not hasattr(server,'sources'):server.sources=Subscriptions(server.store.data_dir)
    if not hasattr(server,'morning'):server.morning=MorningDesk(server)
    return server.morning

def run_once(server,now=None):
    return attach(server).tick(now or dt.datetime.now())

def daily(server):
    stop=threading.Event()
    service=attach(server)
    def work():
        service.ready=True
        try:
            while not stop.is_set():
                try:
                    service.tick(dt.datetime.now())
                except Exception as exc:
                    service.error='定时处理没有完成，原有资料已保留。请检查资料目录后手动生成。'
                    try:atomic(service.root/'briefing-error.log',str(dt.datetime.now())+' '+type(exc).__name__)
                    except OSError:pass
                service.wake.wait(15)
                service.wake.clear()
        finally:service.ready=False
    threading.Thread(target=work,name='qimo-daily',daemon=True).start()
    return stop
