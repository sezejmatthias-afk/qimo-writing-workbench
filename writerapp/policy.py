"""公开来源、逐字摘录与变更对照。网络只接受这里列出的入口。"""
from dataclasses import dataclass
import datetime as dt
import hashlib
import re
from urllib.parse import urlsplit, parse_qs
from uuid import uuid4

QD, JJ, FQ = '起点女生网', '晋江文学城', '番茄小说'

@dataclass(frozen=True)
class Source:
    id: str
    site: str
    name: str
    url: str
    marker: str
    kind: str = '规则'

CATALOG = (
    Source('qd-welfare', QD, '起点女生 · 作家福利', 'https://write.qq.com/portal/college/editordetail?gender=2&typeid=75437382740452446&idx=75459581413145832', '起点女生'),
    Source('qd-submit', QD, '阅文 · 编辑投稿说明', 'https://write.qq.com/portal/introjection', '投稿作品|上传作品|投稿通道'),
    Source('qd-self', QD, '阅文 · 作家自律公约', 'https://help.yuewen.com/helpcenter/content?siteId=2&cateId=0&qId=10982&from=faq', '作家自律公约|作家公约'),
    Source('qd-news', QD, '阅文 · 官方资讯', 'https://write.qq.com/portal/news', '资讯|阅文', '动态'),
    Source('jj-pay', JJ, '签约作者福利 · 全勤与分成', 'https://www.jjwxc.net/sp/welfare_system/page2.html', '全勤奖|分成优惠'),
    Source('jj-check', JJ, '简易审核标准', 'https://www.jjwxc.net/backend/examineStandard.php', '文案|审核标准'),
    Source('jj-news', JJ, '原创网编辑 · 公告与答疑', 'https://www.jjwxc.net/onebook.php?novelid=2100850', '原创网编辑', '动态'),
    Source('fq-pay', FQ, '帮助中心 · 福利与更新', 'https://fanqienovel.com/writer/zone/help/article', '全勤奖|星火计划|福利介绍'),
    Source('fq-sign', FQ, '帮助中心 · 申请签约', 'https://fanqienovel.com/writer/zone/help/article?rank1=10189&rank2=10190&rank3=0&from=category', '申请签约|签约机会'),
    Source('fq-news', FQ, '作家专区 · 最新公告', 'https://fanqienovel.com/writer/zone/notice', '连载资讯|活动通知|官方课堂', '动态'),
)
SOURCES = {s.id:s for s in CATALOG}

def stable_text(text):
    """保留行内原文，统一换行与行间空白，不把多处内容拼成一句。"""
    out=[]
    for line in text.replace('\r\n','\n').replace('\r','\n').split('\n'):
        t=line.strip()
        if not t or re.match(r'^(北京时间[ \d年月日:]|Copyright ©|沪网文【|京网文[【(（])',t,re.I):
            continue
        if t in ('登录','登入','注册','分享','点击上传','下载作家助手','返回顶部','成为作家'):
            continue
        out.append(t)
    return '\n'.join(out)

_MATCH = (
    ('版权与AI',r'人工智能|生成式|(?<![A-Za-z])AI(?![A-Za-z])|抄袭|版权|著作权|侵权|授权|审核标准|禁止|违规|不得|严禁|不允许|不通过'),
    ('更新要求',r'全勤|日更|字数|断更|停更|请假|有效更新|[0-9千万]+字|入V|上架|更新频率|日发|更文'),
    ('收益福利',r'奖金|福利|收益|分成|稿酬|稿费|打赏|月票|奖励|收入|补贴|买断|结算|保底|支付|提现|星火计划|文以载道'),
    ('签约条款',r'签约|投稿|合同|首发|独家|交叉审核|上传作品|发布作品|作品投稿|实名认证|解约'),
    ('活动任务',r'活动|征文|征稿|参赛|报名|评奖|申报|榜单|奖励计划')
)
def candidates(src, snap):
    """返回候选事实，不自动填金额、限制、有效期、核验状态。"""
    if src.kind!='规则' or snap.get('graphic'):
        return []
    out=[];seen=set()
    for line in snap['text'].splitlines():
        # 长段按原句切分；规则中的引号、数字和单位均原样保留。
        parts=re.split(r'(?<=[。！？])',line) if len(line)>225 else [line]
        for part in parts:
            q=part.strip()
            if not 9<=len(q)<=2500 or q in seen or q.endswith(('？','?','：',':')) or re.search(r'https?://|www\.|验证码|登录密码|客服电话|备案号',q,re.I):
                continue
            group=next((k for k,pattern in _MATCH if re.search(pattern,q,re.I)),None)
            if not group and src.id=='jj-check' and re.match(r'^\d+[.、]',q):
                group='版权与AI'
            if not group:
                continue
            if src.id=='fq-sign' or re.search('签约机会|申请签约|签约申请',q):
                group='签约条款'
            if re.search(r'全勤奖|全勤奖励|奖励金额',q):
                group='收益福利'
            if src.id=='qd-submit' and group!='版权与AI':group='签约条款'
            name=re.sub(r'^(?:[（(]?[一二三四五六七八九十0-9]+[.、）)])[ \t]*','',q)
            name=name[:30].rstrip('。，、！； ') + ('…' if len(name)>30 else '')
            if not name:continue
            seen.add(q)
            out.append(dict(name=name,site=src.site,category=group,quote=q,source=snap['url'],date=snap['date'][:10]))
            if len(out)>=90:return out
    return out

