# ClassMoney 데이터 구조와 계산 규칙

> 구현하면서 바꿀 때는 이 문서도 함께 고칩니다. 코드의 정확한 모양은 `src/data/types.ts`가 기준입니다.
> 2026-12-10 1차 구현 반영: 회차 항목을 맵으로, 회차 색인 문서(meta/rounds), 로그인 색인(accounts), 체납의 월급 정산, 연체료 반올림 범위, 쉬는 기간.

## 1. 로그인과 역할

| 역할 | 로그인 방식 | 비고 |
|---|---|---|
| 교사 | Google 로그인 | 학급을 만들고 소유 |
| 학급 기기 | 이메일/비밀번호(자동 생성 계정) | 교사가 '학급 기기 연결'로 만들고(`b-xxxxxx@devices.classmoney.app`), 기기에서 한 번 로그인해 둠. 교사 로그인이 풀리지 않게 두 번째 Firebase 앱 인스턴스로 계정을 만듦 |
| 학생 | 이메일/비밀번호(가상 이메일) | `{학급코드}-{번호}@students.classmoney.app` 형태의 가상 주소, 실제 메일 아님 |

- Firebase 비밀번호는 최소 6자입니다. 학생 PIN(4자리)은 `PIN + 학급별 고정 문자열`로 만들어 비밀번호로 씁니다.
- 무료 요금제에는 Cloud Functions가 없어 사용자 지정 권한 정보(custom claims)를 넣을 수 없습니다. 권한은 `classes/{classId}/members/{uid}` 문서로 판단합니다. 보안 규칙의 `get()` 읽기도 요금에 포함되므로, 규칙 검사 횟수를 줄이게 설계합니다.
- 담당 직업 학생의 모듈 권한은 `members.moduleRoles`(예: `["tax","bank"]`)에 반영합니다. 직업을 바꾸면 교사 화면에서 다시 계산해 저장합니다.

## 2. 컬렉션 구조

