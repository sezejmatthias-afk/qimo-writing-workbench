"""用独立的可见 Edge 读取既定官方公开页面。不读用户的浏览器资料或表单。"""
from contextlib import contextmanager
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit
from .policy import news_items

class CaptureError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status=status

def ensure_open(stop):
    if stop.is_set():raise CaptureError('已停止','用户已停止本次检查。')

def gate_status(url, title, text, code):
    path=urlsplit(url)
    if code==401 or re.search(r'(^|[./_-])(login|signin|passport|sso|auth)([./_-]|$)',(path.hostname or '')+path.path,re.I) or re.search(
        r'请先登[录入]后|需要登录后|登录后才可|请重新登[录入]|^登录[页 ]*[|·-]',title+'\n'+text[:700]):
        return '需登录'
    if code in (403,429) or re.search(r'安全验证|人机验证|请输入验证码|完成验证后|请完成安全|访问过于频繁|访问受限|请拖动滑块|Access Denied|Just a moment|验证码验证', title+' '+text[:260],re.I):
        return '受限'
    if code>=400:return '失败'
    return ''

@contextmanager
def reader(root, *, visible=True):
    """启动参数固定。配置目录与作品数据、日用浏览器配置完全独立。"""
    from playwright.sync_api import sync_playwright
    home=Path(root)/'专用浏览器'
    if home.resolve().parent!=Path(root).resolve():
        raise CaptureError('失败','专用浏览器目录不可用。')
    with sync_playwright() as pw:
        context=pw.chromium.launch_persistent_context(
            str(home),channel='msedge',headless=not visible,accept_downloads=False,
            args=['--no-first-run','--no-default-browser-check','--disable-sync','--disable-background-mode'],
            locale='zh-CN',viewport={'width':1280,'height':844},
            service_workers='block',permissions=[])
        try:
            context.set_default_timeout(4500)
            yield context
        finally:
            try: context.close()
            except Exception:pass

_NEWS_SCRIPT=r"""site=>Array.from(document.links).flatMap(a=>{
  const href=a.href;
  if(site==='fq-news'&&!/article|targetUrl/.test(href))return [];
  if(site==='qd-news'&&!href.includes('/portal/newscontent/'))return [];
  if(site==='jj-news'&&!href.includes('chapterid='))return [];
  const title=(a.innerText||'').split('\n')[0].trim();
  let parent=site==='jj-news'?a.closest('tr'):site==='qd-news'?a.closest('.info'):a.parentElement?.parentElement;
  if(!title||!parent)return [];
  const dates=(parent.innerText||'').match(/20\d\d-\d\d-\d\d/g);
  if(!dates||!dates.length||new Set(dates).size>1 && site==='fq-news')return [];
  return [{title,url:href,date:dates[dates.length-1]}]
}).slice(0,60)"""

def _qd_page(page,stop):
    # 阅文偶尔先显示频道选择器。必须明确选中起点女生，不能沿用默认男频。
    if page.get_by_text('选择平台',exact=True).first.is_visible():
        item=page.locator('.left-logo-desc').filter(has=page.get_by_text('起点',exact=True))
        item.get_by_text('女生',exact=True).click(timeout=3000)
        page.get_by_text('确定',exact=True).click(timeout=3000)
        page.wait_for_timeout(950)
    ensure_open(stop)
    if '起点女生' not in page.locator('.left-menu').inner_text():
        raise CaptureError('失败','未能核实起点女生频道，已跳过本次读取。')
    page.locator('.left-menu').get_by_text('作家福利',exact=True).click()
    frame=None
    for i in range(16):
        page.wait_for_timeout(400)
        ensure_open(stop)
        frames=[f for f in page.frames if f.url.startswith('https://activity.write.qq.com/noah/')]
        if frames and frames[-1].locator('img').count()>0:
            frame=frames[-1]
            break
    if not frame:raise CaptureError('失败','未能找到女频福利图页，请打开官方来源核对。')
    page.wait_for_timeout(700)
    if '起点女生' not in page.locator('.left-menu').inner_text():
        raise CaptureError('失败','页面频道已变动，未保留图片。')
    body=frame.locator('body')
    if gate_status(frame.url, '', body.inner_text(),200):
        raise CaptureError('受限','网页需要人工验证，已停止本轮读取。')
    # 滚动只用于加载平台本身的延迟图片。图片只作快照，绝不做文字识别。
    images=frame.locator('img')
    for index in range(min(images.count(),32)):
        ensure_open(stop)
        image=images.nth(index)
        if not image.is_visible():continue
        image.scroll_into_view_if_needed(timeout=2500)
        page.wait_for_timeout(170)
    # 只检查官网图页中的公开插图。必须全部解码完成，避免懒加载留下空白段。
    frame.wait_for_function("""() => {
        const tiles=[...document.querySelectorAll('.position-container img')];
        return tiles.length>0 && tiles.every(i=>i.complete && i.naturalWidth>0 &&
            i.currentSrc.startsWith('https://noahwriter.yuewen.com/image/'));
    }""",timeout=5500)
    page.wait_for_timeout(1000)
    meta=frame.evaluate("""()=>({
      dimensions:[document.body.scrollWidth,document.body.scrollHeight],
      images:Array.from(document.querySelectorAll('.position-container img')).map(x=>[x.naturalWidth,x.naturalHeight,x.currentSrc.split('?')[0]])
    })""")
    width,height=meta['dimensions']
    if (not meta['images'] or width*height>23000000 or height>26000 or
        not all(w and h and u for w,h,u in meta['images'])):
        raise CaptureError('失败','福利图片未完整载入，保留上次记录。可打开原页人工核对。')
    ensure_open(stop)
    # 截图时让门户站的浮动导航退到图页外，避免遮住条款。比对采用官网图片标识及原始尺寸，
    # 不使用受浏览器视口、缩放和渲染差异影响的截图字节。
    image=body.screenshot(type='jpeg',quality=90,animations='disabled',timeout=11000,
                          style='#j-siteHeader{visibility:hidden!important}')
    signature=json.dumps(meta['images'],ensure_ascii=True,separators=(',',':')).encode('ascii')
    if len(image)<10000 or len(image)>9_000_000:raise CaptureError('失败','未获得完整图片，先保留上次记录。')
    return {'graphic':hashlib.sha256(signature).hexdigest(),'picture':image,'title':'起点女生 · 作家福利图页',
            'text':'起点女生 · 作家福利图页\n本页以图片呈现，金额、门槛、对象和有效期请对照原图核实。'}

