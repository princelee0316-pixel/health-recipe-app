# 헬스 레시피

요다맨 윤수민 쇼츠 5개의 고단백 밀프렙 레시피입니다. 폰 홈 화면에 추가하는 설치형 웹앱이고, 한 번 연 뒤에는 오프라인에서도 열립니다.

공개 주소는 [https://princelee0316-pixel.github.io/health-recipe-app/](https://princelee0316-pixel.github.io/health-recipe-app/) 입니다. `main`에 배포 워크플로가 올라가고, 저장소 Pages 소스가 GitHub Actions로 켜진 뒤에 이 주소가 열립니다.

## 화면

- **레시피** — 5개 카드. 1인분 칼로리·단백질, 1인분 원가, 배치 원가, 재료 총량, 순서. 제목 옆 유튜브 버튼은 `https://youtube.com/shorts/<videoId>` 로 그 쇼츠를 엽니다.
- **장바구니** — 레시피와 배치 배수를 고르면 재료가 합쳐집니다. 포장 용량, 가격, 판매처(쿠팡 / 다른 국내몰), 항목 금액, 합계가 나옵니다. 선택은 이 기기의 `localStorage`에 남습니다.
- **재료 가격표** — `data/prices_coupang.json`의 재료 전부. 맨 위와 화면 상단에 기준일이 있습니다.

금액은 전부 JSON에 있는 숫자입니다. 1인분·배치 원가는 `prices_computed.json`의 `per_serving`과 `total`입니다. 장보기 합계는 같은 파일의 필요량을 포장 크기로 나눠 올린 구매 금액입니다.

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
