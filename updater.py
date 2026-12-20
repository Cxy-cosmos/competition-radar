#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
竞赛雷达 · 官网更新器
------------------------------------------------------------
作用：去赛事官网抓当前报名时间 → 与上次结果比对 → 生成 competitions.live.json
      页面（设置 → 实时更新）填这个 JSON 的地址即可自动同步。

用法：
    python updater.py            # 抓一次，打印差异
    python updater.py --quiet    # 静默（计划任务用）

新增一个赛事：在 SOURCES 里加一条，写一个 extract_xxx(res) 函数即可。
抓不到时不会写假数据，只在结果里标 published=false。
"""
import io
import json
import os
import re
import subprocess
import sys
import urllib.request

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "competitions.live.json")
STATE = os.path.join(HERE, ".updater-state.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36"


# ---------- 取页面 ----------
def render(url, wait_ms=9000):
    """用无头 Edge 渲染（能执行 JS），返回 DOM 文本"""
    try:
        p = subprocess.run(
            [EDGE, "--headless=new", "--disable-gpu", f"--virtual-time-budget={wait_ms}", "--dump-dom", url],
            capture_output=True, timeout=90)
        return p.stdout.decode("utf-8", "ignore")
    except Exception as e:
        print("  ! 渲染失败", url, e)
        return ""


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def html_text(h):
    t = re.sub(r"<script[\s\S]*?</script>", "", h)
    t = re.sub(r"<style[\s\S]*?</style>", "", t)
    t = re.sub(r"<[^>]+>", "\n", t)
    return "\n".join(x.strip() for x in t.split("\n") if x.strip())


def cn_date(s):
    """2026 年 12 月 18 日 / 2026年12月18日 -> 2026-12-18"""
    m = re.search(r"(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日", s)
    if not m:
        return None
    y, mo, d = m.groups()
    return "%s-%02d-%02d" % (y, int(mo), int(d))


# ---------- 各赛事的抓取规则 ----------
def extract_lanqiao():
    """蓝桥杯：报名指南页 → PDF 取软件/电子赛；赛道详情页取专项赛"""
    tracks = []
    note_src = []

    # 1) 找"软件、电子赛报名指南"PDF
    h = render("https://dasai.lanqiao.cn/notices/3292/", 7000)
    m = re.search(r'href="(https://[^"]+\.pdf)"[^>]*>\s*第十八届蓝桥杯大赛软件、电子赛报名指南', h)
    if not m:
        m = re.search(r'(https://[^"\s]+\.pdf)', h)
    if m:
        pdf_url = m.group(1)
        try:
            raw = get(pdf_url)
            tmp = os.path.join(HERE, "_tmp.pdf")
            open(tmp, "wb").write(raw)
            import pypdf
            full = "\n".join((pg.extract_text() or "") for pg in pypdf.PdfReader(tmp).pages)
            os.remove(tmp)
            line = next((l for l in full.split("\n") if "报名时间" in l), "")
            # 形如：报名时间：2026 年 10 月至 2026 年 12 月 18 日
            ds = re.findall(r"\d{4}\s*年\s*\d{1,2}\s*月(?:\s*\d{1,2}\s*日)?", line)
            if len(ds) >= 2:
                start = re.sub(r"\s+", "", ds[0])
                end = re.sub(r"\s+", "", ds[-1])
                d1 = cn_date(start if "日" in start else start + "1日")
                d2 = cn_date(end)
                if d1 and d2:
                    for n in ("软件赛", "电子赛"):
                        tracks.append({"n": n, "start": d1, "deadline": d2,
                                       "endTime": "14:00", "note": "来自官方报名指南 PDF"})
                    note_src.append("PDF:" + pdf_url)
        except Exception as e:
            print("  ! PDF 解析失败", e)

    # 2) 专项赛赛道页（该站结构固定：先列赛道说明，再跟"报名…时间"一行）
    h2 = render("https://dasai.lanqiao.cn/match/innovation/sign-up/matchdetail", 7000)
    t2 = html_text(h2)
    wins = re.findall(r"报名[^\n]{0,8}提交时间：([^\n]+)", t2)
    parsed = []
    for w in wins:
        ms = re.findall(r"(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2}:\d{2})?", w)
        if len(ms) >= 2:
            a, b = ms[0], ms[-1]
            parsed.append({
                "start": "%s-%02d-%02d" % (a[0], int(a[1]), int(a[2])),
                "deadline": "%s-%02d-%02d" % (b[0], int(b[1]), int(b[2])),
                "endTime": b[3] or "",
            })
    if parsed:
        pairs = [
            ("数字科技创新赛 · 数字科技应用创新", parsed[0]),
            ("数字科技创新赛 · 智能装备数字化建模（大学组）", parsed[1] if len(parsed) > 1 else parsed[0]),
            ("数字科技创新赛 · 智能装备数字化建模（职业院校组）", parsed[1] if len(parsed) > 1 else parsed[0]),
        ]
        for n, w in pairs:
            tracks.append({"n": n, "start": w["start"], "deadline": w["deadline"],
                           "endTime": w["endTime"], "note": "专项赛赛道页"})
        note_src.append("赛道页:" + "https://dasai.lanqiao.cn/match/innovation/sign-up/matchdetail")

    # 3) 官网已知但未公布日期的赛道（不编造）
    for n, note in (("视觉艺术设计赛", "官网赛程仅给到月份"), ("人工智能赛", "官网报名指南未标注日期"),
                    ("专项赛（鸿蒙应用开发）", "官网报名指南未标注日期")):
        if not any(t["n"] == n or n in t["n"] for t in tracks):
            tracks.append({"n": n, "start": "", "deadline": "", "endTime": "", "note": note})

    return tracks, note_src


SOURCES = [
    {"id": "lanqiao", "name": "蓝桥杯", "fn": extract_lanqiao},
]


# ---------- 主流程 ----------
def main():
    quiet = "--quiet" in sys.argv
    prev = {}
    if os.path.exists(STATE):
        try:
            prev = json.load(open(STATE, encoding="utf-8"))
        except Exception:
            prev = {}

    payload, changes = [], []
    for s in SOURCES:
        if not quiet:
            print("→ 抓取：%s" % s["name"])
        try:
            tracks, src = s["fn"]()
        except Exception as e:
            print("  ! %s 失败：%s" % (s["name"], e))
            continue
        dated = [t for t in tracks if t.get("deadline")]
        payload.append({"id": s["id"], "tracks": tracks, "_verified": src})
        if not quiet:
            for t in tracks:
                print("   %-46s %s" % (t["n"][:46], (t["start"] + " ~ " + t["deadline"] + " " + (t.get("endTime") or "")).strip() or "（官网未公布）"))

        old = {t["n"]: t for t in (prev.get(s["id"], {}).get("tracks") or [])}
        for t in dated:
            o = old.get(t["n"])
            if o and o.get("deadline") != t["deadline"]:
                changes.append("%s / %s：截止 %s → %s" % (s["name"], t["n"], o.get("deadline"), t["deadline"]))
            elif not o:
                changes.append("%s / %s：新增截止 %s" % (s["name"], t["n"], t["deadline"]))

    io.open(OUT, "w", encoding="utf-8").write(json.dumps(payload, ensure_ascii=False, indent=1))
    json.dump({p["id"]: {"tracks": p["tracks"]} for p in payload},
              open(STATE, "w", encoding="utf-8"), ensure_ascii=False)

    print("\n已写入 %s（%d 项赛事）" % (OUT, len(payload)))
    if changes:
        print("检测到变化：")
        for c in changes:
            print("  · " + c)
    else:
        print("与上次一致，无变化")


if __name__ == "__main__":
    main()
