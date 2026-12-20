#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
竞赛雷达 · 本地数据服务
------------------------------------------------------------
作用：把本目录以 http 方式提供（带 Access-Control-Allow-Origin: *），
      这样用 file:// 双击打开的页面也能拉取 competitions.live.json。

用法：python serve.py [端口]     默认 8777
然后在 App 的「设置 → 实时更新 → 数据源地址」填：
      http://127.0.0.1:8777/competitions.live.json
关掉这个窗口，同步即停止（页面回落到本地缓存/内置快照）。
"""
import http.server
import os
import socketserver
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8777
os.chdir(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "competitions.live.json" in (args[0] if args else ""):
            sys.stderr.write("[同步] %s\n" % (args[0],))


socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("127.0.0.1", PORT), Handler) as httpd:
    print("竞赛雷达数据服务已启动：http://127.0.0.1:%d/" % PORT)
    print("数据源地址请填：http://127.0.0.1:%d/competitions.live.json" % PORT)
    print("按 Ctrl+C 停止")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