def difference(new, old):
    if not old:
        return [], []
    def missing(a,b):
        lookup=set(b.splitlines())
        return [s for s in dict.fromkeys(a.splitlines()) if s not in lookup][:100]
    return missing(new,old),missing(old,new)

def safe_article(src,url):
    """只保留本站公开文章直链，过滤外部跳转、追踪参数和登录地址。"""
    try:
        u=urlsplit(url)
        if src.id=='fq-news' and u.netloc=='security.zijieapi.com' and u.path=='/api/link':
            u=urlsplit(parse_qs(u.query).get('targetUrl',[''])[0])
        if src.id=='jj-news' and u.scheme in ('http','https') and u.netloc=='www.jjwxc.net' and u.path=='/onebook.php':
            params=parse_qs(u.query)
            n=params.get('chapterid',[''])[0]
            if params.get('novelid')==['2100850'] and re.fullmatch(r'[0-9]{1,5}',n):
                return 'https://www.jjwxc.net/onebook.php?novelid=2100850&chapterid='+n
        if u.scheme!='https':return ''
        if src.id=='fq-news' and u.netloc=='fanqienovel.com' and re.fullmatch('/writer/zone/article/[0-9]+',u.path):
            return 'https://fanqienovel.com'+u.path
        if src.id=='qd-news' and u.netloc=='write.qq.com' and re.fullmatch('/portal/newscontent/[0-9]+',u.path):
            return 'https://write.qq.com'+u.path
    except (ValueError,TypeError,AttributeError):
        pass
    return ''

def news_items(src, links, date):
    entries={}
    for link in links:
        if not isinstance(link,dict):continue
        url=safe_article(src,link.get('url',''))
        title=link.get('title','').strip()
        day=link.get('date','')
        if not url or not title or not 4<=len(title)<=135 or url in entries:continue
        try: printed=dt.date.fromisoformat(day)
        except (ValueError,TypeError):continue
        if printed>date:continue
        entries[url]=dict(url=url,site=src.site,date=day,title=title,text=src.name)
    return sorted(entries.values(),key=lambda x:x['date'],reverse=True)[:25]

def integrate(src, row, result, now):
    manual=result.get('manual',False)
    text=stable_text(result['text'])
    date=now.isoformat(' ',timespec='seconds')
    graphic=result.get('graphic','')
    digest=hashlib.sha256((text+'\n'+graphic).encode('utf-8')).hexdigest()
    old=row.get('snapshots',[])
    latest=old[0] if old else {}
    same=latest.get('digest')==digest and bool(latest.get('manual'))==manual
    current=dict(id=uuid4().hex,date=date,title=result.get('title') or src.name,url=src.url,text=text,
                 manual=manual,digest=digest,graphic=graphic)
    if src.kind=='动态':
        current['news']=news_items(src,result.get('links',[]),now.date())
    if same:
        current['id']=latest['id']
        current['date']=latest['date']
        if manual and src.kind=='动态':current['news']=latest.get('news',[])
    if result.get('picture') or (same and latest.get('picture')):
        current['picture']='/api/sources/picture?id='+src.id+'&snapshot='+current['id']
    row['snapshots']=[current]+(old[1:3] if same else old[:2])
    row['checked']=date
    row['status']='待核对' if manual or graphic else ('未变化' if same else '已更新')
    if not same:
        row['changed']=date
    if graphic:
        row['message']=('图片内容标记未变化。' if same else '已记录女频福利图页。')+'请回看原图，手动补充条款。不识别图片中的数字。'
    elif manual:
        row['message']='来自手动粘贴，仍需对照官方页面核实。'
    elif src.kind=='动态':
        row['message']='识别到 '+str(len(current['news']))+' 条有日期的官方原文链接。'
    else:
        row['message']='与上次正文相同。' if same else ('已记录新旧差异，请逐条核对。' if latest else '首份网页快照已留存，请核对摘录。')
    row['blocked']=False
    if not manual:
        row['success']=date
    return current
