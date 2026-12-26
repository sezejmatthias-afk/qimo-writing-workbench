"""状态持久化：JSON 文件、进程内串行写、临时文件原子替换、轮换备份。

布局（数据目录由 WRITER_DATA_DIR 或参数指定）：
    state.json                    当前状态（即 GET /api/state 返回的对象）
    backups/state-latest.json     最近一次成功写入的镜像（损坏恢复首选）
    backups/state-<时间戳>-<tag>-r<rev>.json   每次写入/恢复前的旧版轮换备份
"""
import datetime
import json
import os
import re
import shutil
import threading
from pathlib import Path

from .errors import ApiError, ConflictError

INITIAL_STATE = {
    "rev": 0,
    "profile": {},
    "days": {},
    "tasks": [],
    "chapters": [],
    "cards": [],
    "rules": [],
    "terms": [],
    "submissions": [],
    "payments": [],
    "notices": [],
}

LATEST_NAME = "state-latest.json"
_BACKUP_NAME_RE = re.compile(r"^state-[0-9A-Za-z-]+\.json$")
_DATED_NAME_RE = re.compile(r"^state-\d{8}-\d{6}-\d{6}-[a-z]+-r\d+(?:-\d+)?\.json$")


def _fresh_initial() -> dict:
    return json.loads(json.dumps(INITIAL_STATE, ensure_ascii=False))


def _is_valid_state(data) -> bool:
    return (isinstance(data, dict)
            and isinstance(data.get("rev"), int)
            and not isinstance(data.get("rev"), bool)
            and data["rev"] >= 0)


