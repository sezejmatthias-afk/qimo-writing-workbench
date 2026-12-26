"""统一错误类型：所有对外错误都以 {"error": "中文提示"} 形式返回。"""


class ApiError(Exception):
    """携带 HTTP 状态码的业务错误。"""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = int(status)
        self.message = message


class ConflictError(ApiError):
    """rev 版本冲突（409）。"""

    def __init__(self, message: str = "状态版本冲突，请刷新后重试"):
        super().__init__(409, message)
