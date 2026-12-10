# ClassMoney 데이터 구조와 계산 규칙

> 초안입니다. 구현하면서 바꿀 때는 이 문서도 함께 고칩니다.

## 1. 로그인과 역할

| 역할 | 로그인 방식 | 비고 |
|---|---|---|
| 교사 | Google 로그인 | 학급을 만들고 소유 |
| 학급 기기 | 이메일/비밀번호(자동 생성 계정) | 교사가 '학급 기기 연결'로 만들고, 기기에서 한 번 로그인해 둠 |
| 학생 | 이메일/비밀번호(가상 이메일) | `{학급코드}-{번호}@students.classmoney.app` 형태의 가상 주소, 실제 메일 아님 |

- Firebase 비밀번호는 최소 6자입니다. 학생 PIN(4자리)은 `PIN + 학급별 고정 문자열`로 만들어 비밀번호로 씁니다.
- 무료 요금제에는 Cloud Functions가 없어 사용자 지정 권한 정보(custom claims)를 넣을 수 없습니다. 권한은 `classes/{classId}/members/{uid}` 문서로 판단합니다. 보안 규칙의 `get()` 읽기도 요금에 포함되므로, 규칙 검사 횟수를 줄이게 설계합니다.
- 담당 직업 학생의 모듈 권한은 `members.moduleRoles`(예: `["tax","bank"]`)에 반영합니다. 직업을 바꾸면 교사 화면에서 다시 계산해 저장합니다.

## 2. 컬렉션 구조

```
teachers/{uid}
  displayName, classIds[]

classes/{classId}
  name("25나라"), currency("도토리"), denominations[5,10,50,100], minUnit(5),
  rounding("half_up"|"up"|"down"), mode("physical"|"digital"),
  ownerUid, classCode, studentCount, teacherLockHash, createdAt

classes/{classId}/members/{uid}
  role("teacher"|"board"|"student"), slotNo?, moduleRoles[]

classes/{classId}/slots/{slotNo}
  nickname, uid?, status("empty"|"pending"|"active"), jobId?, joinedAt

classes/{classId}/jobs/{jobId}
  name, capacity, duty, qualification, salary, moduleIds[], order

classes/{classId}/modules/{moduleId}
  type("tax"|"bank"|"treasury"|"payroll"|"snack"|"rent"|"worklog"|"seats"|"stock"),
  label, icon, placement("board"|"student"|"both"|"off"), jobIds[]

classes/{classId}/schedules/{scheduleId}
  kind("daily"|"weekly"|"biweekly"|"monthly"|"everyNDays"|"manual"),
  weekday?, dayOfMonth?, n?, startDate, purpose("salary"|"tax"|"rent"|"savings"|"unemployment")

classes/{classId}/taxes/{taxId}
  name, base("salary"|"seatOwned"|"flat"), method("rate"|"flat"), value, scheduleId,
  lateFeePolicyId?   // 없으면 연체료 없음

classes/{classId}/interestPolicies/{policyId}   // 연체료·예적금 공용
  method("rate"|"flatPerPeriod"|"flatOnce"), rate?, amount?, compounding("simple"|"compound"),
  periodUnit("day"|"week"|"month")

classes/{classId}/rounds/{roundId}               // 회차(멱등 처리 기준)
  purpose("salary"|"tax"|"rent"), scheduleId, dueDate, createdAt, closedAt?
classes/{classId}/rounds/{roundId}/items/{slotNo}
  amountDue, status("due"|"paid"|"arrears"), paidAt?, paidBy?(uid)

classes/{classId}/arrears/{arrearsId}            // 체납
  slotNo, sourceRoundId, principal, policyId?, since, settledAt?

classes/{classId}/ledger/{entryId}               // 원장: 수정·삭제 금지, 취소는 reversalOf로
  type, amount, from("treasury"|"slot:3"|"issue"|"external"),
  to(...), refType?, refId?, createdBy, createdAt, reversalOf?

classes/{classId}/treasury/summary               // 요약 문서(실시간 구독용)
  income, expense, balance, updatedAt

classes/{classId}/bankProducts/{productId}
  kind("deposit"|"savings"), name, termPeriods, periodUnit("week"),
  rate, compounding, minAmount?, maxAmount?, installment?, installmentRange?, scheduleId?, active

classes/{classId}/bankAccounts/{accountId}
  slotNo, productId, kind, openedBy, openedAt, maturityDate,
  principal(예금), installments[{n, dueDate, paid, amount, paidAt}](적금),
  autopay(bool), status("open"|"matured"|"closedEarly"|"paidOut"), payout?, interest?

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
- 회차 ID는 `{purpose}-{scheduleId}-{YYYY-MM-DD}`로 고정합니다. 이미 있으면 다시 만들지 않습니다(트랜잭션으로 중복 방지).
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

- **예금 이자**: 원금 P, 기간 p = termPeriods
- **적금 이자**(단리 기준): 회차 k(1..n)에 낸 금액 a_k는 남은 기간 (n − k + 1) 동안 이자가 붙습니다.
  `이자 = Σ (낸 회차만) a_k × r × (n − k + 1)`. 미납 회차는 합계에서 빠집니다.
  복리를 고르면 각 회차에 `a_k × ((1 + r)^(n − k + 1) − 1)`을 씁니다.
- **중도 해지**: 이자 0, 낸 원금만 돌려줍니다.
- **연체료**: 체납 원금 P, 체납 시작일부터 지난 기간 수 p(정책의 기간 단위로 내림)에 위 표를 적용합니다.
- 결과는 최소 단위로 반올림합니다. 작은 금액은 반올림 때문에 0이 되거나 커질 수 있으므로, 설정 화면에 미리보기를 보여 줍니다.

## 6. 권종 나누기 (월급날 정산표)

- 큰 권종부터 나눕니다(예: 150 → 100×1, 50×1).
- 금액이 최소 단위로 나누어떨어지지 않으면 오류로 표시합니다.

## 7. 보안 규칙 원칙

- 학급 문서는 해당 학급의 `members`만 읽을 수 있습니다.
- 설정 변경, 지출 입력, 승인은 교사만 할 수 있습니다.
- 학급 기기와 담당 직업 학생은 자기 모듈의 '기록 추가'만 할 수 있습니다(예: 국세청 → 회차 항목의 status 변경).
- 학생은 자기 `wallets`, `bankAccounts`, 자기 관련 `ledger`만 읽습니다.
- `ledger`는 생성만 허용하고, 수정·삭제는 막습니다.
- 학생 송금은 허용된 목적(`rent`)과 계약 상대에게만 허용합니다.