```
accounts/{uid}                                   // 로그인한 사람 → 학급(로그인 직후 한 번 읽음)
  classId, role("teacher"|"board"|"student"), label

classes/{classId}
  name("25나라"), currency("도토리"), denominations[5,10,50,100], minUnit(5),
  rounding("half_up"|"up"|"down"), mode("physical"|"digital"),
  ownerUid, classCode, studentCount, teacherLockHash, createdAt,
  currencyIcon, lateFeeScope("total"|"perItem"), pauses[{start, end, memo}]   // 쉬는 기간

classes/{classId}/members/{uid}
  role("teacher"|"board"|"student"), slotNo?, moduleRoles[], label, createdAt

classes/{classId}/slots/{slotNo}
  no, nickname, uid?, status("empty"|"pending"|"active"), jobId?

classes/{classId}/jobs/{jobId}
  name, icon, capacity, duty, qualification, salary, order      // 모듈 연결은 modules.jobIds 한 곳에서만

classes/{classId}/modules/{moduleId}             // moduleId = type(모듈 종류당 하나)
  type("tax"|"bank"|"treasury"|"payroll"|"snack"|"rent"|"worklog"|"seats"|"stock"),
  label, icon, placement("board"|"student"|"both"|"off"), jobIds[], order

classes/{classId}/schedules/{scheduleId}
  kind("daily"|"weekly"|"biweekly"|"monthly"|"everyNDays"|"manual"),
  weekday?, dayOfMonth?, n?, startDate, weekdaysOnly?(daily), purpose("salary"|"tax"|"rent"|"savings"|"unemployment")

classes/{classId}/taxes/{taxId}
  name, base("salary"|"seatOwned"|"flat"), method("rate"|"flat"), value, scheduleId,
  lateFeePolicyId?   // 없으면 연체료 없음

classes/{classId}/interestPolicies/{policyId}   // 연체료·예적금 공용
  name, method("rate"|"flatPerPeriod"|"flatOnce"), ratePercent?, amount?, compounding("simple"|"compound"),
  periodUnit("day"|"week"|"month")

classes/{classId}/rounds/{roundId}               // 회차(멱등 처리 기준). 학생 항목은 맵으로 한 문서에(읽기 1회)
  purpose("salary"|"tax"|"rent"), scheduleId, taxId?, dueDate, createdAt, closedAt?,
  items{ slotNo: { amount, status("due"|"paid"|"arrears"), at?, by?, ledgerId? } },
  payout?{ processedAt, processedBy, asOf, lines{slotNo: {gross, arrearsIds[], principal, lateFee, net}}, ledgerIds[], entries[] }  // 월급 지급 완료

classes/{classId}/meta/rounds                    // 회차 색인(큰 조회 없이 현재 회차 찾기)
  lastGenerated{scheduleId: date}, currentTax{taxId: roundId}, recentSalary[roundId](최근 30개)

classes/{classId}/arrears/{sourceRoundId}_{slotNo}   // 체납(ID 고정 → 자동 체납과 '못 냄'이 겹쳐도 한 건)
  slotNo, sourceRoundId, taxId, principal, policyId?, since(=회차 납부일), createdBy, createdAt,
  settledAt?, settledRoundId?(월급에서 뗀 회차), cancelledAt?(국세청 판에서 되돌림)

classes/{classId}/ledger/{entryId}               // 원장: 수정·삭제 금지, 취소는 reversalOf로
  type, amount, from("treasury"|"slot:3"|"issue"|"external"|"bank"),
  to(...), bucket("treasury"|"bank"|"payroll"), refType?, refId?, memo, date,
  createdBy("teacher"|"slot:3"|"auto"), createdAt, treasuryAt?(금고 기록만), reversalOf?

classes/{classId}/treasury/summary               // 요약 문서(실시간 구독용)
  income, expense, balance, updatedAt
classes/{classId}/summaries/bank                 // 발행된 이자 합계
  issuedInterest, updatedAt

classes/{classId}/config/bank                    // 은행 공통 주기(교사만). 예금·적금 모든 상품이 함께 씀
  kind("daily"|"weekly"|"biweekly"|"monthly"|"everyNDays"), dayMode("joinDay"|"fixed"),
  weekday(0~6, 매주·격주+fixed), dayOfMonth(1~31, 매월+fixed), everyN(N일마다), weekdaysOnly(매일: 토·일 건너뛰기)
  // 문서가 없으면 상품의 예전 설정(periodUnit, installmentDayMode/installmentWeekday)으로 계산

classes/{classId}/bankProducts/{productId}
  kind("deposit"|"savings"), name, icon, termPeriods(은행 주기 몇 번 = 적금 회차 수),
  periodUnit("day"|"week"|"month", 예전 설정), ratePercent(은행 주기마다), compounding,
  minAmount?, maxAmount?(예금), installmentMin?, installmentMax?(적금, 같으면 고정),
  installmentDayMode("sameWeekday"|"fixedWeekday"), installmentWeekday?(예전 설정), active, order

classes/{classId}/bankAccounts/{accountId}
  slotNo, productId, product{가입 당시 조건 복사 + cycle(가입 당시 은행 주기)}, openedBy, openedAt, startDate, maturityDate,
  principal(예금), installments[{n, dueDate, paid, amount, paidAt, by, ledgerId}](적금),
  depositLedgerId?, status("open"|"paidOut"|"closedEarly"|"cancelled"),
  payout?{principal, interest, at, by, early, ledgerIds[]}     // autopay는 3단계(디지털 모드)에서 추가

classes/{classId}/wallets/{slotNo}               // 디지털 모드 전용 잔액
  balance, updatedAt

classes/{classId}/seats/{seatId}
  layoutId, x, y, w, h, rotation, label, rent, salePrice,
  owner("nation"|slotNo), tenantSlotNo?, contractStart?, contractEnd?
classes/{classId}/seatLayouts/{layoutId}
  name, template, landmarks[{type, x, y, weight}], pricingMethod, pricingParams, active

classes/{classId}/snacks/{snackId}
  name, icon, price, stock, active, createdBy
classes/{classId}/snackRules/current
  saleWindows[{weekday, start, end}], limits[{period, scope, max}], revenueTo, splitRatio?
classes/{classId}/snackSales/{saleId}
  snackId, slotNo, qty, price, createdBy, createdAt
classes/{classId}/snackChangeRequests/{reqId}    // 수정은 교사 승인
  snackId, before, after, requestedBy, status("pending"|"approved"|"rejected")
classes/{classId}/snackRequests/{reqId}          // 간식 요청(특권)
  item, qty, memo, requestedBy, status("requested"|"planned"|"bought"|"onHold")

classes/{classId}/worklog/{date}
  checks{ slotNo: { done, checkedBy, at } }

classes/{classId}/summaries/board                // 학급용 화면이 구독하는 요약
  currentTaxRound, collected, expected, arrearsCount, maturingThisWeek, ...
```

