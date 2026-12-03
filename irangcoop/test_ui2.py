#!/usr/bin/env python3
"""추가 흐름 검증: 닉네임 게이트, 해시 진입, 공개 포털 입력, 시트 payload."""
import sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8765/mymindmap-deploy/irangcoop/index.html"
results = []
errors = []


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)) if detail else ""))


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append("console:" + m.text) if m.type == "error" else None)

    # 1) 해시로 바로 조합원 전용 진입
    page.goto(BASE + "#member/bylaws")
    page.wait_for_timeout(700)
    page.fill("#gateInput", "irang2026")
    page.click("#gateSubmit")
    page.wait_for_timeout(650)
    check("해시 진입(#member/bylaws)", page.is_visible("#memberView") and page.is_visible("#m-bylaws"))

    # 2) 이름 없이 투표 → 이름 설정 창 → 이어서 투표
    page.click('.mem-tabs button[data-mtab="issues"]')
    page.wait_for_timeout(300)
    page.locator(".issue-card").first.locator(".vote-btn").first.click()
    page.wait_for_timeout(400)
    check("이름 없을 때 이름 요청", page.is_visible("#dNick"))
    page.fill("#dNick", "테스트조합원")
    page.click('form[data-dynf="nick"] button[type="submit"]')
    page.wait_for_timeout(600)
    first = page.locator(".issue-card").first.inner_text()
    check("이름 설정 후 투표 이어짐", "테스트조합원" in page.inner_text("#nickChip") and "✓" in first)

    # 3) 투표 선택 변경
    card = page.locator(".issue-card").first
    card.locator(".vote-btn").nth(1).click()
    page.wait_for_timeout(400)
    check("투표 선택 변경", "✓" in page.locator(".issue-card").first.locator(".vote-btn").nth(1).inner_text())

    # 4) 관리자 모드가 꺼져 있으면 결정 버튼이 없다
    check("관리자 모드 꺼짐: 결정 버튼 숨김", page.locator('[data-act="issue-decision"]').count() == 0)

    # 5) 공개 포털: 원하는 것 남기기
    page.click('button[data-mode="public"]')
    page.wait_for_timeout(400)
    page.click('[data-act="open-wish"]')
    page.wait_for_timeout(300)
    page.fill("#wName", "검증")
    page.fill("#wText", "공개 포털 검증용 의견")
    page.click('#formWish button[type="submit"]')
    page.wait_for_timeout(500)
    check("공개 포털 입력", "공개 포털 검증용 의견" in page.inner_text("#wishes"))

    # 6) ESC 로 모달 닫기
    page.click('[data-act="open-wish"]')
    page.wait_for_timeout(250)
    page.keyboard.press("Escape")
    page.wait_for_timeout(250)
    check("ESC 모달 닫기", not page.is_visible("#modal"))

    # 7) 시트 payload 형식(로컬 큐 대신 직접 함수 검증): sendToSheet 없이도 저장되는지
    stored = page.evaluate("() => { const s = JSON.parse(localStorage.getItem('irangcoop.data.v1')); return {issues: s.coop.issues.length, members: s.coop.members.length, nick: localStorage.getItem('irangcoop.nick.v1')}; }")
    check("localStorage 저장", stored["issues"] >= 6 and stored["nick"] == "테스트조합원", stored)
    b.close()

print("\n오류:", errors)
fails = [r for r in results if not r[1]]
print(f"총 {len(results)}개, 실패 {len(fails)}개")
sys.exit(1 if fails or errors else 0)
