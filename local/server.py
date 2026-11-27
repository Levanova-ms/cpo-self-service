#!/usr/bin/env python3
"""Loopback service for the local CPO workspace."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
import os
from pathlib import Path
import re
import secrets
import sqlite3
import subprocess
import sys
from urllib.parse import urlsplit
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
DEFAULT_DIR = Path.home() / "Library" / "Application Support" / "Личный кабинет CPO"
MAX_BYTES = 5 * 1024 * 1024
IDENT = re.compile(r"[A-Za-z0-9_-]{1,100}\Z")
HEALTH = b"cpo-local-workspace-v1"
ENUMS = {
    "type": {"product", "service", "microservice"},
    "stage": {"unknown", "idea", "pilot", "live", "paused", "archived"},
    "criticality": {"unknown", "normal", "high"},
    "decision": {"none", "grow", "maintain", "research", "merge", "close"},
}
METRIC_IDS = {
    "mau", "requests-per-month", "active-teams", "activation-rate", "retained-teams",
    "task-success-rate", "agent-release-lead-time", "cost-per-success",
}
RESOURCE_FIELDS = ("fte", "budget", "allocatedPeople", "actualPeople")
PRODUCT_TEXT = (
    "name description owner team audience value scenarios successCriteria differentiation metrics businessProcesses resources "
    "criticalReason contribution decisionReason decisionOwner decisionDue notes url catalogId solution delivery "
    "clients support productGoals reportedBlockGoal tariffStatus tariffDescription reportedDependencies "
    "reportedParent reportedStage allocationNote actualPeopleNote createdAt updatedAt"
).split()


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def invalid(message: str) -> None:
    raise ValueError(message)


def array(value, limit: int) -> list:
    if not isinstance(value, list) or len(value) > limit:
        invalid("Некорректный список или превышен лимит записей.")
    return value


def fields(record, names, limit=12000) -> None:
    if not isinstance(record, dict):
        invalid("Некорректная запись.")
    for name in names:
        value = record.get(name, "")
        if not isinstance(value, str) or len(value) > limit:
            invalid(f"Недопустимое значение поля {name}.")


def identifiable(record, used: set) -> None:
    if not isinstance(record, dict) or not isinstance(record.get("id"), str):
        invalid("Отсутствует идентификатор записи.")
    value = record["id"]
    if not IDENT.fullmatch(value) or value in used:
        invalid("Некорректный или повторяющийся идентификатор.")
    used.add(value)


def nonnegative(value) -> None:
    if value is not None and (type(value) not in (int, float) or not math.isfinite(value) or value < 0):
        invalid("Числовое значение должно быть конечным и неотрицательным.")


def http_link(value: str) -> None:
    if value:
        url = urlsplit(value)
        if url.scheme not in ("http", "https") or not url.hostname:
            invalid("Ссылка должна начинаться с http:// или https://.")


def source_fields(value) -> None:
    if not isinstance(value, dict) or len(value) > 200:
        invalid("Некорректные исходные поля импорта.")
    if any(len(key) > 500 for key in value):
        invalid("Превышен лимит длины названия поля источника.")
    fields(value, value)


def catalog_ids(portfolio: dict, key: str, defaults: set) -> set:
    ids = set() if portfolio.get("catalogVersion") == 1 else set(defaults)
    names = set()
    for item in array(portfolio.get(key, []), 200):
        identifiable(item, ids)
        fields(item, ("name",), 100)
        name = " ".join(item.get("name", "").lower().split())
        if not name or name in names:
            invalid("Название записи справочника должно быть уникальным.")
        names.add(name)
        if key == "tariffCatalog":
            fields(item, ("billingMethod",), 500)
            nonnegative(item.get("price"))
    return ids


SUSTAINABILITY_CRITERIA = {"strategy", "architecture", "processes", "resources", "vision"}
SUSTAINABILITY_STATUSES = {"confirmed", "unknown", "risk"}


def validate_sustainability(assessments) -> None:
    if not isinstance(assessments, dict) or assessments.keys() - SUSTAINABILITY_CRITERIA:
        invalid("Некорректные выводы по устойчивости.")
    for assessment in assessments.values():
        fields(assessment, ("basis",), 4000)
        fields(assessment, ("source",), 1000)
        fields(assessment, ("reviewer",), 200)
        status = assessment.get("status")
        if not isinstance(status, str) or status not in SUSTAINABILITY_STATUSES:
            invalid("Некорректный статус устойчивости.")
        if status != "unknown" and not assessment.get("basis", "").strip():
            invalid("Укажите основание вывода по устойчивости.")
        reviewed_at = assessment.get("reviewedAt")
        if not isinstance(reviewed_at, str):
            invalid("Укажите дату проверки устойчивости.")
        try:
            datetime.fromisoformat(reviewed_at.replace("Z", "+00:00"))
        except ValueError:
            invalid("Некорректная дата проверки устойчивости.")


def validate(portfolio) -> None:
    if not isinstance(portfolio, dict) or type(portfolio.get("schemaVersion")) is not int or portfolio["schemaVersion"] != 1:
        invalid("Ожидается портфель формата JSON версии 1.")
    goals = array(portfolio.get("goals"), 500)
    products = array(portfolio.get("products"), 2000)
    ids: set[str] = set()
    for goal in goals:
        identifiable(goal, ids)
        fields(goal, ("name", "description", "owner", "period", "metric"))
        if not goal.get("name", "").strip():
            invalid("У цели должно быть название.")
    goal_ids = ids.copy()
    allowed_metrics = catalog_ids(portfolio, "customMetrics", METRIC_IDS)
    allowed_units = catalog_ids(portfolio, "customUnits", {"count", "percent"}) | {""}
    allowed_tariffs = catalog_ids(portfolio, "tariffCatalog", set())
    for product in products:
        identifiable(product, ids)
        fields(product, PRODUCT_TEXT)
        validate_sustainability(product.get("sustainability", {}))
        if not product.get("name", "").strip() or len(product["name"]) > 200:
            invalid("Название карточки должно содержать от 1 до 200 символов.")
        for key, options in ENUMS.items():
            if not isinstance(product.get(key), str) or product[key] not in options:
                invalid("Некорректный тип, стадия, критичность или решение карточки.")
        metric_ids = array(product.get("metricIds", []), 100)
        if any(not isinstance(metric, str) or not IDENT.fullmatch(metric) for metric in metric_ids):
            invalid("Некорректные идентификаторы метрик.")
        seen_metrics = set()
        for metric in array(product.get("metricEntries", []), len(allowed_metrics)):
            if not isinstance(metric, dict):
                invalid("Некорректная запись метрики.")
            metric_id, unit = metric.get("metricId"), metric.get("unit")
            if not isinstance(metric_id, str) or metric_id not in allowed_metrics or metric_id in seen_metrics:
                invalid("Неизвестная или повторяющаяся метрика.")
            if not isinstance(unit, str) or unit not in allowed_units:
                invalid("Некорректная единица измерения метрики.")
            value = metric.get("value")
            if "value" not in metric or (value is None and unit) or (
                value is not None and (type(value) not in (int, float) or not math.isfinite(value))
            ):
                invalid("Некорректное значение метрики.")
            seen_metrics.add(metric_id)
        http_link(product.get("url", ""))
        for key in RESOURCE_FIELDS:
            nonnegative(product.get(key))
        for key, limit in (("tariffServices", 100), ("competitors", 100), ("architecture", 200)):
            nested_ids: set[str] = set()
            for item in array(product.get(key, []), limit):
                identifiable(item, nested_ids)
                if key == "tariffServices":
                    fields(item, ("name",), 200)
                    fields(item, ("billingMethod",), 500)
                    nonnegative(item.get("price"))
                    catalog_id = item.get("catalogId", "")
                    if not isinstance(catalog_id, str) or (catalog_id and catalog_id not in allowed_tariffs):
                        invalid("Тарифная услуга ссылается на отсутствующую запись справочника.")
                    if not item.get("name", "").strip():
                        invalid("Укажите название тарифной услуги.")
                elif key == "competitors":
                    fields(item, ("name",), 200)
                    fields(item, ("approach", "scenarios", "notes"))
                    fields(item, ("source",), 2000)
                    if not item.get("name", "").strip():
                        invalid("Укажите название конкурента.")
                    http_link(item.get("source", ""))
                else:
                    names = ("component", "system", "subsystem", "reference")
                    fields(item, names + ("note", "source", "sourceName", "state"))
                    if item.get("state") not in ("unspecified", "current", "target") or not any(item.get(n, "").strip() for n in names):
                        invalid("Некорректная архитектурная запись.")
                    source_fields(item.get("sourceFields", {}))
        for item in array(product.get("registrySources", []), 200):
            fields(item, ("file",), 500)
            if type(item.get("row")) is not int or item["row"] < 1:
                invalid("Некорректная строка источника.")
            source_fields(item.get("fields"))
    by_id = {p["id"]: p for p in products}
    for p in products:
        for name, targets in (("goalIds", goal_ids), ("dependencies", by_id)):
            links = array(p.get(name, []), 2000)
            if any(not isinstance(link, str) or link not in targets or link == p["id"] for link in links):
                invalid("Связь указывает на отсутствующую или на ту же карточку.")
        parent_id = p.get("parentProductId", "")
        if not isinstance(parent_id, str):
            invalid("Некорректный родитель.")
        if parent_id:
            parent = by_id.get(parent_id)
            allowed = {
                "product": ("product",),
                "service": ("product",),
                "microservice": ("product", "service"),
            }
            if not parent or parent_id == p["id"] or parent["type"] not in allowed[p["type"]]:
                invalid("Родитель карточки имеет недопустимый тип.")

    checked = set()
    for product_id in by_id:
        chain = set()
        while product_id and product_id not in checked:
            if product_id in chain:
                invalid("Связь «Входит в» образует цикл.")
            chain.add(product_id)
            product_id = by_id[product_id].get("parentProductId", "")
        checked.update(chain)


class Conflict(Exception):
    def __init__(self, current: dict):
        self.current = current


class Store:
    def __init__(self, directory: Path):
        self.directory = directory
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path = directory / "portfolio.sqlite3"
        with closing(self.connect()) as db, db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS workspace (
                    id INTEGER PRIMARY KEY CHECK (id=1),
                    revision INTEGER NOT NULL,
                    saved_at TEXT NOT NULL,
                    portfolio TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS import_backups (
                    id INTEGER PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    portfolio TEXT NOT NULL
                );
            """)

    def connect(self):
        return sqlite3.connect(self.path, timeout=5)

    @staticmethod
    def current(db) -> dict:
        row = db.execute("SELECT revision, saved_at, portfolio FROM workspace WHERE id=1").fetchone()
        if not row:
            return {"revision": 0, "savedAt": None, "portfolio": None}
        return {"revision": row[0], "savedAt": row[1], "portfolio": json.loads(row[2])}

    def read(self) -> dict:
        with closing(self.connect()) as db:
            return {**self.current(db), "directory": str(self.directory)}

    def save(self, revision: int, portfolio: dict, *, backup: bool) -> dict:
        validate(portfolio)
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            previous = self.current(db)
            if revision != previous["revision"]:
                raise Conflict(previous)
            saved_at = timestamp()
            portfolio = {**portfolio, "updatedAt": saved_at}
            encoded = json.dumps(portfolio, ensure_ascii=False, allow_nan=False)
            if len(encoded.encode()) > MAX_BYTES:
                invalid("Портфель превышает 5 МБ.")
            if backup:
                old = previous["portfolio"] or {"schemaVersion": 1, "goals": [], "products": []}
                db.execute("INSERT INTO import_backups(created_at, portfolio) VALUES (?,?)",
                           (saved_at, json.dumps(old, ensure_ascii=False)))
            db.execute("""INSERT INTO workspace VALUES (1,?,?,?)
                          ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,
                          saved_at=excluded.saved_at, portfolio=excluded.portfolio""",
                       (revision + 1, saved_at, encoded))
        return {"revision": revision + 1, "savedAt": saved_at, "portfolio": portfolio}

    def latest_backup(self):
        with closing(self.connect()) as db:
            row = db.execute("SELECT created_at,portfolio FROM import_backups ORDER BY id DESC LIMIT 1").fetchone()
        return None if row is None else {"createdAt": row[0], "portfolio": json.loads(row[1])}


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, store: Store):
        super().__init__(address, Handler)
        self.store = store
        self.origin = f"http://127.0.0.1:{self.server_port}"
        self.token = secrets.token_urlsafe(32)


