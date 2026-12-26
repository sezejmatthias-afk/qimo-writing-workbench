"""Fixture-only subscription and morning tests. Never uses Edge, a real account or a system notification."""
import datetime as dt
import threading
from types import SimpleNamespace
from contextlib import contextmanager
import unittest
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory

from writerapp import briefing,config
from writerapp.browser import CaptureError,gate_status
from writerapp.errors import ApiError
from writerapp.storage import StateStore
from writerapp.policy import SOURCES,candidates,integrate,news_items,safe_article
from writerapp.subscriptions import Subscriptions

D=dt.datetime(2030,4,5,7,30)

@contextmanager
def offline(root):
    yield SimpleNamespace(pages=[])

class SubscriptionTest(unittest.TestCase):
    def setUp(self):
        f=TemporaryDirectory()
        self.addCleanup(f.cleanup)
        self.root=Path(f.name)
        self.calls=[]
        def fetch(c,s,stop):
            self.calls.append(s.id)
            return {'text':'虚构规则样例，投稿必须附有清单。'}
        self.sub=Subscriptions(self.root,factory=offline,fetch=fetch,delay=0)

    def test_only_catalog(self):
        for payload in ({'ids':['https://example.org']},{'ids':[]},{'ids':[{}]},None):
            with self.assertRaises(ApiError):self.sub.command('run',payload)
        self.assertEqual(self.calls,[])
        self.assertFalse(self.sub.scheduled(D))

    def test_quotes_never_marked_checked(self):
        text='投稿规则测试，签约机会有变化。\n作品发布的字数不可计入奖励。\n网页导航'
        self.sub.command('paste',{'id':'fq-sign','text':text})
        v=self.sub._describe('fq-sign')
        self.assertEqual(len(v['candidates']),2)
        for x in v['candidates']:
            self.assertIn(x['quote'],text)
            self.assertFalse({'checked','minWords','cap'} & x.keys())
            self.assertEqual(x['source'],SOURCES['fq-sign'].url)
        self.assertFalse((self.root/'state.json').exists())

    def test_changes_and_rollover(self):
        for i in range(5):
            self.sub.command('paste',{'id':'jj-pay','text':f'第{i}次虚构更新，签约后可查看福利说明。'})
        last=self.sub._describe('jj-pay')
        self.assertEqual(len(last['snapshots']),3)
        self.assertIn('第4次',last['added'][0])
        self.assertIn('第3次',last['removed'][0])
        self.sub.command('paste',{'id':'jj-pay','text':last['snapshots'][0]['text']})
        self.assertEqual(last['snapshots'],Subscriptions(self.root)._describe('jj-pay')['snapshots'])

    def test_retire_picture_with_snapshot(self):
        for i in range(5):
            self.sub._record('qd-welfare',dict(text='女频原始福利图页',picture=b'jpg'+bytes([i]),graphic=str(i)))
        v=self.sub._describe('qd-welfare')
        self.assertEqual(len(list(self.sub.folder.glob('*.jpg'))),3)
        self.assertFalse(v['candidates'])
        self.assertEqual(self.sub.picture('qd-welfare',v['snapshots'][0]['id']),b'jpg\x04')
        with self.assertRaises(ApiError):self.sub.picture('qd-welfare','../other')
        with self.assertRaises(ApiError):self.sub.picture('qd-welfare','f'*32)

    def test_login_stops_queue_and_auto_retry(self):
        def gated(c,s,stop):
            self.calls.append(s.id)
            raise CaptureError('需登录','需手动登录')
        self.sub.fetch=gated
        self.sub.command('config',{'auto':True,'enabled':['qd-submit','jj-pay']})
        self.assertTrue(self.sub.scheduled(D))
        self.sub.worker.join(2)
        self.assertEqual(self.calls,['qd-submit'])
        self.assertEqual(self.sub._describe('qd-submit')['status'],'需登录')
        self.assertEqual(self.sub._describe('jj-pay')['status'],'已停止')
        self.assertFalse(Subscriptions(self.root).scheduled(D+dt.timedelta(days=32)))

    def test_stop_and_single_writer(self):
        started=threading.Event()
        def slow(c,s,stop):
            started.set()
            stop.wait(2)
            return {'text':'已经中止的结果，不能保存'}
        self.sub.fetch=slow
        self.sub.command('run',{'ids':['jj-pay','jj-check']})
        self.assertTrue(started.wait(1))
        with self.assertRaises(ApiError):self.sub.command('run',{'ids':['qd-submit']})
        self.sub.command('stop',{})
        self.sub.worker.join(2)
        self.assertFalse(self.sub.running)
        self.assertFalse(self.sub._describe('jj-pay')['snapshots'])

    def test_monthly_weekly_cadence(self):
        self.sub.command('config',{'auto':True,'enabled':['fq-news','jj-pay']})
        for k in ('fq-news','jj-pay'):
            self.sub._row(k)['success']=D.isoformat()
        self.assertFalse(self.sub.scheduled(D+dt.timedelta(days=6)))
        self.assertTrue(self.sub.scheduled(D+dt.timedelta(days=7)))
        self.sub.worker.join(2)
        self.assertEqual(self.calls,['fq-news'])
        self.sub._row('fq-news')['success']=(D+dt.timedelta(days=28)).isoformat()
        self.assertTrue(self.sub.scheduled(D+dt.timedelta(days=30)))
        self.sub.worker.join(2)
        self.assertEqual(self.calls,['fq-news','jj-pay'])

    def test_failure_preserves_evidence(self):
        self.sub._record('qd-self',{'text':'请在签约前仔细了解作者诚信公约。'})
        self.sub._failure('qd-self','失败','未读到页面')
        self.assertEqual(len(Subscriptions(self.root)._describe('qd-self')['snapshots']),1)
        self.assertTrue(self.sub._describe('qd-self')['blocked'])

    def test_login_marker_not_just_header(self):
        self.assertFalse(gate_status('https://example.org/a','规则','登录\n注册\n平台规则',200))
        self.assertEqual(gate_status('https://example.org/login','登录','','200'),'需登录')
        self.assertEqual(gate_status('https://example.org/','安全验证','',200),'受限')
        self.assertEqual(gate_status('https://example.org/','','',429),'受限')

    def test_dated_official_only(self):
        src=SOURCES['fq-news']
        link='https://fanqienovel.com/writer/zone/article/15345'
        entry=dict(title='虚构动态标题',date='2030-04-05',url=link)
        links=[entry,dict(entry,url=link+'?user=abc'),dict(entry,url='https://example.org/'),
               dict(entry,url=link+'2',date=''),dict(entry,url=link+'3',date='2030-04-06')]
        self.assertEqual([x['url'] for x in news_items(src,links,D.date())],[link])
        self.assertFalse(safe_article(src,'https://security.zijieapi.com/api/link?targetUrl=http://localhost/a'))
        self.assertFalse(safe_article(src,'https://fanqienovel.com@other.example/writer/zone/article/123'))

