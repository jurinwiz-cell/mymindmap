#!/usr/bin/env python3
"""이랑쿱 포털 UI 검증 + 미리보기 캡처 (로컬 정적 서버에서 실행)."""
import json
import sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8765/mymindmap-deploy/irangcoop/index.html"
OUT = "/workspace/mymindmap-deploy/irangcoop"
errors = []
results = []
NO_STICKY = ".topbar{position:static !important}.mem-tabbar{position:static !important}"


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)) if detail else ""))


def unlock(page):
    page.fill("#gateInput", "irang2026")
    page.click("#gateSubmit")
    page.wait_for_timeout(650)

def overflow(page):
    return page.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")


def run():
    with sync_playwright() as p:
        b = p.chromium.launch()

        # ---------- 데스크톱 ----------
        ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(("console:" + m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(("pageerror", str(e))))
        page.goto(BASE + "?fresh=1")
        page.wait_for_timeout(700)

        sw, iw = overflow(page)
        check("desktop 공개 포털 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
        page.add_style_tag(content=NO_STICKY)
        page.screenshot(path=OUT + "/preview-public-desktop.png", full_page=True)

        page.click('button[data-mode="member"]')
        page.wait_for_timeout(500)
        unlock(page)
        check("조합원 전용 전환", page.is_visible("#memberView") and not page.is_visible("#publicView"))
        check("일반 메뉴 숨김/전용 메뉴 표시", (not page.is_visible("#nav")) and page.is_visible("#memNav"))
        sw, iw = overflow(page)
        check("desktop 설립현황 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
        page.screenshot(path=OUT + "/preview-desktop.png", full_page=True)
        page.screenshot(path=OUT + "/preview-member-desktop.png", full_page=True)

        for tab, name in [("issues", "현안"), ("bylaws", "정관"), ("members", "조합원"), ("contrib", "기여활동")]:
            page.click(f'.mem-tabs button[data-mtab="{tab}"]')
            page.wait_for_timeout(350)
            sw, iw = overflow(page)
            check(f"desktop {name} 탭 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
            if tab == "issues":
                page.screenshot(path=OUT + "/preview-member-issues.png", full_page=True)
            if tab == "bylaws":
                page.screenshot(path=OUT + "/preview-member-bylaws.png", full_page=True)
        ctx.close()

        # ---------- 기능 동작 (저장 포함) ----------
        ctx2 = b.new_context(viewport={"width": 1440, "height": 900})
        page = ctx2.new_page()
        page.on("console", lambda m: errors.append(("console:" + m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(("pageerror", str(e))))
        page.goto(BASE)
        page.wait_for_timeout(600)
        page.click('button[data-mode="member"]')
        page.wait_for_timeout(400)
        unlock(page)

        # 이름 설정
        page.click('[data-act="open-nick"]')
        page.wait_for_timeout(300)
        page.fill("#dNick", "채준배")
        page.click('form[data-dynf="nick"] button[type="submit"]')
        page.wait_for_timeout(400)
        check("이름(닉네임) 설정", "채준배" in page.inner_text("#nickChip"), page.inner_text("#nickChip"))

        # 현안 탭
        page.click('.mem-tabs button[data-mtab="issues"]')
        page.wait_for_timeout(300)
        card = page.locator(".issue-card").first
        before = card.locator(".vote-btn").first.inner_text()
        card.locator(".vote-btn").first.click()
        page.wait_for_timeout(400)
        after = page.locator(".issue-card").first.locator(".vote-btn").first.inner_text()
        check("현안 투표 반영", before != after and "✓" in after, f"{before.strip()} → {after.strip()}")

        first = page.locator(".issue-card").first
        first.locator('form[data-comment] input').fill("UI 검증용 의견입니다.")
        first.locator('form[data-comment] button').click()
        page.wait_for_timeout(400)
        check("현안 의견 등록", "UI 검증용 의견입니다." in page.inner_text(".issue-card"))

        # 현안 등록
        page.click('#ctaIssue')
        page.wait_for_timeout(300)
        page.fill("#dTitle", "UI 검증용 현안")
        page.fill("#dBody", "자동 검증에서 등록한 현안입니다.")
        page.fill("#dOptions", "찬성|반대|보류")
        page.click('form[data-dynf="issue"] button[type="submit"]')
        page.wait_for_timeout(500)
        check("현안 등록", "UI 검증용 현안" in page.inner_text("#issueList"))

        # 관리자 모드 + 결정 확정
        page.check("#adminToggle")
        page.wait_for_timeout(400)
        newcard = page.locator(".issue-card", has_text="UI 검증용 현안").first
        newcard.locator('[data-act="issue-decision"]').click()
        page.wait_for_timeout(300)
        page.fill("#dDecision", "검증용 결정: 찬성으로 확정한다.")
        page.click('form[data-dynf="decision"] button[type="submit"]')
        page.wait_for_timeout(500)
        txt = page.locator(".issue-card", has_text="UI 검증용 현안").first.inner_text()
        check("결정사항 확정", "결정완료" in txt and "검증용 결정" in txt)

        # 정관
        page.click('.mem-tabs button[data-mtab="bylaws"]')
        page.wait_for_timeout(300)
        page.click('[data-act="mem-filter"][data-set="bylaw"][data-val="이슈 있는 조항"]')
        page.wait_for_timeout(300)
        n_bylaws = page.locator(".bylaw").count()
        check("정관 이슈 필터", 0 < n_bylaws < 22, f"{n_bylaws}개 조항")

        page.click('[data-act="mem-filter"][data-set="bylaw"][data-val="전체"]')
        page.wait_for_timeout(300)
        page.click('[data-act="propose"][data-id="A03"]')
        page.wait_for_timeout(300)
        page.fill("#dPropText", "사업구역은 광명시와 인접 시·군, 온라인은 전국으로 한다. (검증 제안)")
        page.fill("#dPropReason", "온라인 수강范围을 분명히 하기 위해")
        page.click('form[data-dynf="proposal"] button[type="submit"]')
        page.wait_for_timeout(500)
        check("정관 수정제안", "검증 제안" in page.inner_text("#bylaw-A03"))

        page.click('#bylaw-A03 [data-act="proposal-status"][data-st="채택"]')
        page.wait_for_timeout(500)
        body = page.inner_text("#bylaw-A03 .bylaw-body")
        check("수정제안 채택 → 원문 반영", "검증 제안" in body, body[:40])

        page.check("#editModeToggle")
        page.wait_for_timeout(300)
        page.click('[data-act="edit-article"][data-id="A03"]')
        page.wait_for_timeout(300)
        page.fill("#ebTitle", "사업구역(수정)")
        page.click('[data-act="save-article"][data-id="A03"]')
        page.wait_for_timeout(400)
        check("편집 모드 조항 저장", "사업구역(수정)" in page.inner_text("#bylaw-A03"))

        # 조합원
        page.click('.mem-tabs button[data-mtab="members"]')
        page.wait_for_timeout(300)
        page.click('[data-act="new-member"]')
        page.wait_for_timeout(300)
        page.fill("#dmName", "검증조합원")
        page.fill("#dmShares", "4")
        page.select_option("#dmPaid", "완납")
        page.click('form[data-dynf="member"] button[type="submit"]')
        page.wait_for_timeout(500)
        check("조합원 등록", "검증조합원" in page.inner_text("#memberRows"))
        check("완납 시 약정금액 자동 반영", "40,000원" in page.inner_text("#memberRows"))

        role_btn = page.locator('[data-act="role-join"]').first
        role_btn.click()
        page.wait_for_timeout(400)
        check("맡을 일 신청", "채준배" in page.inner_text("#roleList"))

        # 기여활동
        page.click('.mem-tabs button[data-mtab="contrib"]')
        page.wait_for_timeout(300)
        page.click('[data-act="new-contrib"]')
        page.wait_for_timeout(300)
        page.fill("#dcContent", "검증용 기여활동 기록")
        page.select_option("#dcCat", "정관")
        page.select_option("#dcStatus", "인정")
        page.click('form[data-dynf="contrib"] button[type="submit"]')
        page.wait_for_timeout(500)
        check("기여활동 등록", "검증용 기여활동 기록" in page.inner_text("#contribRows"))
        page.click('[data-act="mem-filter"][data-set="contrib"][data-val="인정"]')
        page.wait_for_timeout(300)
        check("기여활동 인정 필터", page.locator("#contribRows tr").count() >= 1)

        # 새로고침 후 유지
        page.reload()
        page.wait_for_timeout(900)
        check("새로고침 후 조합원 전용 진입 유지", page.is_visible("#memberView"))
        check("새로고침 후 데이터 유지(현안)", "UI 검증용 현안" in page.inner_text("#issueList"))
        ctx2.close()

        # ---------- 모바일 ----------
        ctx3 = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True)
        page = ctx3.new_page()
        page.on("pageerror", lambda e: errors.append(("pageerror", str(e))))
        page.goto(BASE + "?fresh=1")
        page.wait_for_timeout(700)
        sw, iw = overflow(page)
        check("mobile 공개 포털 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
        page.add_style_tag(content=NO_STICKY)
        page.screenshot(path=OUT + "/preview-public-mobile.png", full_page=True)

        page.click('button[data-mode="member"]')
        page.wait_for_timeout(500)
        unlock(page)
        sw, iw = overflow(page)
        check("mobile 설립현황 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
        page.screenshot(path=OUT + "/preview-mobile.png", full_page=True)
        page.screenshot(path=OUT + "/preview-member-mobile.png", full_page=True)

        for tab, name in [("issues", "현안"), ("bylaws", "정관"), ("members", "조합원"), ("contrib", "기여활동")]:
            page.click(f'.mem-tabs button[data-mtab="{tab}"]')
            page.wait_for_timeout(350)
            sw, iw = overflow(page)
            check(f"mobile {name} 탭 가로 넘침 없음", sw <= iw + 1, f"{sw}/{iw}")
            if tab == "members":
                page.screenshot(path=OUT + "/preview-member-members-mobile.png", full_page=True)
        ctx3.close()
        b.close()


run()
print("\n콘솔/페이지 오류:", len(errors))
for e in errors[:10]:
    print("  ", e)
fails = [r for r in results if not r[1]]
print(f"\n총 {len(results)}개 검사, 실패 {len(fails)}개")
sys.exit(1 if fails or errors else 0)
