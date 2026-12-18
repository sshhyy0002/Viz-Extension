# 대시보드 링크 : https://sshhyy0002.github.io/Viz-Extension/


# Tableau Viz-Extension

서울 따릉이 대여소 대여건수를 보여 주는 인터랙티브 대시보드입니다.
Tableau 대시보드 extension(SpikeMap, DistrictBar, StationCard, InsightCards, KpiCards, RankBars, HourBars)을
Tableau 없이 브라우저에서 돌아가게 만든 웹 버전입니다.

> 데이터는 테스트용 가상 데이터입니다.

## 기능
- 지도: 대여소를 누르면 그 자치구 대여소만 빛나고 확대
- 상단 바: 자치구 선택, ◀ 순위 ▶ 이동, 자치구 투어, CSV 다운로드
- 대여소 정보 카드, 인사이트 카드, KPI, 자치구 순위, 시간대별 비중이 함께 바뀜

## 구성
- `index.html`: 대시보드 화면(1600×1000, 창 너비에 맞춰 축소)
- `data/`: 대여소·시간대 데이터(JSON)
- 각 extension 폴더: Tableau extension 코드 그대로, `lib/`의 shim이 Tableau API를 대신함
- `.nojekyll`: GitHub Pages가 파일을 가공하지 않고 그대로 올리게 함
