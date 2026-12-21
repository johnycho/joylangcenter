---
name: slp-trend
description: 언어치료 최신 동향을 공신력 있는 논문·학회·전문지 근거로 주제 1개 심층 정리해 Slack 케이스 스터디 채널에 "📰 JOY 언어치료 매거진"(Block Kit)으로 공유한다. "언어치료 동향", "언어치료 매거진", "최신 논문 정리해서 공유", "케이스 스터디 자료" 등의 요청에 사용. joy-bot이 매주 월요일 자동 실행한다.
---

# 언어치료 동향 매거진 스킬

언어치료 최신 동향 중 **주제 하나**를 골라, 공신력 있는 자료 여러 편을 근거로 깊게 정리한다. 결과는 JSON으로 만들고
[`tools/joy-bot/trend-notify.py`](../../../tools/joy-bot/trend-notify.py)가 Block Kit 메시지로 꾸며 케이스 스터디 채널에 보낸다.
읽는 사람은 센터 언어재활사 선생님들이다. 사례 회의에서 바로 토론할 수 있는 자료를 목표로 한다.

## 원칙
- **직접 열어 확인한 자료만 인용한다.** 논문은 PubMed·DOI·저널 페이지를 실제로 열어 제목·저자·저널·연도·연구설계를 확인한 것만 쓴다. 기억이나 검색 스니펫만으로 서지를 만들지 않는다. 확인이 안 되면 그 자료는 뺀다.
- **최신성**: 최근 12개월 연구를 먼저 찾는다. 부족하면 발행 기간과 주제 범위를 넓힌다. 오래된 근거를 쓸 때는 최신 연구 동향으로 표현하지 않고 발행 시점을 밝힌다.
- **근거 확보 단계**: 기본은 직접 확인한 관련 자료 2편 이상이며, 동료심사 논문 1편과 공식 학회·기관 가이드라인을 조합할 수 있다. 두 번째 자료가 없으면 직접 확인한 동료심사 논문 1편만으로 범위를 좁혀 작성하고 근거가 제한적임을 밝힌다. 이전 호와 다른 실무형·기초 주제에 기존 검증 근거를 활용할 수 있다.
- **근거 수준을 밝힌다.** 체계적 문헌고찰/메타분석 > RCT > 준실험·단일대상 > 기술·전문가 의견 순으로, 각 자료의 설계와 대상(나이·진단·인원)을 적는다. 소규모·예비 연구는 그렇다고 쓴다.
- **과장 금지.** "효과가 입증됐다" 대신 "~에서 ~가 개선됐다(n=24, 대조군 없음)"처럼 구체적으로. 임상 적용 포인트는 근거가 지지하는 범위 안에서만.
- **저작권.** 초록·본문 문장을 그대로 옮기지 않는다. 한국어로 재구성하고 원문은 링크로만.
- **한국 현장 연결.** 해외 연구를 국내 임상(바우처 회기, 부모 참여, 국내 검사도구 등)에 붙일 때의 고려점을 짚는다.

## 자료 출처

**인용 가능(공신력 있는 1차·2차 자료)**
| 구분 | 출처 | URL |
|---|---|---|
| 논문 검색 | PubMed (E-utilities API) | https://pubmed.ncbi.nlm.nih.gov/ |
| 체계적 문헌고찰 | Cochrane Library | https://www.cochranelibrary.com/ |
| 근거 요약 | ASHA Evidence Maps | https://www.asha.org/evidence-maps/ |
| 근거 DB | speechBITE | https://speechbite.com/ |
| 국제 학술지 | ASHA Journals (AJSLP · JSLHR · LSHSS · Perspectives) | https://pubs.asha.org/ |
| 국제 학술지 | Int J Lang Commun Disord (RCSLT) · J Commun Disord · J Fluency Disord · J Child Lang · Child Lang Teach Ther · Augment Altern Commun · J Autism Dev Disord | 각 저널 사이트 / DOI |
| 국내 학술지 | Communication Sciences & Disorders (한국언어청각임상학회) | https://www.e-csd.org/ |
| 국내 학술지 | 언어치료연구 (한국언어치료학회) 등 | https://www.kci.go.kr/ |
| 전문지·학회 소식 | The ASHA Leader | https://leader.pubs.asha.org/ |
| 전문지·학회 소식 | RCSLT (영국 언어치료사협회) | https://www.rcslt.org/ |
| 국내 협회 | 한국언어재활사협회 | https://www.kslp.org/ |