def read_page(context,src,stop):
    from playwright.sync_api import Error as PlaywrightError, TimeoutError as WaitTimeout
    page=context.new_page()
    code=0
    page.on('download',lambda d:d.cancel())
    try:
        ensure_open(stop)
        response=page.goto(src.url,wait_until='domcontentloaded',timeout=19000)
        code=response.status if response else 0
        for index in range(22):
            ensure_open(stop)
            page.wait_for_timeout(390)
            try:
                title=page.title()
            except PlaywrightError as exc:
                if any(s in str(exc) for s in ('Execution context was destroyed','because the page is navigating')):continue
                raise
            text=page.locator('body').inner_text(timeout=4500)
            gate=gate_status(page.url,title,text,code)
            if gate in ('需登录','受限'):
                raise CaptureError(gate,'请在专用窗口手动登录或验证。检查已暂停，不会自动重试。完成后请关闭窗口，再手动检查。')
            if gate or urlsplit(page.url).netloc!=urlsplit(src.url).netloc or urlsplit(page.url).scheme!='https':
                raise CaptureError('失败','官方入口没有正常打开，请检查原页，原有快照已保留。')
            if index>=3 and re.search(src.marker,text) and len(text)>75:
                break
        else:
            raise CaptureError('失败','没有找到匹配的官方正文，网页可能已改版。请打开来源或粘贴公开文字。')
        if src.id=='qd-welfare':return _qd_page(page,stop)
        if src.kind=='动态':
            links=page.evaluate(_NEWS_SCRIPT,src.id)
            news=news_items(src,links,dt.date.today())
            if not news:raise CaptureError('失败','未找到同时具有标题、日期和官网链接的公告，保留前次快照。')
            return {'text':'\n'.join(n['date']+'　'+n['title'] for n in news),'title':src.name,'links':links}
        if src.id=='qd-submit':
            text=text[text.index('投稿通道'):] if '投稿通道' in text else text
            text=text.split('帮助中心')[0]
        if src.id=='jj-pay':
            text=text.split('作者大会',1)[-1].split('关于我们')[0]
        if src.id.startswith('fq-'):
            text=text.rsplit('\n作家助手\n',1)[0]
        text=text.strip()
        if len(text)<100 or len(text)>95000 or not re.search(src.marker,text):
            raise CaptureError('失败','正文范围异常，未覆盖上一份快照。请对照原页面。')
        return {'text':text,'title':title or src.name}
    except CaptureError:
        raise
    except WaitTimeout:
        raise CaptureError('失败','等待官方页面超时，未覆盖原有资料。请稍后手动检查。') from None
    except PlaywrightError as exc:
        if not context.pages:raise CaptureError('已停止','专用浏览器已关闭。') from None
        code_hint=re.search(r'net::ERR_[A-Z_]+',str(exc))
        if code_hint:raise CaptureError('失败','连接官方页面失败（'+code_hint.group(0)[5:]+'）。请检查网络后手动刷新。') from None
        if page.is_closed():raise CaptureError('已停止','已关闭检查页面。') from None
        raise CaptureError('失败','网页读取中断，可能发生了跳转或页面改版，请手动检查。') from None
    finally:
        if len(context.pages)>1 and not page.is_closed():
            try:
                if not gate_status(page.url,page.title(),page.locator('body').inner_text(timeout=1200),code):
                    page.close()
            except Exception:pass