## 3. 주기 작업 처리 (서버 예약 실행 없음)

- 교사용·학급용 화면이 열리면 `schedules`를 보고 **오늘까지 생겨야 하는 회차**를 계산합니다.
- 회차 ID는 `{purpose}-{scheduleId}-{YYYY-MM-DD}`로 고정합니다(세금은 purpose 자리에 `tax_{taxId}`). 이미 있으면 다시 만들지 않습니다(트랜잭션으로 중복 방지).
- 처음 열 때 최대 56일 전까지만 거슬러 올라가 만들고, 쉬는 기간(`pauses`)의 날짜는 건너뜁니다.
- 새 세금 회차가 생기면 지난 세금 회차를 닫고, 아무 표시도 없던 학생은 자동 체납(`createdBy: "auto"`)으로 넘깁니다.
- 주기를 바꾸면 `lastGenerated`를 어제로 돌려 오늘 회차부터 다시 계산합니다.

### 3.1 월급날 체납 정산(실물 모드)
- 국세청은 이번 회차 납부/못 냄만 표시하고, 체납은 월급날 정산표에서 뗍니다.
- 오래된 체납부터 한 건씩 통째로, 월급 안에 들어가는 만큼만 뗍니다(`chooseArrearsDeduction`). 연체료 기준일은 월급 회차 날짜입니다.
- '지급 완료 처리' 때 장부: 월급 `issue → slot`, 밀린 세금·연체료 `slot → treasury`. '지급 취소'는 같은 금액의 취소 기록을 남기고 체납을 다시 엽니다.
- 디지털 모드의 월급 입금, 원천징수, 적금 자동이체도 같은 방식으로 처리합니다.
- 날짜 계산은 항상 `Asia/Seoul` 기준입니다.

## 4. 반올림

```
roundToUnit(x, minUnit, mode):
  q = x / minUnit
  half_up → floor(q + 0.5) * minUnit
  up      → ceil(q) * minUnit
  down    → floor(q) * minUnit
```
- 계산 도중에는 반올림하지 않고, **최종 금액에서 한 번만** 반올림합니다.

## 5. 이자·연체료 계산

기간 수 p, 원금 P, 기간 이율 r(예: 5% → 0.05)

| 방식 | 계산 |
|---|---|
| 단리 | P × r × p |
| 복리 | P × ((1 + r)^p − 1) |
| 기간당 정액 | amount × p |
| 한 번만 정액 | amount (p ≥ 1이면) |

