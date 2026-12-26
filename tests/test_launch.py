import datetime as dt
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

from writerapp import config
from writerapp.briefing import run_once
from writerapp.storage import StateStore

class DesktopTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.store = StateStore(self.root)
        self.server = SimpleNamespace(store=self.store, web_root=config.DEFAULT_WEB_ROOT)

    def test_clock_and_late_start(self):
        self.assertFalse(run_once(self.server, dt.datetime(2030, 2, 4, 7, 29)))
        self.assertTrue(run_once(self.server, dt.datetime(2030, 2, 4, 7, 30)))
        self.assertFalse(run_once(self.server, dt.datetime(2030, 2, 4, 10)))
        self.assertTrue(run_once(self.server, dt.datetime(2030, 2, 5, 23, 35)))
        self.assertEqual(len(list((self.root / '晨报').glob('*.html'))), 2)

    def test_html_data_escaping(self):
        state = self.store.get_state()
        state['profile'] = {'stage': '改文整合', 'target': 1589}
        state['tasks'] = [{'title': '<script>测试</script>', 'date':'2030-02-04'},
                          {'title': '明日任务', 'date':'2030-02-05'}]
        self.store.save_state(state)
        run_once(self.server, dt.datetime(2030, 2, 4, 8))
        data = (self.root / '晨报' / '2030-02-04.html').read_text(encoding='utf-8')
        self.assertIn('&lt;script&gt;', data)
        self.assertNotIn('明日任务', data)
        self.assertNotIn('<script>', data)
        self.assertIn('1589', data)

    def test_missing_main_keeps_mirror(self):
        state = self.store.get_state()
        state['chapters'] = [{'number': '第一章', 'text':'本地临时测试'}]
        before = self.store.save_state(state)
        # 仅移动本测试的临时状态文件，模拟主数据丢失
        self.store.state_path.rename(self.root / 'moved.json')
        after = StateStore(self.root).get_state()
        self.assertEqual(before, after)
        self.assertEqual(self.store.get_state(), before)
