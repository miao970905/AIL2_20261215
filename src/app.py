import argparse
from copy import deepcopy
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

from survey import EAST, Survey, demo, preview
from workspace import save, restore, workbook


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, value, mime="application/json"):
        body = value if isinstance(value, bytes) else json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime if mime.endswith("sheet") else mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        assets = {"/": ("index.html", "text/html"), "/theme.css": ("theme.css", "text/css"),
                  "/board.js": ("board.js", "text/javascript")}
        if self.path in assets:
            name, mime = assets[self.path]
            self.respond(200, Path(__file__).with_name(name).read_bytes(), mime)
        else:
            self.respond(404, "无此页面")

    def do_POST(self):
        if self.headers.get("X-Survey") != "1":
            return self.respond(403, "请从看板操作")
        try:
            operation, number = self.path.strip("/").split("/")
            year = int(number)
            if not 1900 <= year <= 2100:
                raise ValueError("年度限 1900–2100")
            size = int(self.headers.get("Content-Length", 0))
            if not 0 <= size <= 8_000_000:
                raise ValueError("文件限 8 MB")
            raw = self.rfile.read(size)
            with self.server.lock:
                db, scope = self.server.db, self.server.scope
                write = operation in {"import", "confirm", "undo", "track"}
                if scope and operation not in ("report", "export", "import"):
                    return self.respond(403, "该操作仅限管理员")
                if write:
                    db = deepcopy(db)
                if operation == "report":
                    result = dict(db.report(year, scope), scope=scope, years=sorted(db.rules),
                                  saved=bool(self.server.store))
                elif operation == "export":
                    result = workbook(db.report(year, scope), year)
                elif operation == "undo":
                    result = db.undo(year, int(raw))
                elif operation == "track":
                    result = db.track(year, json.loads(raw))
                elif operation == "import":
                    result = db.ingest(year, raw, scope)
                elif operation == "preview":
                    result = preview(raw)
                elif operation == "confirm":
                    db.confirm(year, json.loads(raw))
                    result = "模板已确认"
                else:
                    return self.respond(404, "未知操作")
                if write:
                    if self.server.store:
                        try:
                            save(db, self.server.store)
                        except OSError:
                            return self.respond(500, "本机存储写入失败，本次变更未生效")
                    self.server.db = db
            if operation == "export":
                return self.respond(200, result, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            self.respond(200, result)
        except (ValueError, TypeError, OverflowError) as error:
            self.respond(400, str(error))


def server(port, db, scope=None, store=None):
    http = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    http.db, http.scope, http.lock = db, scope, Lock()
    http.store = store
    return http


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--department", action="store_true", help="模拟东区产品本部交付部")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--empty", action="store_true", help="不加载演示数据")
    mode.add_argument("--save", action="store_true", help="在本机用户目录保留变更")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    store = Path.home() / ".echo-survey-v2.json" if args.save else None
    db = restore(store) if store and store.exists() else (Survey() if args.empty else demo())
    with server(args.port, db, EAST if args.department else None, store) as app:
        print(f"http://127.0.0.1:{app.server_port}", flush=True)
        app.serve_forever()