- **예·적금의 한 기간 = 은행 주기 한 번**(config/bank). 날짜 계산은 `src/domain/savings.ts`의 `cycleDates`입니다.
- **예금 이자**: 원금 P, 기간 p = termPeriods
- **적금 이자**(단리 기준): 회차 k(1..n)에 낸 금액 a_k는 남은 기간 (n − k + 1) 동안 이자가 붙습니다.
  `이자 = Σ (낸 회차만) a_k × r × (n − k + 1)`. 미납 회차는 합계에서 빠집니다.
  복리를 고르면 각 회차에 `a_k × ((1 + r)^(n − k + 1) − 1)`을 씁니다.
- **중도 해지**: 이자 0, 낸 원금만 돌려줍니다.
- **연체료**: 체납 원금 P, 체납 시작일부터 지난 기간 수 p(정책의 기간 단위: 일·주·월, 내림. 월은 달력 기준)에 위 표를 적용합니다.
  체납이 여러 건이면 학급 설정 `lateFeeScope`에 따라 **학생별 합계로 한 번만**(total) 또는 **한 건마다 따로**(perItem) 반올림합니다.
- 결과는 최소 단위로 반올림합니다. 작은 금액은 반올림 때문에 0이 되거나 커질 수 있으므로, 설정 화면에 미리보기를 보여 줍니다.

## 6. 권종 나누기 (월급날 정산표)

- 큰 권종부터 나눕니다(예: 150 → 100×1, 50×1).
- 금액이 최소 단위로 나누어떨어지지 않으면 오류로 표시합니다.

## 7. 보안 규칙 원칙

- 학급 문서는 해당 학급의 `members`만 읽을 수 있습니다.
- 설정 변경, 지출 입력, 승인은 교사만 할 수 있습니다.
- 학급 기기와 담당 직업 학생은 자기 모듈의 '기록 추가'만 할 수 있습니다(예: 국세청 → 회차 항목의 status 변경).
  1차 규칙(`firestore.rules`): 학급 기기는 rounds·arrears·treasury·summaries·bankAccounts·meta의 만들기·고치기와 ledger 만들기만 허용합니다.
  학급 기기에서는 판에 들어갈 때 고른 담당 학생을 `createdBy`에 남깁니다(학생 개인 인증은 3단계).
- 학생은 자기 `wallets`, `bankAccounts`, 자기 관련 `ledger`만 읽습니다(3단계 규칙에 반영).
- `ledger`는 생성만 허용하고, 수정·삭제는 막습니다.
- 학생 송금은 허용된 목적(`rent`)과 계약 상대에게만 허용합니다.

## 1-B단계 추가 (2026-12-11)

```
classes/{classId}/worklog/{YYYY-MM-DD}           // 업무 체크: 하루에 문서 하나
  date, checks{ slotNo: {by, at} }

classes/{classId}/config/snack                   // 간식소 설정(교사만)
  windows[{weekday, start, end}], limits[{period("day"|"week"|"window"), scope("total"|"perItem"), max}],
  revenueTo("treasury"|"operator"|"split"|"record"), treasuryPercent, lowStock, vatOn, vatPercent
classes/{classId}/snackItems/{id}                // 학급 기기는 새로 등록 + 재고(stock)만 바꿈
  name, icon, price, stock, active, order, createdBy, createdAt, updatedAt
classes/{classId}/snackSales/{id}                // 판매 기록(취소는 cancelledAt 표시, 금고 몫은 장부에 취소 기록)
  itemId, itemName, icon, price, buyer, date, windowIndex, by, at, treasuryAmount, ledgerId, cancelledAt, cancelledBy
classes/{classId}/snackDays/{YYYY-MM-DD}         // 하루 판매 요약(구매 제한 확인·판매 판 숫자, 구독 1개)
  date, count, revenue, buys{slot:{itemId:n}}, wbuys{windowIndex:{slot:{itemId:n}}},
  vat{ paid, entries[{id(장부 ID), amount}] }        // 나라 금고에 넣은 부가세(없으면 아직 안 넣음)
classes/{classId}/snackChanges/{id}              // 이미 등록한 물건 바꾸기 → 교사 승인 대기함
  itemId, itemName, before{name,icon,price,stock}, after{...}, by, at, status("pending"|"approved"|"rejected"), decidedAt
classes/{classId}/snackOrders/{id}               // 간식 요청
  name, qty, memo, by, at, status("requested"|"planned"|"bought"|"held"), itemId, updatedAt

classes/{classId}/seatMap/main                   // 자리 배치 + 소유·임대·가격(한 문서, 구독 1개)
  width, height(칸 단위; 책상 = 2 × 1.5칸), teacherDesk("top"|"bottom"),
  seats{ id: {x, y, no, owner(null=나라), tenant, manualRent, prefCount} },
  landmarks{ id: {type, label, x, y, w, h, pref} },
  priceMode("manual"|"survey"|"auto"), baseRent, perPref, perPoint, saleMultiplier, showEmpty, updatedAt
classes/{classId}/seatMap/saved                  // 보관한 배치 목록(편집 화면에서 필요할 때만 한 번 읽음, 구독 안 함)
  layouts{ id: {name, savedAt, width, height, teacherDesk,
                seats{ id: {x, y, no, occupant(그때 앉은 학생)} }, landmarks{…}} }

classes/{classId}/config/rent                    // includeTreasury, lateFeeOn, lateFeePolicyId
classes/{classId}/summaries/rent                 // 나라 금고에 넣지 않을 때 따로 모은 임대료: collected
classes/{classId}/schedules/rent-main            // 임대료 주기(= 임대 계약 기간)
```

