#!/usr/bin/env python3
"""coop_seed.json 하나로 포털(index.html)과 Apps Script(apps_script.gs)의 초기 데이터를 함께 만든다.

  python3 irangcoop/build_seed.py

- index.html:  /*<<COOP_SEED>>*/ ... /*<</COOP_SEED>>*/ 사이를 function coopSeed(){...} 로 교체
- apps_script.gs: /*<<COOP_SEED>>*/ ... /*<</COOP_SEED>>*/ 사이를 COOP_SEED(시트 열 순서) 로 교체
"""
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent
SEED = json.loads((HERE / "coop_seed.json").read_text(encoding="utf-8"))

# 시트 탭 이름과 열 순서 (apps_script.gs 의 SCHEMA 와 같아야 한다)
COLS = {
    "milestone": ("설립현황", ["id", "단계", "기한", "상태", "진행률", "메모", "갱신일"]),
    "issue": ("설립현안", ["id", "제목", "내용", "상태", "제안자", "등록일", "선택지", "결정내용", "결정일", "결정자"]),
    "issueComment": ("현안의견", ["id", "현안ID", "작성자", "작성일", "의견"]),
    "issueVote": ("현안투표", ["id", "현안ID", "조합원", "선택지", "시각"]),
    "article": ("정관조항", ["id", "장", "조번호", "제목", "본문", "쟁점", "확정", "갱신일"]),
    "proposal": ("정관수정제안", ["id", "조항ID", "제안자", "제안일", "수정문구", "제안사유", "상태"]),
    "memberRow": ("조합원현황", ["id", "이름", "설립동의", "약정좌수", "약정금액", "납입상태", "납입금액", "납입일", "비고"]),
    "role": ("역할맡기", ["id", "분야", "할일", "필요인원", "담당자", "갱신일"]),
    "contribution": ("기여활동", ["id", "기여자", "날짜", "분류", "활동내용", "인정상태"]),
}


def rows_for(key):
    """coop_seed.json 의 항목을 시트 열 순서의 행 목록으로 바꾼다."""
    data = SEED
    mil = [[m["id"], m["name"], m["due"], m["status"], m["pct"], m["note"], m["updatedAt"]] for m in data["milestones"]]
    i_com, i_vote, i_row = [], [], []
    for it in data["issues"]:
        i_row.append([
            it["id"], it["title"], it["body"], it["status"], it["by"], it["at"],
            "|".join(it.get("options") or []), it.get("decision", ""), it.get("decidedAt", ""), it.get("decidedBy", ""),
        ])
        for c in it.get("comments") or []:
            i_com.append([c["id"], it["id"], c["by"], c["at"], c["text"]])
        for v in it.get("votes") or []:
            i_vote.append(["V" + it["id"] + "_" + v["by"], it["id"], v["by"], v["option"], it["at"]])
    a_row, p_row = [], []
    for a in data["articles"]:
        a_row.append([
            a["id"], a["chapter"], a["no"], a["title"], a["body"],
            "Y" if a["contested"] else "N", "Y" if a["confirmed"] else "N", a["updatedAt"],
        ])
        for p in a.get("proposals") or []:
            p_row.append([p["id"], a["id"], p["by"], p["at"], p["text"], p["reason"], p["status"]])
    m_row = [[
        m["id"], m["name"], "Y" if m["agree"] else "N", m["shares"], m["amount"],
        m["paid"], m["paidAmount"], m["paidAt"], m.get("note", ""),
    ] for m in data["members"]]
    r_row = [[r["id"], r["area"], r["task"], r["need"], ",".join(r.get("assignees") or []), r["updatedAt"]] for r in data["roles"]]
    c_row = [[c["id"], c["by"], c["date"], c["category"], c["content"], c["status"]] for c in data["contributions"]]
    return {
        "설립현황": mil,
        "설립현안": i_row,
        "현안의견": i_com,
        "현안투표": i_vote,
        "정관조항": a_row,
        "정관수정제안": p_row,
        "조합원현황": m_row,
        "역할맡기": r_row,
        "기여활동": c_row,
    }


def js_literal(obj, indent=2):
    return json.dumps(obj, ensure_ascii=False, indent=indent)


def replace_block(text, name, body):
    start = f"/*<<{name}>>*/"
    end = f"/*<</{name}>>*/"
    pattern = re.compile(re.escape(start) + r".*?" + re.escape(end), re.S)
    if not pattern.search(text):
        raise SystemExit(f"marker {name} not found")
    return pattern.sub(start + "\n" + body + "\n" + end, text)


def write_sheet_seed(rows):
    """gog sheets update 로 바로 넣을 수 있는 {range, values} 형태도 함께 만든다."""
    out = []
    for key, (tab, cols) in COLS.items():
        vals = rows.get(tab) or []
        if not vals:
            continue
        width = len(cols)
        rng = f"{tab}!A1:{chr(64 + width)}{len(vals) + 1}"
        out.append({"range": rng, "values": [cols] + vals})
    (HERE / "sheet_seed_coop.json").write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print("sheet_seed_coop.json 생성:", len(out), "개 탭")


def sync_embedded_code():
    """index.html 의 <pre id="gsCode"> 안에 apps_script.gs 최신본을 넣는다."""
    gs = (HERE / "apps_script.gs").read_text(encoding="utf-8")
    safe = gs.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    html = (HERE / "index.html").read_text(encoding="utf-8")
    pattern = re.compile(r'(<pre id="gsCode">).*?(</pre>)', re.S)
    if not pattern.search(html):
        raise SystemExit("gsCode block not found")
    html = pattern.sub(lambda m: m.group(1) + safe + m.group(2), html)
    (HERE / "index.html").write_text(html, encoding="utf-8")
    print("index.html 안의 Apps Script 코드 동기화 완료")


def main():
    rows = rows_for(None)

    # 1) 프론트엔드 시드
    js = "  function coopSeed(){\n    return " + js_literal(SEED, 0) + ";\n  }"
    html_path = HERE / "index.html"
    html = html_path.read_text(encoding="utf-8")
    html = replace_block(html, "COOP_SEED", js)
    html_path.write_text(html, encoding="utf-8")
    print("index.html 시드 반영:", sum(len(v) for v in rows.values()), "행")

    # 2) Apps Script 시드 (시트 열 순서)
    gas_obj = {tab: vals for tab, vals in rows.items()}
    gas = "var COOP_SEED = " + js_literal(gas_obj, 0) + ";"
    gas_path = HERE / "apps_script.gs"
    gs = gas_path.read_text(encoding="utf-8")
    gs = replace_block(gs, "COOP_SEED", gas)
    gas_path.write_text(gs, encoding="utf-8")
    print("apps_script.gs 시드 반영:", sum(len(v) for v in rows.values()), "행")

    # 3) 포털 설정 화면에 보이는 코드도 같은 내용으로
    sync_embedded_code()

    # 4) Google Sheets API 로 바로 넣을 수 있는 시드
    write_sheet_seed(rows)


if __name__ == "__main__":
    main()
