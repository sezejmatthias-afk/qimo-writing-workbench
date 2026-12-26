"""全局路径与限额配置。

数据目录优先取环境变量 WRITER_DATA_DIR，否则取项目根目录下的 data/。
所有网络输入都有上限，防止本机单人使用时被异常输入卡死。
"""
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = PROJECT_ROOT / "data"
DEFAULT_WEB_ROOT = PROJECT_ROOT / "web"
ENV_DATA_DIR = "WRITER_DATA_DIR"

# ---- HTTP 层 ----
MAX_BODY_BYTES = 64 * 1024 * 1024          # 任何 JSON 请求体的硬上限

# ---- 状态持久化 ----
MAX_STATE_BYTES = 48 * 1024 * 1024         # /api/state 提交体上限
MAX_BACKUPS = 40                           # 轮换备份保留份数

# ---- 导入 ----
MAX_IMPORT_BYTES = 16 * 1024 * 1024        # base64 解码后的文件上限
MAX_IMPORT_TEXT_CHARS = 8_000_000          # 直接贴文字的上限
DOCX_MAX_ZIP_BYTES = 32 * 1024 * 1024
DOCX_MAX_UNCOMPRESSED = 128 * 1024 * 1024
DOCX_MAX_RATIO = 100                       # 单文件解压比上限（防压缩炸弹）
DOCX_MAX_FILES = 2000
DOCX_MAX_XML = 48 * 1024 * 1024

# ---- 创作检查 ----
MAX_CHECK_TEXT_CHARS = 300_000
MAX_CHECK_TERMS = 1000
MAX_CHECK_TERM_WORD = 200
MAX_CHECK_CHAPTERS = 500
MAX_CHECK_CHAPTER_CHARS = 12_000_000
MAX_HITS = 300                             # 返回条数上限，避免卡死前端
MIN_REPEAT_SENTENCE = 10                   # 参与重复判定的长句最短长度（去空白）

# ---- 出处定位 ----
MAX_EVIDENCE_TEXT_CHARS = 8_000_000
MAX_EVIDENCE_QUOTE_CHARS = 20_000
MAX_EVIDENCE_MATCHES = 2000

# ---- 导出 ----
MAX_EXPORT_FILES = 200
MAX_EXPORT_BYTES = 32 * 1024 * 1024        # 导出内容解压前总上限
