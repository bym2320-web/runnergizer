#!/usr/bin/env python3
"""
KKULRUN (꿀런) — 대한민국 공식 등록 마라톤 대회 매일 자동 동기화 스크립트

- 출처: 마라톤온라인 공식 일정표 (http://www.roadrun.co.kr/schedule/list.php + view.php)
- 원칙:
  1. 주최측이 공식 등록한 실제 대회(현재 연도 + 차년도)만 수집하며 임의 추정 날짜를 생성하지 않음.
  2. 대회일시·접수기간(시작/마감)·장소·종목·주최단체·공식 홈페이지를 파싱해
     오늘 날짜(KST) 기준으로 '접수예정 / 접수중 / 마감' 상태를 자동 계산함.
  3. 네트워크 장애나 파싱 결과 비정상(< 10건) 시 기존 korea-races.json 을 절대 덮어쓰지 않음.
"""

from __future__ import annotations

import concurrent.futures
import datetime
import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

LIST_URL = "http://www.roadrun.co.kr/schedule/list.php"
DETAIL_URL_TMPL = "http://www.roadrun.co.kr/schedule/view.php?no={no}"
OUTPUT_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "www",
    "data",
    "korea-races.json",
)
USER_AGENT = "Mozilla/5.0 (compatible; KKULRUN-RaceSync/1.0; +https://github.com/bym2320-web/runnergizer)"
KST = datetime.timezone(datetime.timedelta(hours=9))

MAJOR_KEYWORDS = [
    "서울마라톤",
    "동아마라톤",
    "대구마라톤",
    "JTBC",
    "춘천마라톤",
    "경주국제",
    "경주벚꽃",
    "여수해양",
    "밀양아리랑",
    "고구려",
    "부산바다",
    "서울하프",
    "인천국제하프",
    "송도국제",
    "군산새만금",
    "합천벚꽃",
    "손기정",
    "제주감귤",
    "제주국제관광",
    "상주곶감",
    "트랜스제주",
    "공주백제",
    "박정희",
    "부산브릿지",
    "MBN",
    "서울레이스",
    "경기수원국제",
    "보성녹차",
    "마이런",
    "런온",
    "순천남승룡",
    "안동마라톤",
    "울산태화강",
]


