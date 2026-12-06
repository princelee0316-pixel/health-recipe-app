# 헬스 레시피

요다맨 윤수민 쇼츠 5개의 고단백 밀프렙 레시피입니다. 폰 홈 화면에 추가하는 설치형 웹앱이고, 한 번 연 뒤에는 오프라인에서도 열립니다.

공개 주소는 [https://princelee0316-pixel.github.io/health-recipe-app/](https://princelee0316-pixel.github.io/health-recipe-app/) 입니다. `main`에 배포 워크플로가 올라가고, 저장소 Pages 소스가 GitHub Actions로 켜진 뒤에 이 주소가 열립니다.

## 화면

- **레시피** — 카드에 분류, 단백질, 매크로, 원가. `1인분`과 `대용량(밀프랩)`을 바꿀 수 있고, 있는 분류와 재료 해시태그만 필터가 됩니다. 제목 옆 빨간 버튼은 `https://youtube.com/shorts/<videoId>` 입니다. 카드를 누르면 재료 그램과 순서가 열립니다.
- **장바구니** — 담은 레시피의 재료를 합칩니다. `3통`–`6통`은 그 인분만큼 양을 줄이거나 늘리고, 원래 12인분인 레시피는 그 비율로 계산합니다. 체크하면 취소선이 그어지고 합계에서 빠집니다.

금액과 매크로는 JSON에 있는 1인분 값과 인분 수를 곱한 것입니다. 화면의 기준일 새로고침 버튼은 가격을 바꾸지 않습니다. 가격을 바꿀 때는 채팅에서 쿠팡 가격 새로고침을 부탁하면 됩니다.

## 가격 바꾸기

앱은 숫자를 코드에 넣지 않고 JSON을 다시 받아 옵니다. 가격을 바꿀 때는 이 파일을 교체하면 됩니다.

- `data/prices_coupang.json` — 포장 용량, 가격, 판매처, `checked_at`
- `data/prices_computed.json` — 레시피별 1인분·배치 원가와 재료별 금액, `checked_at`
- `data/recipes.json` — 레시피 5개

`checked_at`이 화면의 기준일입니다. 지금 데이터는 **2026-12-07 02:09 KST** 입니다. 온라인으로 다시 열면 새 JSON을 쓰고, 그다음부터는 오프라인에도 그 값이 남습니다.

## 홈 화면에 추가 (Chrome, Galaxy Z Fold)

1. Chrome에서 위 주소를 엽니다.
2. 메뉴에서 **홈 화면에 추가** 또는 **앱 설치**를 누릅니다.
3. 이름 `헬스 레시피`로 설치됩니다. 접힌 화면과 펼친 화면 모두에서 씁니다.

## 직접 띄워 보기

주소 경로가 `/health-recipe-app/` 일 때 매니페스트와 서비스 워커가 맞습니다.

```bash
mkdir -p /tmp/pages
ln -sfn "$PWD" /tmp/pages/health-recipe-app
python3 -m http.server 8765 --directory /tmp/pages
```

브라우저에서 http://localhost:8765/health-recipe-app/ 를 엽니다.
