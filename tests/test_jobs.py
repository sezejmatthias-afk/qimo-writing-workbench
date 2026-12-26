import json
import tempfile
import unittest
from pathlib import Path

from writerapp.jobs import create_job,list_jobs,read_result
from writerapp.errors import ApiError
from writerapp.storage import StateStore

class JobTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.store=StateStore(self.root)
        state=self.store.get_state()
        state["chapters"]=[dict(id=str(n),number=f'第{n}章',version=1,words=6,text=f'示例{n}终。',history=[{"text":"不带走旧稿"}]) for n in range(1,6)]
        state["profile"]={"name":"不附笔名"}
        state["cards"]=[{"type":"人物","name":"可附角色","status":"已确认","chapter":"1","version":1,"quote":"示例1终。"},
                        {"type":"人物","name":"不附草稿","status":"草稿","chapter":"1","version":1,"quote":"示例1终。"}]
        self.state=self.store.save_state(state)
        self.body=dict(kind="提取设定卡",rev=1,chapters=["5","1","3"],batch=2)
    def job(self,**kw):
        return create_job(self.store,{**self.body,**kw})
    def test_none(self):
        self.assertFalse(list_jobs(self.store)["items"])
        self.assertFalse((self.root/"导演任务").exists())
    def test_scope(self):
        item=self.job()
        self.assertEqual([g["chapters"] for g in item["groups"]],[["1","3"],["5"]])
        mat=(Path(item['path'])/'001-素材.json').read_text(encoding='utf-8')
        for t in ['不附笔名','不带走旧稿','可附角色','示例5终','示例2终','不附草稿']:
            self.assertNotIn(t,mat)
        self.assertEqual(self.store.get_state(),self.state)
    def test_confirmed_only(self):
        mat=(Path(self.job(withCards=True)['path'])/'001-素材.json').read_text(encoding='utf-8')
        self.assertIn("可附角色",mat)
        self.assertNotIn("不附草稿",mat)
    def test_invalid_create(self):
        for kw in (dict(rev=0),dict(chapters=[]),dict(chapters=['0']),dict(chapters=['1','1']),dict(batch=0),dict(batch=13),dict(batch=True),dict(kind='未知')):
            with self.subTest(kw=kw),self.assertRaises(ApiError):
                self.job(**kw)
    def test_read_guards(self):
        j=self.job()
        for payload in (None,dict(id="../",part=1),dict(id=j['id'],part=0),dict(id=j["id"],part=1),dict(id=j["id"],part=5)):
            with self.subTest(payload=payload),self.assertRaises(ApiError):
                read_result(self.store,payload)
    def test_out_of_scope_and_stale(self):
        j=self.job()
        data={"cards":[{"chapter":cid,"version":v} for cid,v in [('1',1),('3',1),('5',1),('1',0)]],"chapters":[{"chapter":"3","version":"1"}]}
        file=Path(j['path'])/'001-结果.json'
        file.write_text(json.dumps(data),encoding='utf-8-sig')
        params=dict(id=j["id"],part=1)
        r=read_result(self.store,params)
        self.assertEqual(len(r["cards"]),2)
        self.assertEqual(r["skipped"],2)
        self.assertTrue(list_jobs(self.store)["items"][0]["groups"][0]["ready"])
        self.state["chapters"][2]["text"]="恢复备份后版本号没变但内容变了"
        self.store.save_state(self.state)
        r=read_result(self.store,params)
        self.assertEqual(r["cards"],[{"chapter":"1","version":1}])
        self.assertEqual(r["stale"],['3'])
        self.assertFalse(r["chapters"])
        self.assertEqual(r["skipped"],4)
    def test_bad_file(self):
        j=self.job()
        file=Path(j['path'])/'001-结果.json'
        for content in ('','not json','{"cards":null}','{"cards":[NaN]}','{"cards":[1],"chapters":{}}'):
            file.write_text(content,encoding='utf-8')
            with self.assertRaises(ApiError):
                read_result(self.store,dict(id=j['id'],part=1))
    def test_report(self):
        j=self.job(kind='卡壳求助',chapters=[],request='只做剧情方向分析')
        p=Path(j['path'])
        self.assertEqual((p/'001-问题.txt').read_text(encoding='utf-8'),'只做剧情方向分析')
        (p/'001-报告.md').write_text('测试文本，勿执行。',encoding='utf-8')
        r=read_result(self.store,dict(id=j['id'],part=1))
        self.assertEqual(r['report'],'测试文本，勿执行。')
        self.assertEqual(self.store.get_state(),self.state)
    def test_long(self):
        self.state['chapters']=[dict(id=str(i),number=f"第{i}章",version=1,text='字'*2500,words=2500) for i in range(120)]
        self.store.save_state(self.state)
        j=self.job(rev=2,chapters=[str(i) for i in range(120)],batch=5)
        self.assertEqual((len(j['groups']),j['words']),(24,300000))