**발굴용(주제 찾기만, 인용 금지)**: The Informed SLP, SLP 커뮤니티(Reddit r/slp 등), 개인 블로그·SNS. 여기서 본 내용은 반드시 원 논문을 열어 확인한 뒤 원 논문을 인용한다.

**PubMed 최근 논문 찾기** (대괄호는 `%5B` `%5D`로 인코딩해야 한다):
```bash
# 최근 90일, 아동 언어중재 관련
curl -s 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=pub_date&retmax=30&term=(language+intervention+OR+speech-language+therapy)+AND+child*+AND+%22last+90+days%22%5Bdp%5D'
# 서지 확인 (id는 쉼표로)
curl -s 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=<id1>,<id2>'
# 초록
curl -s 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&rettype=abstract&retmode=text&id=<id>'
```
체계적 문헌고찰만 보려면 검색어에 `AND+(systematic+review%5Bpt%5D+OR+meta-analysis%5Bpt%5D)`를 붙인다.

## 분야 (조이 센터 임상과 맞닿은 것 위주, 돌아가며)
아동 언어발달·늦은 말 트기 · 조음·음운 · 유창성(말더듬) · 자폐 스펙트럼·AAC(PECS 등) · 청각장애·청능훈련 · 학령기 읽기·쓰기(난독) · 부모 코칭·가정 중재 · 평가도구·선별검사 · 원격(비대면) 치료·디지털 도구

## 절차

1. **주제 고르기**
   - `~/.orca/bots/joy-bot/state/trend-history.jsonl`(지난 호 기록)을 읽는다. 최근 8호에 나온 주제와 겹치지 않게, 최근 3호와 같은 분야는 피한다.
   - PubMed·ASHA Leader·RCSLT·국내 학술지에서 후보 3개 이상을 찾는다. 12개월 기준에서 자료가 부족하면 검색 기간과 주제 범위를 넓힌다.
   - 사람이 직접 부른 경우 주제를 줬으면 그 주제로, 아니면 후보를 제안해 고르게 한다.
2. **자료 확인**: 직접 확인한 논문·가이드라인 1~4편의 서지(제목·저자 또는 발행기관·저널·연도·DOI/PubMed 링크), 자료 유형·대상·핵심 내용을 확인한다. 두 편을 찾지 못하면 검증된 동료심사 논문 한 편을 중심으로 주장을 줄이고 한계를 밝힌다.
3. **정리**: 아래 JSON 형식으로 쓴다. 글자 수 한도를 지킨다(Slack 블록 한도).
4. **미리보기**: `tools/joy-bot/trend-notify.py --dry-run < issue.json` 로 블록을 확인한다(전송 안 함).
5. **전송**: `tools/joy-bot/trend-notify.py < issue.json`. 성공하면 지난 호 기록에 자동으로 추가된다. 사람이 직접 부른 경우 전송 전에 미리보기를 보여 주고 확인을 받는다.

## JSON 형식

```json
{
  "topic": "주제 한 줄 (40자 이내)",
  "area": "분야 (위 목록 중 하나)",
  "why": "왜 지금 이 주제인가 — 2~3문장",
  "summary": ["핵심 요약 1", "핵심 요약 2", "핵심 요약 3"],
  "evidence": [
    {
      "title": "논문 원제",
      "authors": "제1저자 외",
      "journal": "저널명",
      "year": 2026,
      "design": "연구설계 (예: 체계적 문헌고찰 22편 / RCT)",
      "participants": "대상 (예: 3~5세 언어발달지연 아동 64명)",
      "finding": "핵심 결과 한두 문장 (한국어로 재구성)",
      "url": "https://doi.org/... 또는 https://pubmed.ncbi.nlm.nih.gov/<id>/"
    }
  ],
  "clinical": ["임상 적용 포인트 2~4개 — 회기에서 바로 써 볼 수 있게"],
  "caution": ["한계·주의 1~3개 — 근거 수준, 일반화 범위, 국내 적용 시 고려점"],
  "questions": ["케이스 스터디 토론 질문 2~3개 — 우리 센터 사례에 대입해 볼 질문"]
}
```

- 한도: `topic` 40자, `why` 400자, 요약·적용·주의·질문 각 항목 200자, `finding` 300자, `evidence` 최대 4편.
- `evidence[].url`은 직접 열어 확인한 링크여야 한다.

## 참고
- 블록 레이아웃·전송·지난 호 기록: [`tools/joy-bot/trend-notify.py`](../../../tools/joy-bot/trend-notify.py)
- 자동 실행 지침: [`tools/joy-bot/trend-spec.md`](../../../tools/joy-bot/trend-spec.md)