class IssueTest(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.store=StateStore(self.root)
        self.server=SimpleNamespace(store=self.store,web_root=config.DEFAULT_WEB_ROOT)
        self.desk=briefing.attach(self.server)

    def test_late_day_and_custom_time(self):
        self.desk.configure({'autoStart':False,'native':False,'clock':'10:45'})
        self.assertFalse(self.desk.tick(D))
        self.assertTrue(self.desk.tick(D.replace(hour=21)))
        self.assertFalse(self.desk.tick(D.replace(hour=22)))
        self.assertEqual(len(self.desk.archive()),1)
        with self.assertRaises(ApiError):self.desk.configure({'autoStart':False,'native':False,'clock':'25:15'})

    def test_news_delivery_window_and_reload(self):
        state=self.store.get_state()
        state['notices']=[dict(title='示例动态'+str(n),url='https://example.org/'+str(n),date=str(D.date())) for n in range(4)]
        self.store.save_state(state)
        self.desk.tick(D)
        self.assertEqual(len(self.desk.day(str(D.date()))['issue']['news']),2)
        again=briefing.MorningDesk(self.server)
        self.assertEqual(again.issue(D.date()+dt.timedelta(1))['news'],[])
        self.assertEqual(len(again.issue(D.date())['news']),2)

    def test_preview_never_replaces_archive(self):
        self.desk.tick(D)
        key=str(D.date())
        html=self.desk.file(key)
        state=self.store.get_state()
        state['tasks']=[dict(title='新任务测试',date=key)]
        self.store.save_state(state)
        self.assertIn('新任务测试',self.desk.issue(D.date())['tasks'])
        self.assertEqual(self.desk.file(key),html)
        self.desk.generate(D,replace=True)
        self.assertNotEqual(self.desk.file(key),html)
        with self.assertRaises(ApiError):self.desk.file('../state.json')
        with self.assertRaises(ApiError):self.desk.day('2030-02-30')

    def test_reminder_once_even_after_rebuild(self):
        self.desk.prefs['native']=True
        with patch('writerapp.reminders.send',return_value=True) as send:
            self.desk.tick(D)
            self.desk.generate(D,replace=True)
            self.desk.tick(D.replace(hour=13))
            self.assertTrue(self.desk.status(D)['delivered'])
            briefing.MorningDesk(self.server).tick(D.replace(hour=22))
            self.assertEqual(send.call_count,1)

    def test_native_failure_does_not_repeat(self):
        self.desk.prefs['native']=True
        with patch('writerapp.reminders.send',return_value=False) as send:
            self.desk.tick(D)
            self.desk.tick(D.replace(hour=21))
            self.assertFalse(self.desk.status(D)['delivered'])
            self.assertEqual(send.call_count,1)
            self.assertTrue(self.desk.file(str(D.date())))
    def test_no_repeat_change_summary(self):
        with patch.object(self.server.sources,'context',return_value=([],['一条测试变化'])):
            self.desk.tick(D)
            self.assertEqual(self.desk.day(str(D.date()))['issue']['changes'],['一条测试变化'])
            self.assertFalse(self.desk.issue(D.date()+dt.timedelta(1))['changes'])
            self.assertEqual(self.desk.issue(D.date())['changes'],['一条测试变化'])

    def test_opt_in_startup_only(self):
        with patch('writerapp.reminders.startup',return_value=False), patch('writerapp.reminders.set_startup') as register:
            self.desk.configure({'autoStart':False,'native':False,'clock':'07:45'})
            register.assert_not_called()
            self.desk.configure({'autoStart':True,'native':False,'clock':'07:45'})
            register.assert_called_once_with(self.root,True)
        with patch('writerapp.reminders.startup',return_value=True), patch('writerapp.reminders.set_startup') as unregister:
            self.desk.configure({'autoStart':False,'native':False,'clock':'07:45'})
            unregister.assert_called_once_with(self.root,False)

    def test_legacy_03_archive(self):
        self.desk.folder.mkdir(exist_ok=True)
        (self.desk.folder/'2026-12-01.html').write_text('旧版离线文件',encoding='utf-8')
        self.assertIsNone(self.desk.day('2026-12-01')['issue'])
        self.assertEqual(self.desk.file('2026-12-01').decode(),'旧版离线文件')
        self.assertEqual(self.desk.archive()[0]['date'],'2026-12-01')