- **간식소 판매**: 재고 −1, 하루 요약 갱신, 매출 설정이 나라 금고(또는 비율)면 `snack_sale` 장부 기록(학생 → 나라 금고). 구매 제한은 하루 요약 문서(주 단위면 그 주의 요약 문서들)로 확인합니다. 선생님은 판매 시간·구매 제한을 넘겨 팔 수 있습니다.
- **간식소 부가세**: 하루 부가세 = `vatOf(그날 revenue, vatPercent)`(합계에서 한 번만 최소 단위로 맞춤). 교사가 넣으면 `(부가세 − vat.paid)`가 0보다 클 때만 `snack_vat` 장부 기록(`snack` → 나라 금고, refType `snackDay`, refId 날짜)을 남기고 `vat`에 더합니다(여러 번 눌러도 두 번 들어가지 않음). 취소는 그날 `vat.entries`를 모두 취소 기록으로 되돌립니다. `revenueTo=treasury`이면 넣지 않습니다.
- **바꾸기 승인**: 승인할 때 `after.stock − before.stock`만큼만 재고를 더하고 빼서, 그사이 판매로 줄어든 재고를 살립니다.
- **임대료 회차**: `rent-{scheduleId}-{날짜}`. 나라 소유 자리(`owner=null`)에 세입자가 있으면 그 학생 항목(여러 자리면 합계). 새 회차가 생기면 지난 회차의 '안 냄'은 '못 냄'이 되고, 임대료 관리(밀린 임대료)에서 나중에 받습니다. 체납 문서(`arrears`)를 만들지 않으므로 **월급에서 떼지 않습니다**. 연체료를 켜면 늦게 받을 때 연체료(`rent_late_fee`)를 함께 기록합니다.
- **임대료 장부 칸**: '나라 금고 포함'이면 `treasury`(금고 수입), 아니면 `rent`(따로 모음, `summaries/rent`). 항목마다 `bucket`을 남겨, 설정을 바꿔도 취소는 원래 칸에서 합니다.
- **자리 매매**: 나라 자리를 학생에게 팔면 `seat_sale` 장부 기록(학생 → 나라 금고)과 주인 변경. 학생끼리 매매·임대는 실물 모드에서 기록하지 않습니다.
- `meta/rounds`에 `currentRent{scheduleId: roundId}`, `recentRent[]`(최근 30개)를 더했습니다.

## 3단계 추가: 학생 계정·디지털 통장 (2026-12-11)