def fetch_euckr(url: str, post_data: Optional[Dict[str, str]] = None, retries: int = 2) -> str:
    data_bytes = None
    headers = {"User-Agent": USER_AGENT}
    if post_data is not None:
        data_bytes = urllib.parse.urlencode(post_data).encode("ascii")
        headers["Content-Type"] = "application/x-www-form-urlencoded"

    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, data=data_bytes, headers=headers)
            with urllib.request.urlopen(req, timeout=14) as resp:
                raw = resp.read()
            return raw.decode("cp949", errors="replace")
        except Exception as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(0.6 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def strip_tags(raw_html: str) -> str:
    text = re.sub(r"<br\s*/?>", " ", raw_html, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = text.replace("\xa0", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def parse_korean_date(text: str) -> Optional[datetime.date]:
    if not text:
        return None
    m = re.search(r"(20\d{2})\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})", text)
    if not m:
        return None
    try:
        return datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def parse_reg_period(raw: str) -> Tuple[str, str, str]:
    """접수기간 문자열에서 (regOpenDate, regCloseDate, regPeriodDisplay) 추출"""
    cleaned = strip_tags(raw)
    if not cleaned:
        return "", "", "공식 홈페이지 확인"

    dates: List[datetime.date] = []
    for m in re.finditer(r"(20\d{2})\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})", cleaned):
        try:
            dates.append(datetime.date(int(m.group(1)), int(m.group(2)), int(m.group(3))))
        except ValueError:
            continue

    if len(dates) >= 2:
        d1, d2 = dates[0], dates[1]
        if d2 < d1:
            d1, d2 = d2, d1
        return d1.isoformat(), d2.isoformat(), f"{d1.strftime('%Y.%m.%d')} ~ {d2.strftime('%Y.%m.%d')}"
    if len(dates) == 1:
        d1 = dates[0]
        if "~" in cleaned and cleaned.find("~") < cleaned.find(str(d1.year)):
            return "", d1.isoformat(), f"~ {d1.strftime('%Y.%m.%d')}"
        return d1.isoformat(), "", f"{d1.strftime('%Y.%m.%d')} ~"
    return "", "", cleaned[:40]


def _match_region_text(text: str) -> Optional[str]:
    if not text:
        return None
    if re.search(r"제주|서귀포|한라산|성산", text):
        return "제주"
    if re.search(r"강원|춘천|강릉|속초|원주|평창|태백|삼척|철원|대관령|인제|홍천|양양|정선|동해|고성", text):
        return "강원"
    if re.search(r"대전|세종|충남|충북|충청|청주|천안|충주|제천|보령|공주|금산|음성|아산|당진|서산|논산|부여|태안", text):
        return "충청"
    if re.search(r"부산|대구|울산|경남|경북|영남|경주|밀양|합천|창원|창녕|구미|포항|안동|영주|문경|상주|김천|거제|진주|양산|영덕|통영|사천|김해|남해|거창|청송|의성", text):
        return "영남"
    if re.search(r"광주|전남|전북|호남|여수|전주|군산|순천|나주|광양|구례|보성|무주|영암|영광|고흥|목포|익산|정읍|남원|완주|담양|해남|신안|고창|부안|화순", text):
        return "호남"
    if re.search(r"서울|경기도?|인천|고양|수원|성남|용인|부천|안산|김포|파주|하남|양평|광명|화성|의정부|남양주|시흥|구리", text) and not re.search(r"경기장", text):
        return "수도권"
    if re.search(r"서울|경기(?!장)|인천|고양|수원|성남|용인|부천|안산|김포|파주|하남|양평|광명|화성|의정부|남양주|시흥|구리", text):
        return "수도권"
    if re.search(r"해외|일본|도쿄|미국|보스턴|뉴욕|시카고|런던|베를린|시드니", text):
        return "해외"
    return None


def normalize_region(area_raw: str, venue: str, name: str) -> str:
    return (
        _match_region_text(area_raw)
        or _match_region_text(venue)
        or _match_region_text(name)
        or "수도권"
    )


def normalize_distances(course_raw: str, name: str) -> List[str]:
    low = f"{course_raw} {name}".lower()
    dists: List[str] = []
    if re.search(r"트레일|trail|산악|오름|울트라|100k|50k", low):
        dists.append("트레일")
    if re.search(r"풀|full|42\.195|42k", low):
        dists.append("풀")
    if re.search(r"하프|half|21\.0975|21k|20k", low):
        dists.append("하프")
    if re.search(r"(^|[^0-9])10\s*k|10\s*km|10키로|10킬로|11k|12k|15k", low):
        dists.append("10K")
    if re.search(r"(^|[^0-9])[357]\s*k|[357]\s*km|5키로|5킬로|건강|걷기", low):
        dists.append("5K")
    if not dists:
        dists.append("10K")
    return dists


def clean_homepage(cell_html: str) -> str:
    # Prefer href inside <a href="...">
    m = re.search(r'href=["\']([^"\']+)["\']', cell_html, flags=re.IGNORECASE)
    candidate = m.group(1).strip() if m else strip_tags(cell_html)
    candidate = candidate.replace("http://http://", "http://").replace("https://https://", "https://")
    candidate = candidate.replace("http://https://", "https://").replace("https://http://", "http://")
    candidate = candidate.strip()
    if not candidate or candidate.lower() in {"http://", "https://", "http://www.", "없음", "-"}:
        return ""
    if not re.match(r"^https?://", candidate, flags=re.IGNORECASE):
        if "." in candidate and " " not in candidate:
            candidate = "http://" + candidate
        else:
            return ""
    parsed = urllib.parse.urlparse(candidate)
    if not parsed.netloc or "." not in parsed.netloc:
        return ""
    return candidate


def compute_status(
    race_date: datetime.date,
    reg_open: str,
    reg_close: str,
    today: datetime.date,
) -> str:
    if race_date < today:
        return "마감"
    d_open = datetime.date.fromisoformat(reg_open) if reg_open else None
    d_close = datetime.date.fromisoformat(reg_close) if reg_close else None
    if d_close and today > d_close:
        return "마감"
    if d_open and today < d_open:
        return "접수예정"
    if d_open and (not d_close or today <= d_close):
        return "접수중"
    if d_close and today <= d_close:
        return "접수중"
    return "접수예정"


def is_major_race(name: str) -> bool:
    compact = re.sub(r"\s+", "", name)
    for kw in MAJOR_KEYWORDS:
        if kw in compact:
            return True
    return False


def collect_race_ids(years: List[int]) -> List[str]:
    seen = set()
    ordered: List[str] = []
    for yr in years:
        html_text = fetch_euckr(
            LIST_URL,
            post_data={
                "syear_key": str(yr),
                "smonth_key": "",
                "area_key": "",
                "course1_key": "",
                "syoil_key": "",
                "take_key": "",
                "search_f": "",
                "search_k": "",
            },
        )
        ids = re.findall(r"view\.php\?no=(\d+)", html_text, flags=re.IGNORECASE)
        print(f"[sync] year={yr}: found {len(set(ids))} registered entries", flush=True)
        for rid in ids:
            if rid not in seen:
                seen.add(rid)
                ordered.append(rid)
    return ordered


def parse_detail_page(race_no: str, today: datetime.date, min_date: datetime.date) -> Optional[Dict[str, Any]]:
    url = DETAIL_URL_TMPL.format(no=race_no)
    detail_html = fetch_euckr(url)

    fields: Dict[str, str] = {}
    for m in re.finditer(
        r"<tr[^>]*>\s*<td[^>]*>([\s\S]*?)</td>\s*<td[^>]*>([\s\S]*?)</td>\s*</tr>",
        detail_html,
        flags=re.IGNORECASE,
    ):
        key = strip_tags(m.group(1))
        if key:
            fields[key] = m.group(2)

    name = strip_tags(fields.get("대회명", ""))
    date_obj = parse_korean_date(strip_tags(fields.get("대회일시", "")))
    if not name or not date_obj:
        return None
    if date_obj < min_date:
        return None

    courses_raw = strip_tags(fields.get("대회종목", ""))
    area_raw = strip_tags(fields.get("대회지역", ""))
    venue = strip_tags(fields.get("대회장소", "")) or area_raw
    organizer = strip_tags(fields.get("주최단체", ""))
    reg_open, reg_close, reg_period = parse_reg_period(fields.get("접수기간", ""))
    homepage = clean_homepage(fields.get("홈페이지", ""))

    region = normalize_region(area_raw, venue, name)
    distances = normalize_distances(courses_raw, name)
    status = compute_status(date_obj, reg_open, reg_close, today)

    return {
        "id": f"roadrun-{race_no}",
        "name": name,
        "date": date_obj.isoformat(),
        "regOpenDate": reg_open,
        "regCloseDate": reg_close,
        "regPeriod": reg_period,
        "month": date_obj.month,
        "region": region,
        "venue": venue,
        "organizer": organizer,
        "rawCourses": courses_raw,
        "distances": distances,
        "status": status,
        "url": homepage or url,
        "sourceName": "마라톤온라인 공식 등록",
        "sourceUrl": url,
        "verified": True,
        "isMajor": is_major_race(name),
    }


def main() -> int:
    now_kst = datetime.datetime.now(KST)
    today = now_kst.date()
    min_date = today - datetime.timedelta(days=14)
    years = [today.year, today.year + 1]

    print(f"[sync] Start KST={now_kst.isoformat()} years={years}", flush=True)
    race_ids = collect_race_ids(years)
    if len(race_ids) < 10:
        print(f"[sync] ERROR: too few race IDs ({len(race_ids)}). Aborting without overwrite.", file=sys.stderr)
        return 1

    races: List[Dict[str, Any]] = []
    failed = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(parse_detail_page, rid, today, min_date): rid for rid in race_ids}
        for fut in concurrent.futures.as_completed(futures):
            try:
                item = fut.result()
                if item:
                    races.append(item)
            except Exception as exc:
                failed += 1
                print(f"[sync] warn id={futures[fut]}: {exc}", file=sys.stderr)

    if len(races) < 10:
        print(f"[sync] ERROR: parsed only {len(races)} upcoming races (failed={failed}). Aborting.", file=sys.stderr)
        return 1

    # Deduplicate by (date, normalized name) just in case
    seen_keys = set()
    unique_races: List[Dict[str, Any]] = []
    races.sort(key=lambda r: (r["date"], r["id"]))
    for r in races:
        key = (r["date"], re.sub(r"\s+", "", r["name"]))
        if key in seen_keys:
            continue
        seen_keys.add(key)
        unique_races.append(r)

    payload = {
        "version": f"verified-{today.strftime('%Y.%m.%d')}",
        "updatedAt": now_kst.replace(microsecond=0).isoformat(),
        "source": "마라톤온라인 공식 등록 일정 (매일 오전 8시 자동 검증)",
        "sourcePortal": "http://www.marathon.pe.kr/schedule_index.html",
        "verifiedOnly": True,
        "count": len(unique_races),
        "races": unique_races,
    }

    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(f"[sync] SUCCESS: saved {len(unique_races)} officially confirmed races (failed={failed}) -> {OUTPUT_PATH}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
