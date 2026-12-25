"""Web server launcher for IC-RAG Workbench."""

from __future__ import annotations

import argparse
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser

import uvicorn

from backend.config import load_config

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")


def _is_ic_rag_running(host: str, port: int) -> bool:
    """Check whether IC-RAG Workbench is already serving on host:port (bypassing proxy)."""
    url = f"http://{host}:{port}/api/health"
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(url, timeout=0.8) as resp:
            if resp.status != 200:
                return False
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            return isinstance(data, dict) and data.get("status") == "ok"
    except Exception:
        return False


def _find_listening_pids(port: int) -> list[int]:
    """Return PIDs currently LISTENING on the given TCP port on Windows."""
    try:
        out = subprocess.check_output(
            ["netstat", "-ano", "-p", "TCP"],
            text=True,
            encoding="utf-8",
            errors="ignore",
        )
    except Exception:
        return []

    pids: set[int] = set()
    my_pid = os.getpid()
    port_re = re.compile(rf":{port}\s")
    for line in out.splitlines():
        if "LISTENING" not in line.upper():
            continue
        if not port_re.search(line):
            continue
        parts = line.split()
        if parts and parts[-1].isdigit():
            pid = int(parts[-1])
            if pid != my_pid and pid > 0:
                pids.add(pid)
    return sorted(pids)


def _stop_existing_server(host: str, port: int) -> bool:
    """Safely terminate an existing IC-RAG Workbench process listening on port."""
    if not _is_ic_rag_running(host, port):
        return False

    pids = _find_listening_pids(port)
    for pid in pids:
        subprocess.run(
            ["taskkill", "/PID", str(pid), "/T", "/F"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )

    deadline = time.time() + 3.0
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            try:
                sock.bind((host, port))
                return True
            except OSError:
                time.sleep(0.15)
    return False


def _find_available_port(host: str, start_port: int) -> int:
    """Return start_port if free, otherwise the next available port up to start_port+10."""
    for port in range(start_port, start_port + 11):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            try:
                sock.bind((host, port))
                return port
            except OSError:
                continue
    return start_port


def main() -> None:
    parser = argparse.ArgumentParser(description="IC-RAG Workbench Web 服务器")
    parser.add_argument(
        "--open",
        action="store_true",
        help="启动后自动在默认浏览器打开界面",
    )
    parser.add_argument(
        "--restart",
        action="store_true",
        help="若检测到旧服务已在运行，先自动关闭旧服务再重新启动",
    )
    args = parser.parse_args()

    cfg = load_config()
    default_url = f"http://{cfg.app_host}:{cfg.app_port}"

    if _is_ic_rag_running(cfg.app_host, cfg.app_port):
        if args.restart:
            print("=" * 64)
            print("  检测到旧服务正在运行，正在停止并重启...")
            print("=" * 64)
            _stop_existing_server(cfg.app_host, cfg.app_port)
        else:
            print("=" * 64)
            print("  IC-RAG Workbench 已在运行中，无需重复启动！")
            print(f"  服务地址：{default_url}")
            print("=" * 64)
            if args.open:
                webbrowser.open(default_url)
            return

    port = _find_available_port(cfg.app_host, cfg.app_port)
    url = f"http://{cfg.app_host}:{port}"

    print("=" * 64)
    print("  IC-RAG Workbench | 集成电路工程技术本地知识库问答助手")
    print(f"  服务地址：{url}")
    if port != cfg.app_port:
        print(f"  提示：默认端口 {cfg.app_port} 已被其他程序占用，已自动切换至 {port}")
    print(f"  当前模型：{cfg.provider_label} / {cfg.effective_model}")
    print("  直接关闭本窗口即可停止服务")
    print("=" * 64)

    if args.open:
        timer = threading.Timer(1.2, webbrowser.open, args=[url])
        timer.daemon = True
        timer.start()

    uvicorn.run(
        "backend.api.server:app",
        host=cfg.app_host,
        port=port,
        reload=False,
    )


if __name__ == "__main__":
    main()