class Handler(BaseHTTPRequestHandler):
    server: Server

    def log_message(self, *_args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        super().end_headers()

    def response(self, status, content: bytes, content_type: str):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(content)

    def json_response(self, status, payload: dict):
        self.response(status, json.dumps(payload, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def valid_host(self) -> bool:
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def authorized(self, writing=False) -> bool:
        token = self.headers.get("X-CPO-Token", "")
        return (self.valid_host() and secrets.compare_digest(token.encode(), self.server.token.encode())
                and (not writing or self.headers.get("Origin") == self.server.origin))

    def do_GET(self):
        if not self.valid_host():
            self.json_response(403, {"error": "Откройте локальный адрес ЛК."})
            return
        path = urlsplit(self.path).path
        if path == "/health":
            self.response(200, HEALTH, "text/plain")
        elif path.startswith("/api/"):
            if not self.authorized():
                self.json_response(403, {"error": "Откройте ЛК заново."})
                return
            try:
                if path == "/api/portfolio":
                    self.json_response(200, self.server.store.read())
                elif path == "/api/backup":
                    backup = self.server.store.latest_backup()
                    self.json_response(200 if backup else 404, backup or {"error": "Копий перед импортом пока нет."})
                else:
                    self.json_response(404, {"error": "Неизвестное действие."})
            except (sqlite3.Error, OSError):
                self.json_response(503, {"error": "Не удалось прочитать рабочую базу."})
        else:
            files = {"index.html", "app.js", "styles.css", "analytics.js", "analytics.css", "file-store.js",
                     "team-register.js", "local-client.js", "product-portfolio-import-template.xlsx"}
            name = path[1:] or "index.html"
            if name not in files:
                self.send_error(404)
                return
            if name == "index.html":
                html = (DIST / name).read_text()
                bootstrap = (f'<meta name="cpo-local-token" content="{self.server.token}">'
                             '<script defer src="/local-client.js"></script>')
                self.response(200, html.replace("<head>", "<head>" + bootstrap, 1).encode(), "text/html; charset=utf-8")
            else:
                self.response(200, (DIST / name).read_bytes(), mimetypes.guess_type(name)[0] or "application/octet-stream")

    do_HEAD = do_GET

    def do_POST(self):
        if not self.authorized(writing=True):
            self.json_response(403, {"error": "Запись доступна из локального ЛК."})
            return
        try:
            if self.path == "/api/open-folder":
                subprocess.run(["/usr/bin/open", str(self.server.store.directory)], check=True, timeout=5)
                self.json_response(200, {"opened": True})
                return
            if self.path != "/api/portfolio":
                self.json_response(404, {"error": "Неизвестное действие."})
                return
            if self.headers.get_content_type() != "application/json":
                self.json_response(415, {"error": "Ожидается JSON."})
                return
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_BYTES + 4096:
                self.json_response(413, {"error": "Размер запроса превышает лимит."})
                return
            self.connection.settimeout(10)
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict) or type(payload.get("revision")) is not int or payload["revision"] < 0:
                invalid("Отсутствует версия портфеля.")
            if payload.get("kind") not in ("edit", "import", "initialize"):
                invalid("Неизвестный вид сохранения.")
            result = self.server.store.save(payload["revision"], payload.get("portfolio"), backup=payload["kind"] == "import")
            self.json_response(200, result)
        except Conflict as exc:
            self.json_response(409, {"error": "Портфель уже изменён в другой вкладке. Сверьте версии.", "current": exc.current})
        except (ValueError, OverflowError, RecursionError) as exc:
            self.json_response(422, {"error": str(exc)})
        except (sqlite3.Error, OSError, subprocess.SubprocessError):
            self.json_response(503, {"error": "Не удалось выполнить операцию. Проверьте доступ к папке и свободное место."})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    directory = Path(os.environ.get("CPO_DATA_DIR", DEFAULT_DIR)).expanduser().resolve()
    port = int(os.environ.get("CPO_PORT", "8765"))
    origin = f"http://127.0.0.1:{port}"
    # Reuse the current server when the launcher is opened again.
    try:
        with urlopen(origin + "/health", timeout=0.5) as response:
            running = response.read(len(HEALTH) + 1) == HEALTH
    except (OSError, ValueError):
        running = False
    if running:
        if not args.no_browser:
            webbrowser.open(origin)
        return
    os.umask(0o077)
    with Server(("127.0.0.1", port), Store(directory)) as server:
        print(f"ЛК CPO открыт на {server.origin}\nДанные: {directory}", flush=True)
        if not args.no_browser:
            webbrowser.open(server.origin)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    try:
        main()
    except (OSError, sqlite3.Error, ValueError) as exc:
        print(f"Не удалось запустить ЛК CPO: {exc}", file=sys.stderr)
        sys.exit(1)