```
classCodes/{CODE}                                // 로그인 전 학생 화면이 읽는 공개 문서(한 개씩만 읽기, 목록 불가)
  classId, name, studentCount, gens{slotNo: n}, states{slotNo: "active"|"none"}, updatedAt
classes/{classId}/joins/{uid}                    // 학생 가입 요청(학생 본인이 만들고, 교사가 승인·거절하며 지움)
  slotNo, nickname, gen, at
classes/{classId}/wallets/{slotNo}               // 학생 통장(디지털 모드)
  balance, updatedAt, lastRentRef?(학생끼리 임대료 보낼 때 보안 규칙 확인용)
classes/{classId}/rentP2P/{rentRoundId}_{seatId} // 학생끼리 임대료 보낸 기록(회차·자리마다 한 번)
  roundId, seatId, seatNo, from, to, amount, ledgerId, at
```

- **학생 로그인**: Firebase 이메일/비밀번호 방식을 가상 주소로 씁니다. 주소 `s-{학급코드 소문자}-{번호}-{세대}@students.classmoney.app`, 비밀번호 `{PIN}#{학급코드}`. PIN 초기화는 `classCodes.gens[번호]`를 하나 올려 새 주소로 다시 가입하게 합니다(관리자 SDK 없이).
- **승인**: `members/{uid}`(role `student`, slotNo, moduleRoles), `accounts/{uid}`(slotNo 포함), 번호 칸(uid, nickname), `classCodes.states`를 쓰고 가입 요청을 지웁니다.
- **moduleRoles**: 교사 화면이 열릴 때 직업·모듈 담당에 맞춰 다시 맞춥니다. 비어 있지 않으면 보안 규칙에서 학급 기기와 같은 범위로 씁니다.
- **통장 잔액**: `ledgerWrite`가 `from`/`to`의 `slot:N`만큼 `wallets/N.balance`를 증감(Firestore `increment`)합니다. 취소 기록도 같은 함수를 거치므로 잔액이 자동으로 되돌아옵니다.
- **장부 유형 추가**: `rent_p2p`(학생 → 학생 임대료), `adjust`(교사 넣기·빼기).
- **원천징수**: 디지털 월급 처리 때 열린 세금 회차의 `due` 항목을 `paid`로 바꾸고 `payout.withheld[{rid, key, amount}]`에 남깁니다. 월급 취소 시 그 항목을 `due`로 되돌립니다.
- **자동이체**: `bankAccounts`에 `autopay`, `autopayAmount`. 앱이 열릴 때(교사·학급 기기는 전체, 학생은 자기 계좌) 납입일이 된 회차를 한 번 넣습니다. 잔액이 모자라면 넣지 않고, 다음 회차 날이 지나면 미납이 됩니다.
- **최근 거래 읽기**: 문서 ID가 시간순(시각 + 같은 기기 안 순번 + 무작위)이므로 `orderBy(documentId) + limitToLast(n)`로 복합 색인 없이 읽습니다.
- **보안 규칙(3단계)**: 학생은 내 통장·내 계좌·내 번호가 들어간 장부만 읽습니다. 쓰기는 ① 내 통장 줄이기, ② 내 계좌의 `installments`·`autopay`·`autopayAmount`, ③ `from`이 나인 장부·임대료 송금 기록 만들기, ④ 같은 쓰기에서 만든 `rentP2P` 금액만큼 집주인 통장 늘리기만 허용합니다.

## 4단계 추가: 주식·실업급여·보험·자리 경매·신용등급·사용량 (2026-12-11)

