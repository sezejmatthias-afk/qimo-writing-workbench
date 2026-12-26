"""订阅检查使用独立队列和文件，不改动作者确认的状态。"""
from copy import deepcopy
import datetime as dt
import json
from pathlib import Path
import threading
import re

from .browser import reader,read_page,CaptureError
from .localfiles import atomic,read_json
from .errors import ApiError
from .policy import SOURCES,difference,candidates,integrate

def _stamp():
    return dt.datetime.now().isoformat(' ',timespec='seconds')

def _ids(value):
    if not isinstance(value,list) or len(value)>len(SOURCES) or not all(isinstance(x,str) and x in SOURCES for x in value):
        raise ApiError(400,'请选择预设的公开来源')
    return list(dict.fromkeys(value))

def _period(key):
    return 7 if SOURCES[key].kind=='动态' else 30

def _next(key,row):
    if row.get('blocked'):return ''
    last=row.get('success')
    if not last:return ''
    return str(dt.date.fromisoformat(last[:10])+dt.timedelta(days=_period(key)))

class Subscriptions:
    def __init__(self,root,*,factory=reader,fetch=read_page,delay=2.6):
        self.root=Path(root)
        self.folder=self.root/'平台订阅'
        self.path=self.folder/'订阅.json'
        self.lock=threading.RLock()
        self.factory=factory
        self.fetch=fetch
        self.delay=delay
        self.stop=threading.Event()
        self.worker=None
        self.active=''
        self.running=False
        self.waiting=[]
        self.data=read_json(self.path,{'auto':False,'enabled':list(SOURCES),'rows':{}})
        for row in self.data['rows'].values():
            if row.get('status') in ('等待','检查中'):
                row.update(status='已停止',message='上次检查中断，请手动重试。',blocked=True)

    def _flush(self):
        atomic(self.path,self.data)

    def _row(self,key):
        return self.data['rows'].setdefault(key,{})

    def _describe(self,key):
        s=SOURCES[key]
        row=self._row(key)
        snapshots=deepcopy(row.get('snapshots',[]))
        latest=snapshots[0] if snapshots else {}
        old=snapshots[1] if len(snapshots)>1 else {}
        added,removed=difference(latest.get('text',''),old.get('text',''))
        status=row.get('status','未检查')
        if key in self.waiting:status='等待'
        elif self.active==key:status='检查中'
        selected=key in self.data['enabled']
        return dict(id=key,site=s.site,url=s.url,name=s.name,kind=s.kind,enabled=selected,
                    status=status,checked=row.get('checked',''),message=row.get('message',''),
                    next=_next(key,row) if self.data['auto'] and selected and not self.data.get('paused') else '',
                    snapshots=snapshots, candidates=candidates(s,latest) if latest else [],
                    added=added,removed=removed,news=latest.get('news',[]),blocked=row.get('blocked',False))
    def view(self):
        with self.lock:
            return dict(running=self.running,auto=self.data['auto'],paused=self.data.get('paused',''),
                        items=[self._describe(k) for k in SOURCES])
    def context(self,day):
        news=[]; changes=[]
        with self.lock:
            for key,s in SOURCES.items():
                if key not in self.data['enabled']:continue
                row=self._row(key)
                latest=next(iter(row.get('snapshots',[])),{})
                if s.kind=='动态':
                    news.extend(latest.get('news',[]))
                label=s.site+' · '+s.name
                if row.get('blocked'):
                    changes.append(label+' 上次检查未完成，请手动复查。')
                elif s.kind=='规则' and row.get('changed') and 0<=(day-dt.date.fromisoformat(row['changed'][:10])).days<=6:
                    mark='有变动' if len(row['snapshots'])>1 else '已收录'
                    changes.append(row['changed'][:10]+' · '+label+' '+mark+'，请核对'+('原图。' if latest.get('graphic') else '原文。'))
        return news,changes

    def _picture_path(self,key,sid):
        if key!='qd-welfare' or not re.fullmatch('[0-9a-f]{32}',sid or ''):
            raise ApiError(400,'图片编号无效')
        return self.folder/(key+'-'+sid+'.jpg')

    def picture(self,key,sid):
        with self.lock:
            path=self._picture_path(key,sid)
            if not any(x.get('id')==sid and x.get('picture') for x in self._row(key).get('snapshots',[])):
                raise ApiError(404,'没有这张图页快照')
            if path.is_symlink() or not path.is_file() or path.resolve().parent!=self.folder.resolve():
                raise ApiError(404,'图片快照不可用')
            return path.read_bytes()

    def _record(self,key,result):
        with self.lock:
            row=self._row(key)
            before=deepcopy(row)
            new=integrate(SOURCES[key],row,result,dt.datetime.now())
            try:
                if result.get('picture'):
                    path=self._picture_path(key,new['id'])
                    if not path.exists():
                        path.parent.mkdir(parents=True,exist_ok=True)
                        with path.open('xb') as f:f.write(result['picture'])
                self._flush()
            except Exception:
                self.data['rows'][key]=before
                raise
            kept={s['id'] for s in row['snapshots']}
            for s in before.get('snapshots',[]):
                if s.get('picture') and s['id'] not in kept:
                    try:
                        old=self._picture_path(key,s['id'])
                        if not old.is_symlink() and old.resolve().parent==self.folder.resolve():
                            old.unlink(missing_ok=True)
                    except OSError:pass

    def _failure(self,key,status,message):
        with self.lock:
            row=self._row(key)
            row.update(checked=_stamp(),status=status,message=message,blocked=True)
            if status in ('需登录','受限','已停止'):self.data['paused']=key
            self._flush()

    def command(self,action,body):
        if not isinstance(body,dict):raise ApiError(400,'请求格式错误')
        with self.lock:
            if action=='stop':
                if self.running:
                    self.stop.set()
                    self.data['paused']=self.active or 'stopped'
                    self._flush()
                return {'ok':True}
            if self.running:raise ApiError(423,'正在检查，请等本轮结束或先停止')
            if action=='run':
                ids=_ids(body.get('ids'))
                if not ids:raise ApiError(400,'请至少选择一个来源')
                if self.data.get('paused') in (None,'','stopped',*ids):
                    self.data['paused']=''
                self._begin(ids)
            elif action=='config':
                if type(body.get('auto')) is not bool:raise ApiError(400,'请确认订阅开关')
                enabled=_ids(body.get('enabled'))
                if body['auto'] and not enabled:raise ApiError(400,'请先选择要订阅的来源')
                self.data.update(auto=body['auto'],enabled=enabled)
                if self.data.get('paused') not in enabled:self.data['paused']=''
                self._flush()
            elif action=='paste':
                key=_ids([body.get('id')])[0]
                t=body.get('text')
                if not isinstance(t,str) or not 8<=len(t.strip())<=95000:
                    raise ApiError(400,'请粘贴 8 到 95000 字的公开正文')
                self._record(key,dict(text=t,manual=True,title=SOURCES[key].name+' · 手动补充'))
            else:raise ApiError(404,'不存在该操作')
        return {'ok':True}

    def scheduled(self,now):
        with self.lock:
            if not self.data['auto'] or self.running or self.data.get('paused'):return False
            d=str(now.date())
            ids=[k for k in SOURCES if k in self.data['enabled'] and not self._row(k).get('blocked') and
                 (_next(k,self._row(k)) or d)<=d]
            if not ids:return False
            self._begin(ids)
            return True

    def _begin(self,ids):
        self.running=True
        self.stop.clear()
        self.waiting=ids[:]
        self.worker=threading.Thread(target=self._work,name='qimo-platforms',daemon=True)
        self.worker.start()

    def _work(self):
        try:
            with self.factory(self.root) as browser:
                while self.waiting and not self.stop.is_set():
                    with self.lock:
                        key=self.active=self.waiting.pop(0)
                        self._row(key).update(status='检查中',message='正在读取公开内容。')
                        self._flush()
                    try:
                        result=self.fetch(browser,SOURCES[key],self.stop)
                        if self.stop.is_set():raise CaptureError('已停止','本次已取消。')
                        self._record(key,result)
                    except CaptureError as e:
                        self._failure(key,e.status,str(e))
                        if e.status in ('需登录','受限','已停止'):
                            self.active=''
                            if e.status!='已停止':
                                # 只等待用户操作，不重发页面请求、不接触表单或验证码。
                                for _ in range(360):
                                    if self.stop.wait(.5) or not browser.pages:break
                                    try:browser.pages[-1].wait_for_timeout(20)
                                    except Exception:break
                            break
                    except Exception:
                        self._failure(key,'失败','当前内容读取失败。请打开原页查看或手动补充。')
                    finally:
                        with self.lock:self.active=''
                    if self.waiting:self.stop.wait(self.delay)
        except Exception:
            with self.lock:
                for key in self.waiting[:]:
                    self._failure(key,'失败','专用 Edge 启动失败或窗口被关闭。请确认已安装 Edge，关闭旧的专用窗口再试。')
                self.waiting.clear()
        finally:
            with self.lock:
                for key in self.waiting:
                    self._row(key).update(status='已停止',message='本轮中止，未读取此来源。')
                self.active=''
                self.waiting=[]
                self.running=False
                self._flush()

    def close(self):
        self.stop.set()
        if self.worker and self.worker.is_alive():self.worker.join(timeout=6)
