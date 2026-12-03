#!/usr/bin/env python3
"""조합원 전용 입장코드 잠금 검증 (데스크톱 1440 · 모바일 390)."""
import sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8765/mymindmap-deploy/irangcoop/index.html"
OUT = "/workspace/mymindmap-deploy/irangcoop"
CODE = "irang2026"
NO_STICKY = ".topbar{position:static !important}.mem-tabbar{position:static !important}"
results, errors = [], []


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)) if detail else ""))


def overflow(page):
    return page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")


def unlock(page, code=CODE):
    page.fill("#gateInput", code)
    page.click("#gateSubmit")
    page.wait_for_timeout(600)


with sync_playwright() as p:
    b = p.chromium.launch()

    # ---------------- 데스크톱 ----------------
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: errors.append("console: " + m.text) if m.type == "error" else None)

    # 1) 해시로 바로 진입 → 입장코드 화면
    page.goto(BASE + "?fresh=1#member/status", wait_until="load")
    page.wait_for_timeout(700)
    check("해시 직접 진입 시 입장코드 화면", page.is_visible("#memberGate") and not page.is_visible("#memContent"))
    check("잠금 상태: 조합원 메뉴 숨김", not page.is_visible("#memNav"))
    check("잠금 상태: 조합원 데이터 미렌더링", page.evaluate("() => document.getElementById('memberRows').innerHTML.trim().length === 0"))
    gate_text = page.inner_text("#memberGate")
    check("잠금 화면에 조합원 명단 비노출", ("김미경" not in gate_text) and ("완납" not in gate_text) and ("1좌" not in gate_text))
    sw, iw = overflow(page)
    check("desktop 잠금 화면 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
    page.screenshot(path=OUT + "/preview-member-gate.png", full_page=True)

    # 2) 일반 포털로 돌아가기
    page.click("#memberGate .gate-back")
    page.wait_for_timeout(400)
    check("일반 포털로 돌아가기", page.is_visible("#publicView") and not page.is_visible("#memberGate"))

    # 3) 상단 [조합원 전용] → 잠금 화면
    page.click('button[data-mode="member"]')
    page.wait_for_timeout(400)
    check("상단 탭으로 진입 시 입장코드 화면", page.is_visible("#memberGate"))

    # 4) 잘못된 코드 거부
    page.fill("#gateInput", "irang2025")
    page.click("#gateSubmit")
    page.wait_for_timeout(400)
    check("잘못된 코드 거부", page.is_visible("#memberGate") and page.is_visible("#gateErr"), page.inner_text("#gateErr"))
    check("잘못된 코드 후 입력칸 초기화", page.input_value("#gateInput") == "")

    # 5) 올바른 코드(대소문자·공백 무시) 통과
    page.fill("#gateInput", "  IRANG2026 ")
    page.click("#gateSubmit")
    page.wait_for_timeout(700)
    check("올바른 코드 통과", (not page.is_visible("#memberGate")) and page.is_visible("#memContent"))
    check("통과 후 조합원 메뉴 표시", page.is_visible("#memNav"))
    check("통과 후 현황 렌더링", "설립동의자" in page.inner_text("#memKpis"))
    check("통과 후 조합원 명단 렌더링", "김미경" in page.inner_text("#memberRows"))

    # 6) 기존 기능: 탭 전환 + 가로 넘침
    for tab, label in [("issues", "현안"), ("bylaws", "정관"), ("members", "조합원"), ("contrib", "기여활동"), ("status", "현황")]:
        page.click(f'.mem-tabs button[data-mtab="{tab}"]')
        page.wait_for_timeout(300)
        sw, iw = overflow(page)
        check(f"desktop {label} 탭 표시·가로 넘침 없음", page.is_visible(f"#m-{tab}") and sw <= iw + 1, f"{sw}/{iw}")

    # 7) 기존 기능: 이름 설정 + 투표
    page.click('.mem-tabs button[data-mtab="issues"]')
    page.wait_for_timeout(300)
    page.locator("#m-issues .issue-card .vote-btn").first.click()
    page.wait_for_timeout(300)
    if page.is_visible("#dNick"):
        page.fill("#dNick", "입장코드검증")
        page.click('form[data-dynf="nick"] button[type="submit"]')
        page.wait_for_timeout(500)
    check("통과 후 투표 동작", "입장코드검증" in page.inner_text("#nickChip"))

    # 8) 관리자 모드 → 입장코드 확인/변경
    page.check("#adminToggle")
    page.wait_for_timeout(400)
    page.click('[data-act="gate-settings"]')
    page.wait_for_timeout(400)
    check("관리자 입장코드 확인", page.is_visible("#dgNew") and CODE in page.inner_text("#paneDyn"), page.inner_text("#paneDyn")[:80].replace("\n", " "))
    page.fill("#dgNew", "irang2027")
    page.click('form[data-dynf="gatecode"] button[type="submit"]')
    page.wait_for_timeout(500)
    check("입장코드 변경 저장", page.evaluate("() => localStorage.getItem('irangcoop.gate.code.v1')") == "irang2027")

    # 9) 잠금 → 새 코드로만 입장
    page.click('[data-act="gate-lock"]')
    page.wait_for_timeout(500)
    check("잠금 동작", page.is_visible("#memberGate") and not page.is_visible("#memContent"))
    check("잠금 시 조합원 데이터 DOM 비움", page.evaluate("() => document.getElementById('memberRows').innerHTML.trim().length === 0"))
    page.fill("#gateInput", CODE)
    page.click("#gateSubmit")
    page.wait_for_timeout(400)
    check("바뀐 코드: 이전 코드 거부", page.is_visible("#memberGate"))
    unlock(page, "irang2027")
    check("바뀐 코드로 입장", not page.is_visible("#memberGate"))
    # 기본값 복구
    page.check("#adminToggle")
    page.wait_for_timeout(300)
    page.click('[data-act="gate-settings"]')
    page.wait_for_timeout(300)
    page.fill("#dgNew", CODE)
    page.click('form[data-dynf="gatecode"] button[type="submit"]')
    page.wait_for_timeout(400)
    check("기본 코드 복구", page.evaluate("() => localStorage.getItem('irangcoop.gate.code.v1')") == CODE)
    ctx.close()

    # ---------------- 모바일 ----------------
    ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("mobile pageerror: " + str(e)))
    page.goto(BASE + "?fresh=1#member/members", wait_until="load")
    page.wait_for_timeout(700)
    sw, iw = overflow(page)
    check("mobile 잠금 화면 표시", page.is_visible("#memberGate"))
    check("mobile 잠금 화면 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
    page.screenshot(path=OUT + "/preview-member-gate-mobile.png", full_page=True)
    page.fill("#gateInput", "wrong!")
    page.click("#gateSubmit")
    page.wait_for_timeout(400)
    check("mobile 잘못된 코드 거부", page.is_visible("#gateErr"))
    unlock(page)
    check("mobile 올바른 코드 통과", not page.is_visible("#memberGate") and page.is_visible("#m-members"))
    sw, iw = overflow(page)
    check("mobile 조합원 탭 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
    page.screenshot(path=OUT + "/preview-member-gate-unlocked-mobile.png", full_page=True)
    ctx.close()
    b.close()

print("\n오류:", errors)
fails = [r for r in results if not r[1]]
print(f"총 {len(results)}개, 실패 {len(fails)}개")
sys.exit(1 if fails or errors else 0)