```
classes/{classId}/stockMarket/main        // 종목과 시세(교사만 씀)
  stocks{stockId: {name, icon, price, active, order, history[{d, price}](최근 40개)}}, feePercent, open, news[{d, text}](최근 10개), updatedAt
classes/{classId}/stockHoldings/{slotNo}   // 학생별 보유 주식(교사·학급 기기·담당 학생·본인만 읽기)
  positions{stockId: {qty, cost}}, updatedAt
classes/{classId}/stockTrades/{id}         // 매매 기록(본인·담당만 읽기)
  slotNo, stockId, stockName, side(buy|sell), qty, price, gross, fee, total, costRemoved, ledgerIds, entries, by, at, cancelledAt
summaries/stock                            // 주식 시장 현금(cash: 학생이 산 돈 − 판 돈), 수수료 합계(fees)
config/unemployment                        // on, amount, maxCount(0은 제한 없음)
summaries/unemployment                     // counts{slotNo: 받은 횟수}
insuranceProducts/{id}                     // 보험 상품(교사만 씀): name, icon, premium, payout, termWeeks, maxClaims, covers, active, order
insurancePolicies/{id}                     // 가입(본인·담당만 읽기): slotNo, productId, product(가입 때 조건 복사), startDate, endDate,
                                           //   premiumLedgerId, status(active|cancelled), claims[{id, reason, status(pending|approved|rejected), amount, ledgerId}], hasPending
summaries/insurance                        // 받은 보험료 합계(premiums), 준 보험금 합계(payouts)
auctions/{id}                              // 자리 경매: seatId, seatNo, kind(buy|lease), startPrice, step, bids[{slotNo, amount, at}],
                                           //   status(open|closed|cancelled), winner, price, ledgerId, before{owner, tenant, auctionRent}
config/credit                              // windowDays, base, taxPaid, taxLate, rentPaid, rentLate, insPaid(적금 넣음), insMissed, grades[{label, min}], adjust{slotNo: 점수}
summaries/credit                           // computedAt, from, to, scores{slotNo: {score, grade, counts}}
config/usage                               // 사용량 알림 기준: on, reads, writes
usage/{YYYY-MM-DD}                         // 학급 하루 사용량(대략값): reads, writes, date, updatedAt
```

- **장부 유형 추가**: `stock_buy`, `stock_sell`, `stock_fee`, `unemployment`, `insurance_premium`, `insurance_payout`, `auction`. 장부 구분(bucket)에 `stock`, `insurance`.
- **자리**: `Seat.auctionRent`가 있으면 가격 방식과 관계없이 그 금액이 임대료입니다. 세입자가 바뀌면 지웁니다.
- **실업급여**: 월급 회차 항목 `kind: 'unemployment'`. 처리 기록 `payout.unemp{paid[], reset{slotNo: 이전 횟수}}`로 월급 취소 때 횟수를 되돌립니다.
- **신용 점수**: `src/domain/credit.ts`의 순수 함수(0~1000으로 자름). 기간 안의 회차(`rounds`, dueDate 기준)와 적금 계좌를 읽어 계산하고 요약 문서 하나에 씁니다.
- **사용량 세기**: Firestore 어댑터가 서버에서 읽은 문서 수와 쓰기 수를 셉니다(캐시 제외, 빈 목록 읽기는 1회). 기기 안(`localStorage`)에 모았다가 30분마다·화면을 닫을 때 `increment`로 더합니다.
- **학급 코드**: 만들 때 `classCodes/{코드}`가 이미 있으면 다시 뽑습니다(최대 6번).
- **보안 규칙(4단계)**:
  - `stockHoldings`·`stockTrades`·`insurancePolicies`: 교사·학급 기기·담당 학생, 그리고 본인만 읽습니다. 쓰기는 학급 기기·담당 학생과 교사만 합니다.
  - `stockMarket`·`insuranceProducts`·`config`: 교사만 씁니다.
  - `auctions`: 학급 기기·담당 학생이 만들고 고칩니다. `seatMap`은 학급 기기가 `seats`·`updatedAt`만 바꿉니다(배치·가격 설정은 교사만).
  - `usage`: 학급 구성원 누구나 `reads`·`writes`·`date`·`updatedAt`만, 그리고 늘리기만 할 수 있습니다.