class StateStore:
    """单项目数据目录的读写入口；所有公开方法在进程内串行执行。"""

    def __init__(self, data_dir, max_backups: int = 40):
        self.data_dir = Path(data_dir)
        self.backup_dir = self.data_dir / "backups"
        self.state_path = self.data_dir / "state.json"
        self.latest_path = self.backup_dir / LATEST_NAME
        self.max_backups = int(max_backups)
        self._lock = threading.Lock()
        self._tmp_seq = 0
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.backup_dir.mkdir(parents=True, exist_ok=True)

    # ---------- 公开方法 ----------
    def get_state(self) -> dict:
        """读取当前状态；首次使用时创建干净结构；损坏时自动从备份恢复。"""
        with self._lock:
            return self._load_unlocked()

    def save_state(self, submitted: dict) -> dict:
        """乐观并发保存：submitted.rev 必须等于持久化 rev，保存后 rev+1。"""
        if not isinstance(submitted, dict):
            raise ApiError(400, "状态需为 JSON 对象")
        rev = submitted.get("rev")
        if isinstance(rev, bool) or not isinstance(rev, int) or rev < 0:
            raise ApiError(400, "rev 需为非负整数")
        with self._lock:
            current = self._load_unlocked()
            if rev != current["rev"]:
                raise ConflictError(
                    f"状态版本冲突：当前为 rev={current['rev']}，提交为 rev={rev}，请刷新后重试")
            new_state = dict(submitted)
            new_state["rev"] = current["rev"] + 1
            self._backup_current_unlocked(current["rev"], "save")
            self._write_atomic(self.state_path, new_state)
            self._write_atomic(self.latest_path, new_state)
            self._rotate_unlocked()
            return new_state

    def restore(self, name, rev) -> dict:
        """恢复指定备份；恢复前自动备份当前状态；恢复后 rev 递增。"""
        if not isinstance(name, str) or not _BACKUP_NAME_RE.match(name):
            raise ApiError(400, "备份文件名不合法")
        if isinstance(rev, bool) or not isinstance(rev, int) or rev < 0:
            raise ApiError(400, "rev 需为非负整数")
        with self._lock:
            current = self._load_unlocked()
            if rev != current["rev"]:
                raise ConflictError(
                    f"状态版本冲突：当前为 rev={current['rev']}，提交为 rev={rev}，请刷新后重试")
            candidate = self.backup_dir / name
            root_real = os.path.normcase(os.path.realpath(self.backup_dir))
            cand_real = os.path.normcase(os.path.realpath(candidate))
            if not cand_real.startswith(root_real + os.sep) or not os.path.isfile(cand_real):
                raise ApiError(404, "备份不存在：" + name)
            try:
                with open(cand_real, "r", encoding="utf-8") as f:
                    data = json.load(f)
            except Exception:
                raise ApiError(500, "备份文件损坏，无法恢复：" + name)
            if not _is_valid_state(data):
                raise ApiError(500, "备份内容不是有效状态：" + name)
            self._backup_current_unlocked(current["rev"], "prerestore")
            new_state = dict(data)
            new_state["rev"] = current["rev"] + 1
            self._write_atomic(self.state_path, new_state)
            self._write_atomic(self.latest_path, new_state)
            self._rotate_unlocked()
            return new_state

    def list_backups(self):
        """按名称倒序列出备份（名称含时间戳，倒序即最新在前）。"""
        with self._lock:
            items = []
            try:
                names = os.listdir(self.backup_dir)
            except OSError:
                names = []
            for n in names:
                if not _BACKUP_NAME_RE.match(n):
                    continue
                p = self.backup_dir / n
                try:
                    if not p.is_file():
                        continue
                    st = p.stat()
                except OSError:
                    continue
                items.append({
                    "name": n,
                    "size": st.st_size,
                    "time": datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
                })
            items.sort(key=lambda x: x["name"], reverse=True)
            return items

    # ---------- 内部实现 ----------
    def _load_unlocked(self) -> dict:
        if not self.state_path.exists():
            # 正式文件意外缺失时，优先恢复现有镜像，避免将其覆盖为空白资料。
            for candidate in [self.latest_path] + self._dated_backups_unlocked(desc=True):
                try:
                    saved = json.loads(candidate.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    continue
                if _is_valid_state(saved):
                    self._write_atomic(self.state_path, saved)
                    return saved
            state = _fresh_initial()
            self._write_atomic(self.state_path, state)
            self._write_atomic(self.latest_path, state)
            return state
        try:
            with open(self.state_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if _is_valid_state(data):
                return data
        except Exception:
            pass
        # state.json 损坏：保留现场，再依次尝试 最新镜像 → 轮换备份 → 干净初始
        ts = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        try:
            os.replace(self.state_path, self.data_dir / f"state.corrupt-{ts}.json")
        except OSError:
            pass
        for p in [self.latest_path] + self._dated_backups_unlocked(desc=True):
            try:
                with open(p, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if _is_valid_state(data):
                    self._write_atomic(self.state_path, data)
                    return data
            except Exception:
                continue
        state = _fresh_initial()
        self._write_atomic(self.state_path, state)
        return state

    def _dated_backups_unlocked(self, desc: bool = False):
        try:
            names = [n for n in os.listdir(self.backup_dir) if _DATED_NAME_RE.match(n)]
        except OSError:
            names = []
        names.sort(reverse=desc)
        return [self.backup_dir / n for n in names]

    def _write_atomic(self, path: Path, obj: dict):
        """先写临时文件并 fsync，再 os.replace 原子替换。"""
        self._tmp_seq += 1
        tmp = Path(str(path) + f".{os.getpid()}.{self._tmp_seq}.tmp")
        data = json.dumps(obj, ensure_ascii=False, indent=1).encode("utf-8")
        with open(tmp, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)

    def _backup_current_unlocked(self, current_rev: int, tag: str):
        """把当前 state.json 原样复制为一份轮换备份（保留有出处指向的旧版）。"""
        if not self.state_path.exists():
            return
        now = datetime.datetime.now()
        name = f"state-{now:%Y%m%d-%H%M%S}-{now.microsecond:06d}-{tag}-r{current_rev:06d}.json"
        dest = self.backup_dir / name
        seq = 1
        while dest.exists():
            seq += 1
            dest = self.backup_dir / (name[:-5] + f"-{seq}.json")
        try:
            shutil.copyfile(self.state_path, dest)
        except OSError as error:
            raise ApiError(500, "无法备份旧版本，已停止写入。请检查磁盘空间及文件夹权限。") from error

    def _rotate_unlocked(self):
        if self.max_backups <= 0:
            return
        files = self._dated_backups_unlocked()
        excess = len(files) - self.max_backups
        for p in files[:max(0, excess)]:
            try:
                p.unlink()
            except OSError:
                pass
