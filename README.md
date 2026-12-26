# 栖墨 · 写作导演工作台

**v0.4.0 · Windows 本机应用**　[下载程序和源码](https://github.com/sezejmatthias-afk/qimo-writing-workbench/releases/tag/v0.4.0)

![栖墨山水插画](web/assets/river.png)

栖墨帮长篇小说作者整理散稿、核对设定、跟踪平台规则和安排更新。正文可以继续在原来的平台编辑器里写。

- **创作**　导入 TXT、DOCX 或粘贴文本，整理章节和人物，按章节查看关系、称谓和时间线，复盘开篇与节奏。
- **运营**　检查起点女生、晋江、番茄的公开来源，比较快照，挑选原句导入待核条款。确认适用条件后再启用。规则提示供作者自查，投稿前请核对官方原文。
- **晨报**　默认在本机服务运行时于每天 07:30 生成 HTML 晨报。晚启动会补当天。自动补查、系统通知、登录启动可分别开启。
- **导演任务夹**　按选定范围生成任务文件，供外部助手处理。结果回到工作台后由作者核对。源码和程序均不含模型权重。

## 直接使用

把 `Qimo-0.4.exe` 放在可写的本机文件夹，双击后等待默认浏览器打开。可以先看示例作品。用「运营中枢 → 规则订阅」检查已启用的来源，再到「晨报与周报」预览或生成今日晨报。联网检查使用本机 Microsoft Edge。遇到验证时由用户在官方页面手动处理。

关闭网页后服务仍会运行。退出或升级前，先在「资料与备份」停止服务，备份数据，再在原目录启动新版本。

## 从源码启动

使用 Windows、Python 3.12 和 PowerShell，在解压后的源码根目录执行以下命令。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe launch.py
```

服务仅监听本机回环地址，默认打开 `http://127.0.0.1:8765/`，端口被占用时改用可用端口。`launch.py` 接受 `--no-open`、`--port` 和 `--data-dir`。Windows 登录启动功能需要使用打包版。

## 数据与隐私

默认的 `data/` 位于启动脚本或 EXE 所在目录，也能通过 `WRITER_DATA_DIR` 指定位置。`--data-dir` 的优先级最高。

- `data/state.json` 保存作品资料。`data/平台订阅` 和 `data/晨报` 保存网页快照和晨报归档。
- `data/专用浏览器` 可能保留登录状态。请勿上传数据目录、私人稿件、平台凭据或实际任务文件。切换数据位置时建议选用仓库外的文件夹。
- 如需交给外部助手处理，请先检查任务包中的选段。工作台可以在没有模型的情况下使用。

## 测试与构建

```powershell
.\.venv\Scripts\python.exe -B -m unittest discover -s tests
.\.venv\Scripts\pyinstaller.exe --onefile --noconsole --name Qimo-0.4 --icon web\assets\qimo.ico --add-data "web;web" --additional-hooks-dir ".\.venv\Lib\site-packages\playwright\_impl\__pyinstaller" launch.py
```

打包结果位于 `dist\Qimo-0.4.exe`。`writerapp/` 包含本机服务与业务逻辑，`web/` 是前端与静态资源，`tests/` 包含自动化测试、验收场景和虚构任务示例。Lucide 图标的许可见 [Lucide-LICENSE.txt](web/assets/Lucide-LICENSE.txt)。
