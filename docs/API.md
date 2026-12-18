# Mileage Tracker REST API

พาธหลัก: `/api` (nginx ให้บริการบน origin เดียวกับ PWA) รับเข้าเป็น JSON และส่งออกเป็น JSON
แหล่งอ้างอิงหลัก: `backend/src/routes/index.ts` (route ต่าง ๆ), `backend/src/validators/index.ts` (กฎตรวจสอบข้อมูลขาเข้า)

## ข้อตกลงทั่วไป

**การยืนยันตัวตน (Authentication)** `POST /api/auth/login` และ `/register` จะตั้ง cookie ของเซสชันชื่อ `mt_session`
(JWT HS256, `HttpOnly`, `Secure` เว้นแต่ตั้ง `COOKIE_SECURE=false`, `SameSite=Strict`, `Path=/api`,
อายุตาม `JWT_EXPIRES_IN` ค่าเริ่มต้น 7 วัน) เบราว์เซอร์จะส่ง cookie นี้ให้อัตโนมัติ ส่วนสคริปต์ส่ง
`Authorization: Bearer <jwt>` แทนได้ ทุกคำขอ (request) จะตรวจสอบผู้ใช้ในฐานข้อมูลใหม่ทุกครั้ง: ผู้ใช้ที่ถูกปิดใช้งาน และ
token ที่ออกก่อนการเปลี่ยนรหัสผ่าน จะถูกปฏิเสธ id ของผู้ใช้มาจาก token เสมอ ไม่เคยมาจากคำขอ
ทรัพยากรของผู้ใช้อื่นจะตอบ `404` เพื่อไม่เปิดเผยว่าทรัพยากรนั้นมีอยู่จริง

**ข้อผิดพลาด (Errors)** ข้อผิดพลาดทุกรายการมีรูปแบบดังนี้:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid input", "details": [{ "path": "points.0.latitude", "message": "..." }] } }
```

| สถานะ | รหัส |
|---|---|
| 400 | `VALIDATION_ERROR` (zod; `details` แสดงรายการฟิลด์), `BAD_REQUEST` (JSON ผิดรูปแบบ), `INVALID_PASSWORD`, รหัสของ multer เช่น `LIMIT_UNEXPECTED_FILE` |
| 401 | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN` (เฉพาะผู้ดูแลระบบ (admin)), `REGISTRATION_CLOSED` |
| 404 | `NOT_FOUND` (route ที่ไม่รู้จัก หรือทรัพยากรที่ไม่ใช่ของคุณ) |
| 409 | `ACTIVE_TRIP_EXISTS`, `INVALID_TRANSITION`, `EMAIL_TAKEN`, `EXPENSE_EXISTS`, `EXPENSE_LOCKED`, `TRIP_NOT_COMPLETED`, `VEHICLE_IN_USE`, `RATE_OVERLAP` |
| 413 | `LIMIT_FILE_SIZE` (ไฟล์ที่อัปโหลดเกิน `MAX_UPLOAD_MB`) |
| 415 | `UNSUPPORTED_FILE` (เนื้อหาไฟล์ไม่ใช่ JPEG/PNG/WebP/PDF) |
| 422 | `NO_RATE`, `NO_GPS_POINTS`, `ROUTE_NOT_FOUND`, `INVALID_DATE` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` (รายละเอียดอยู่ใน log ของเซิร์ฟเวอร์เท่านั้น) |
| 503 | `OSRM_UNAVAILABLE`, `OSRM_NOT_CONFIGURED`; `/health` เมื่อฐานข้อมูลล่ม |

**การจำกัดจำนวนคำขอ (Rate limits)** (ต่อ IP ของ client, ช่วงเวลา 15 นาที): 1500 คำขอสำหรับ `/api` ทั้งหมด; 20 คำขอสำหรับ
`POST /auth/register`, `POST /auth/login` และ `POST /auth/change-password` header เป็นไปตาม
`RateLimit` draft 8

**การแบ่งหน้า (Pagination)** endpoint ที่คืนรายการจะรับ `page` (ค่าเริ่มต้น 1) และ `pageSize` (1-100, ค่าเริ่มต้น 20) และคืนค่า:

```json
{ "data": [ ... ], "pagination": { "page": 1, "pageSize": 20, "total": 57 } }
```

**ตัวเลข** จำนวนเงินและระยะทางเป็น **string** ทศนิยมแบบแม่นยำ: `"500.00"` (THB, ทศนิยม 2 ตำแหน่ง),
`"100.000"` (km, ทศนิยม 3 ตำแหน่ง) พิกัด จำนวนนับ และวินาที เป็น number เวลาเป็น ISO 8601 UTC
ตัวกรองวันที่ (`from`, `to`) เป็นวันที่ตามปฏิทินท้องถิ่นแบบ `YYYY-MM-DD` ใน `APP_TZ_OFFSET` (ค่าเริ่มต้น +07:00)
รวมทั้งวันเริ่มและวันสิ้นสุด และใช้กับเวลาเริ่มทริป

## ออบเจ็กต์ (Objects)

**User** (ผู้ใช้) `{ id, name, email, role: "USER" | "ADMIN" }`

**Vehicle** (รถ) `{ id, vehicleName, licensePlate, vehicleType: "PERSONAL_CAR", isActive, createdAt, updatedAt }`

**Trip** (ทริป)
```json
{
  "id": 12, "tripNumber": "TRP-20261215-000012", "vehicleId": 3, "vehicleName": "Honda City", "licensePlate": "กข 1234",
  "purpose": "พบลูกค้า", "status": "RECORDING | PAUSED | COMPLETED | INTERRUPTED | CANCELLED",
  "startTime": "...", "endTime": null,
  "startLocation": { "latitude": 13.75, "longitude": 100.5, "name": "ถนนสุขุมวิท" },
  "endLocation": null,
  "actualDistanceKm": "12.345",
  "estimatedDistanceKm": null,
  "totalDurationSeconds": null, "pausedSeconds": 0, "pausedAt": null, "lastPointAt": "...",
  "expense": { "id": 5, "status": "DRAFT", "totalAmount": "61.73" },
  "createdAt": "...", "updatedAt": "..."
}
```
`startLocation` คือจุด GPS แรกที่มีสถานะ ACCEPTED; `endLocation` จะถูกกำหนดเมื่อทริปเป็น COMPLETED หรือ
CANCELLED `name` มาจาก Longdo Map (ถนน ตำบล/แขวง อำเภอ/เขต) เมื่อตั้งค่า `LONGDO_API_KEY` ไว้
มิฉะนั้นจะใช้ถนนที่ใกล้ที่สุดจาก OSRM เป็นแบบ best effort จะถูกเติมไม่นานหลังได้จุดแรกและหลังหยุดทริป
และอาจยังเป็น `null` อยู่
`actualDistanceKm` คำนวณโดยเซิร์ฟเวอร์จากจุดที่เป็น ACCEPTED เท่านั้น `estimatedDistanceKm` มาจาก
OSRM และไม่เคยใช้คิดค่าเบิก `totalDurationSeconds` = เวลาสิ้นสุด - เวลาเริ่ม - เวลาที่หยุดชั่วคราว

**Expense** (ค่าเบิก)
```json
{
  "id": 5, "tripId": 12, "tripNumber": "TRP-...", "tripStartTime": "...", "tripActualDistanceKm": "12.345", "vehicleName": "...",
  "mileageRateId": 1, "actualDistanceKm": "12.345", "ratePerKm": "5.00", "totalAmount": "61.73", "currency": "THB",
  "status": "DRAFT | RECORDED | CANCELLED", "note": null, "recordedAt": null, "createdAt": "...", "updatedAt": "..."
}
```
`tripActualDistanceKm` คือระยะทางปัจจุบันของทริป ซึ่งอาจต่างจาก `actualDistanceKm` ของค่าเบิกที่เป็น
RECORDED ได้ หากมีจุด GPS เข้ามาหลังการบันทึก (ยอดเงินที่บันทึกแล้วไม่มีวันเปลี่ยน)

**Check-in** (เช็กอิน) `{ id, tripId | null, locationName, latitude, longitude, accuracy | null, note | null, checkedInAt }`

**Mileage rate** (อัตราค่าเบิกต่อกิโลเมตร) `{ id, vehicleType, ratePerKm: "5.00", currency: "THB", effectiveFrom, effectiveTo | null, isActive }`

## สถานะระบบและการตั้งค่า (Health and config)

| เมธอดและพาธ | สิทธิ์ | คำอธิบาย |
|---|---|---|
| `GET /health` | สาธารณะ | `{ status: "ok" \| "error", db: "up" \| "down", osrm: "up" \| "down" \| "not_configured", time }`. ได้ 200 เมื่อฐานข้อมูลทำงานปกติ (OSRM ล่มจะกระทบแค่ค่าประมาณเท่านั้น) มิฉะนั้นได้ 503 |
| `GET /config` | ผู้ใช้ที่ล็อกอิน | `{ map: { tileUrl, attribution, maxZoom }, routingEnabled, currentRate: Rate \| null, gps: { minAccuracyM, maxGapSeconds, interruptAfterSeconds }, currency: "THB" }`. tile แผนที่มาจาก env ของเซิร์ฟเวอร์ (`TILE_URL`, `TILE_ATTRIBUTION`) ไม่ได้มาจากตอน build |

## การยืนยันตัวตน (Auth)

| เมธอดและพาธ | สิทธิ์ | Body | คำตอบ (response) |
|---|---|---|---|
| `GET /auth/registration` | สาธารณะ | - | `{ open, firstUser }` |
| `POST /auth/register` | สาธารณะ | `{ name (1-100), email, password (8+ chars, max 72 bytes) }` | 201 `{ user }` + cookie. ผู้ใช้คนแรกจะเป็น ADMIN. ผู้ใช้คนถัดไปสมัครได้เฉพาะตอนที่การตั้งค่าของผู้ดูแลระบบ (admin) `registration_enabled` เป็น `true` มิฉะนั้นได้ 403 `REGISTRATION_CLOSED`. 409 `EMAIL_TAKEN`. อีเมลจะถูกแปลงเป็นตัวพิมพ์เล็ก |
| `POST /auth/login` | สาธารณะ | `{ email, password }` | `{ user }` + cookie; 401 `INVALID_CREDENTIALS` (เหมือนกันทั้งกรณีไม่พบอีเมลและกรณีรหัสผ่านผิด) |
| `POST /auth/logout` | สาธารณะ | - | 204 และล้าง cookie |
| `GET /auth/me` | ผู้ใช้ที่ล็อกอิน | - | `{ user }` |
| `PUT /auth/me` | ผู้ใช้ที่ล็อกอิน | `{ name, lineUserId? }` | `{ user }`. `lineUserId`: `U` ตามด้วยอักขระเลขฐานสิบหก (hex) 32 ตัว สำหรับการแจ้งเตือนทาง LINE; ส่ง `""` หรือ `null` เพื่อล้างค่า ถ้าไม่ส่งมาจะคงค่าเดิมไว้. `user` มี `lineUserId` อยู่ด้วย |
| `POST /auth/change-password` | ผู้ใช้ที่ล็อกอิน | `{ currentPassword, newPassword }` | `{ user }` + cookie ใหม่; เพิกถอน token เก่าทั้งหมด. 400 `INVALID_PASSWORD` |

## รถ (Vehicles)

| เมธอดและพาธ | Body / query | คำตอบ (response) |
|---|---|---|
| `GET /vehicles` | `page, pageSize` | Vehicle แบบแบ่งหน้า (ไม่รวมรถที่ถูกลบ) |
| `POST /vehicles` | `{ vehicleName (1-100), licensePlate (1-30), vehicleType? = "PERSONAL_CAR", isActive? }` | 201 Vehicle |
| `GET /vehicles/:id` | - | Vehicle |
| `PUT /vehicles/:id` | เหมือนกับ POST | Vehicle |
| `DELETE /vehicles/:id` | - | 204 (soft delete; ทริปยังคงเก็บประวัติไว้). 409 `VEHICLE_IN_USE` ขณะที่ยังมีทริปที่ active อยู่ |

## ทริป (Trips)

| เมธอดและพาธ | Body / query | คำตอบ (response) |
|---|---|---|
| `POST /trips/start` | `{ vehicleId, purpose? (1-255, default "Expense") }` | 201 Trip (สถานะ RECORDING ใช้เวลาเริ่มจากเซิร์ฟเวอร์). 404 ถ้ารถไม่ใช่ของคุณหรือไม่ active. 409 `ACTIVE_TRIP_EXISTS` พร้อม `details.tripId` (ผู้ใช้หนึ่งคนมีทริปที่ active ได้ทริปเดียว บังคับด้วย unique index) |
| `GET /trips` | `page, pageSize, from, to, vehicleId, status, q` (`q` ค้นหาจากเลขทริป) | Trip แบบแบ่งหน้า เรียงจากใหม่ไปเก่า |
| `GET /trips/active` | - | `{ trip: Trip \| null }` (RECORDING, PAUSED หรือ INTERRUPTED) |
| `GET /trips/:id` | - | Trip |
| `GET /trips/:id/track` | - | ดูด้านล่าง |
| `POST /trips/:id/locations/batch` | ดูด้านล่าง | ดูด้านล่าง |
| `POST /trips/:id/pause` | `{ at? }` | Trip |
| `POST /trips/:id/resume` | `{ at? }` | Trip |
| `POST /trips/:id/stop` | `{ at? }` | Trip (COMPLETED; คำนวณระยะทางใหม่ และกำหนดตำแหน่งสิ้นสุด) |
| `POST /trips/:id/cancel` | `{ at? }` | Trip (CANCELLED) |
| `POST /trips/:id/route-estimate` | `{ destination?: {latitude, longitude}, waypoints?: [{latitude, longitude}] (max 10) }` | ดูด้านล่าง |
| `GET /trips/:id/checkins` | `page, pageSize` | Check-in แบบแบ่งหน้า |
| `POST /trips/:id/expense` | (ไม่มี body; ถ้าส่งอะไรมาจะถูกละเว้น) | 201 Expense, ดูหัวข้อค่าเบิก (Expenses) |

### การเปลี่ยนสถานะ (State transitions)

```
RECORDING --pause--> PAUSED --resume--> RECORDING
RECORDING | PAUSED | INTERRUPTED --stop--> COMPLETED
RECORDING | PAUSED | INTERRUPTED --cancel--> CANCELLED
RECORDING --(no client activity for trip_interrupt_after_seconds, server job)--> INTERRUPTED
INTERRUPTED --resume--> RECORDING
```
การเปลี่ยนสถานะแบบอื่นจะตอบ 409 `INVALID_TRANSITION` พร้อม `details.status`
**การส่งซ้ำเป็นแบบ idempotent:** การขอเปลี่ยนเป็นสถานะที่ทริปเป็นอยู่แล้ว (เช่น `stop` ที่ค้างอยู่ในคิวออฟไลน์
ถูกส่งสองครั้ง) จะคืน 200 และไม่เปลี่ยนแปลงอะไร `at` (ISO 8601 พร้อม offset) คือเวลาฝั่ง client ของ
การกระทำที่เข้าคิวไว้ตอนออฟไลน์ เซิร์ฟเวอร์จะบีบค่านี้ให้อยู่ในช่วง [เวลาเริ่มทริปหรือเวลาที่หยุดชั่วคราว, เวลาปัจจุบัน]

### ส่งตำแหน่งเป็นชุด (Location batch)

`POST /trips/:id/locations/batch`

```json
{
  "tracking": true,
  "points": [
    {
      "clientPointId": "1b4e28ba-2fa1-41d2-883f-0016d3cca427",
      "latitude": 13.7563, "longitude": 100.5018, "accuracy": 8.5,
      "speed": 12.3, "heading": 90,
      "recordedAt": "2026-12-15T02:03:04.567Z",
      "segmentStart": false
    }
  ]
}
```
- 1-500 จุด; `clientPointId` เป็น UUID และเป็น **idempotency key** (ไม่ซ้ำกันภายในทริปเดียวกัน)
- `latitude` -90..90, `longitude` -180..180, `accuracy` 0..100000 m (ต้องส่ง), `speed` หน่วย m/s และ
  `heading` หน่วยองศา ไม่บังคับ; ค่าติดลบหรือค่าที่ไม่ถูกต้องจะถูกเก็บเป็น `null`
- `segmentStart: true` ที่จุดแรกของแต่ละเซสชันการเฝ้าดู GPS (GPS watch) (เริ่มทริป, resume, เปิดแอปอีกครั้ง):
  เซิร์ฟเวอร์จะไม่เชื่อมจุดนี้เข้ากับจุดก่อนหน้าเลย
- `tracking: true` หมายถึงอุปกรณ์กำลังบันทึกอยู่ในขณะนี้: จะอัปเดตเวลากิจกรรมล่าสุดของทริป และ
  นำทริปที่เป็น INTERRUPTED กลับมาเป็น RECORDING ให้ส่ง `false` สำหรับการอัปโหลดล่าช้าจากคิวเก่า

คำตอบ (response):
```json
{ "ackedIds": ["1b4e28ba-..."], "summary": { "accepted": 1, "rejected": 0, "flagged": 0 },
  "trip": { "id": 12, "status": "RECORDING", "actualDistanceKm": "12.345" } }
```
`ackedIds` แสดง id **ทุกตัว** ในคำขอ: แต่ละตัวถูกเก็บแล้ว (เป็นจุดใหม่หรือมีอยู่แล้วก็ตาม) client จะลบ
เฉพาะ id เหล่านี้ออกจากคิวออฟไลน์ การส่ง batch ซ้ำปลอดภัย: id ที่มีอยู่แล้วจะถูกข้าม และ
`summary` นับเฉพาะจุดใหม่ เซิร์ฟเวอร์รับ batch ได้ทุกสถานะของทริป (รวมถึงการอัปโหลดล่าช้าตอนออฟไลน์ของ
ทริปที่ completed แล้ว); จุดที่อยู่นอกช่วงเวลาของทริปจะถูกเก็บเป็น REJECTED

ทุกครั้งที่ได้รับ batch เซิร์ฟเวอร์จะตรวจสอบจุด **ทั้งหมด** ของทริปใหม่ตามลำดับเวลา และคำนวณ
ระยะทางจริงใหม่ ดังนั้นการอัปโหลดที่ไม่เรียงลำดับก็ได้ผลลัพธ์เหมือนกัน จุดจะไม่ถูกลบเลย:

| สถานะ | เหตุผล | ความหมาย |
|---|---|---|
| REJECTED | `INVALID_COORDINATES` | (0,0) หรืออยู่นอกช่วงที่กำหนด |
| REJECTED | `INVALID_TIMESTAMP` | ก่อนเวลาเริ่ม / หลังเวลาสิ้นสุด เกิน 5 นาที (หรือหลังเวลาปัจจุบัน) |
| REJECTED | `DUPLICATE_TIMESTAMP` | เวลาเดียวกันกับตำแหน่ง (fix) ก่อนหน้าที่ใช้ได้ |
| REJECTED | `LOW_ACCURACY` | ความแม่นยำแย่กว่า `gps_min_accuracy_m` (ค่าเริ่มต้น 30 m) |
| FLAGGED | `BELOW_MIN_DISTANCE` | เคลื่อนที่น้อยกว่า `gps_min_distance_m` (5 m) |
| FLAGGED | `GPS_DRIFT` | เคลื่อนที่น้อยกว่ารัศมีความแม่นยำของจุดเอง และไม่มีการรายงานความเร็ว |
| FLAGGED | `IMPLAUSIBLE_SPEED` | ความเร็วที่คำนวณได้สูงกว่า `gps_max_speed_kmh` (160) |
| ACCEPTED | - | นับรวม; ระยะทาง = Haversine จากจุด ACCEPTED ก่อนหน้าใน segment เดียวกัน |

ช่วงขาดหาย (gap) ที่ยาวกว่า `gps_max_gap_seconds` (120 s) ระหว่างตำแหน่ง (fix) ที่ใช้ได้จะเริ่ม segment ใหม่: จะไม่บวก
ระยะทางข้ามช่วงนั้น ถ้าอุปกรณ์ยังส่งตำแหน่งมาเรื่อย ๆ ขณะจอดนิ่ง จะไม่มีช่วงขาดหาย
ถ้าอุปกรณ์รายงานตำแหน่งกระโดดแบบเป็นไปไม่ได้ติดต่อกัน (3 ครั้งติด) เซิร์ฟเวอร์จะถือว่าจุดก่อนหน้านั้น
ผิด และเริ่ม segment ใหม่

### เส้นทางที่บันทึก (Track)

`GET /trips/:id/track` คืนค่า
```json
{
  "trip": { "...": "Trip" },
  "points": [{ "clientPointId": "...", "latitude": 13.75, "longitude": 100.5, "accuracy": 8, "speed": 12.3, "heading": 90,
               "recordedAt": "...", "status": "ACCEPTED", "reason": null, "segmentNo": 1, "distanceM": 98.12 }],
  "segments": [{ "segmentNo": 1, "startAt": "...", "endAt": "...", "distanceM": 1234.5, "points": 40 }],
  "gaps": [{ "from": "...", "to": "...", "seconds": 389 }],
  "stats": { "total": 41, "accepted": 40, "rejected": 1, "flagged": 0 },
  "estimatedRoute": { "type": "LineString", "coordinates": [[100.5, 13.75], "..."] }
}
```
`gaps` คือช่วงที่ไม่มีข้อมูล GPS ระหว่าง segment ซึ่งจะแสดงให้เห็นเท่านั้น ไม่มีการเติมข้อมูลให้

### การประมาณเส้นทาง (Route estimate, OSRM)

หาเส้นทางจากจุดเริ่มทริป ผ่าน `waypoints` ไปยัง `destination` (ค่าเริ่มต้น: จุดสิ้นสุดทริป หรือจุด
ACCEPTED ล่าสุดหากยังบันทึกอยู่) แล้วบันทึกเก็บไว้และคืนค่า:
```json
{ "estimatedDistanceKm": "13.120", "estimatedDurationSeconds": 1260, "geometry": { "type": "LineString", "coordinates": [] },
  "actualDistanceKm": "12.345", "note": "Estimated by OSRM road routing. Not used for expense calculation." }
```
422 `NO_GPS_POINTS` (ยังไม่มีจุดเริ่มต้น), 422 `ROUTE_NOT_FOUND` (OSRM หาเส้นทางไม่พบ), 503
`OSRM_UNAVAILABLE` (timeout ตาม `OSRM_TIMEOUT_MS`, ลองใหม่ `OSRM_RETRIES` ครั้งพร้อม backoff) หรือ
`OSRM_NOT_CONFIGURED` การติดตามตำแหน่งและระยะทางไม่ขึ้นกับ OSRM เลย

## เช็กอิน (Check-ins)

| เมธอดและพาธ | Body / query | คำตอบ (response) |
|---|---|---|
| `POST /checkins` | `{ tripId?, locationName (1-255), latitude, longitude, accuracy?, note? (max 1000), checkedInAt? }` | 201 Check-in (404 ถ้า `tripId` ไม่ใช่ของคุณ) |
| `GET /checkins` | `page, pageSize, tripId?` | Check-in แบบแบ่งหน้า เรียงจากใหม่ไปเก่า |

## ค่าเบิก (Expenses)

อัตรา: แถวใน `mileage_rates` ของประเภทรถที่มีผลอยู่ ณ **เวลาเริ่มทริป** (ค่าเริ่มต้น
PERSONAL_CAR 5.00 THB/km) `totalAmount = actualDistanceKm x ratePerKm` คำนวณด้วยทศนิยมแบบแม่นยำ ปัดเศษ
แบบ half-up เป็นทศนิยม 2 ตำแหน่ง (100.000 km x 5.00 = "500.00") อัตราจะถูกเก็บสำเนา (snapshot) ไว้ในค่าเบิก
จำนวนเงินคำนวณโดยเซิร์ฟเวอร์เสมอ ทุกการเปลี่ยนแปลงจะเขียนรายการลงใน audit log

| เมธอดและพาธ | Body / query | คำตอบ (response) |
|---|---|---|
| `POST /trips/:id/expense` | - | 201 Expense (DRAFT). 409 `TRIP_NOT_COMPLETED`, 409 `EXPENSE_EXISTS` (`details.expenseId`); ถ้าทริปมีค่าเบิกที่ CANCELLED อยู่ จะเปิดค่าเบิกนั้นกลับมาเป็น DRAFT แทน. 422 `NO_RATE` |
| `GET /expenses` | `page, pageSize, from, to, status, vehicleId` | Expense แบบแบ่งหน้า |
| `GET /expenses/:id` | - | Expense + `auditLogs: [{ id, action, oldValue, newValue, createdAt }]` + `attachments: [{ id, fileName, mimeType, fileSize, createdAt }]` |
| `PUT /expenses/:id` | `{ note: string (max 500) \| null }` | Expense (เฉพาะ DRAFT มิฉะนั้นได้ 409 `EXPENSE_LOCKED`; อ่านระยะทางจากทริปใหม่) |
| `POST /expenses/:id/record` | - | Expense, DRAFT -> RECORDED (ยอดสุดท้ายคิดจากระยะทางของทริป ณ ขณะนั้น). การส่งซ้ำไม่มีผลใด ๆ; CANCELLED -> 409 `INVALID_TRANSITION` |
| `POST /expenses/:id/cancel` | - | Expense, DRAFT หรือ RECORDED -> CANCELLED (การส่งซ้ำไม่มีผลใด ๆ) |
| `POST /expenses/:id/attachments` | multipart, ฟิลด์ `file` | 201 Expense. ตรวจ JPEG/PNG/WebP/PDF จากเนื้อหาไฟล์ (magic bytes) และชนิดที่ระบุมา ขนาดสูงสุด `MAX_UPLOAD_MB`. 409 `EXPENSE_LOCKED` ถ้าถูกยกเลิกแล้ว |
| `GET /expenses/:id/attachments/:attachmentId` | - | ตัวไฟล์ ในรูปแบบดาวน์โหลด |
| `DELETE /expenses/:id/attachments/:attachmentId` | - | 204. 409 `EXPENSE_LOCKED` เมื่อเป็น RECORDED แล้ว (เก็บไว้เพื่อการตรวจสอบ (audit)) |

action ใน audit: `CREATED`, `RECALCULATED` (จุด GPS ที่มาล่าช้าทำให้ค่าเบิกที่เป็น DRAFT เปลี่ยน), `UPDATED`, `RECORDED`,
`CANCELLED`, `REOPENED`, `ATTACHMENT_ADDED`, `ATTACHMENT_REMOVED`

## รายงาน (Reports)

query ของรายงาน: `from, to` (หรือ `year` = ทั้งปี), `vehicleId, status, q` ถ้าไม่ระบุ `status`
จะไม่รวมทริปที่ CANCELLED ยอดเงินรวมจากค่าเบิกที่ไม่ถูกยกเลิก (`expenseAmount`, DRAFT + RECORDED)
และจากค่าเบิกที่ RECORDED เท่านั้น (`recordedAmount`)

| เมธอดและพาธ | คำตอบ (response) |
|---|---|
| `GET /reports/dashboard` | `{ today, month, totals: Agg, activeTrip, dailyMileage: [{ date, distanceKm, trips }] (last 30 days), monthlyExpense: [{ month, expenseAmount, distanceKm }] (last ~12 months), tripStats: { byStatus, averageDistanceKm, longestDistanceKm }, recentTrips: Trip[8] }` โดยที่ Agg = `{ trips, distanceKm, expenseAmount, recordedAmount }` |
| `GET /reports/daily` | `{ granularity: "day", filters, rows: [{ period: "2026-12-15", ...Agg }], totals: Agg }` |
| `GET /reports/weekly` | เหมือนกัน สัปดาห์นับจากวันจันทร์ถึงวันอาทิตย์ (เวลาไทย) `period` = วันจันทร์ของสัปดาห์นั้น: `"2026-12-14"` |
| `GET /reports/monthly` | เหมือนกัน, `period: "2026-12"` |
| `GET /reports/yearly` | เหมือนกัน, `period: "2026"` |
| `GET /reports/mileage` | สรุปตามรถ `{ filters, vehicles: [{ vehicleId, vehicleName, licensePlate, ...Agg }] }` |
| `GET /reports/expense` | `{ filters, byStatus: [{ status, expenses, distanceKm, amount }] }` |
| `GET /reports/export` | ดาวน์โหลด CSV. query เพิ่มเติม: `type` = `trips` (ค่าเริ่มต้น) \| `expenses` \| `day` \| `week` \| `month` \| `year` (แถวรายสัปดาห์แสดงเป็น `2026-12-14 to 2026-12-20`), `format=csv`. UTF-8 พร้อม BOM (Excel แสดงภาษาไทยได้ถูกต้อง); เซลล์ที่ขึ้นต้นด้วย `= + - @` จะถูกเติม `'` ไว้ข้างหน้าเพื่อป้องกัน formula injection; สูงสุด 50 000 แถว |

## ผู้ดูแลระบบ (admin, role ADMIN)

| เมธอดและพาธ | Body | คำตอบ (response) |
|---|---|---|
| `GET /admin/settings` | - | `{ settings: [{ key, value, description, updatedAt }], rates: Rate[] }` |
| `PUT /admin/settings` | `{ "<key>": value, ... }` | `{ settings }`. คีย์และช่วงค่าที่อนุญาต: `gps_min_accuracy_m` 5-500, `gps_min_distance_m` 0-100, `gps_max_speed_kmh` 30-400, `gps_max_gap_seconds` 10-3600, `trip_interrupt_after_seconds` 60-86400, `gps_retention_days` 0-3650 (0 = เก็บจุด GPS ไว้ตลอดไป; มิฉะนั้นจะมี job ทำงานทุก 6 ชั่วโมง ลบจุดของทริปที่เป็น COMPLETED/CANCELLED ซึ่งสิ้นสุดไปนานกว่าจำนวนวันที่ตั้งไว้ โดยยังเก็บ Actual KM (ระยะทางจริง) ไว้ และการอัปโหลดที่มาภายหลังสำหรับทริปเหล่านั้นจะได้รับการตอบรับ (ack) แต่ไม่ถูกเก็บ), `registration_enabled` `"true"`/`"false"`. คีย์ที่ไม่รู้จักหรือค่าอยู่นอกช่วง: 400 |
| `POST /admin/mileage-rates` | `{ vehicleType? = "PERSONAL_CAR", ratePerKm: "6.00", effectiveFrom: ISO 8601 }` | 201 Rate. ปิดอัตราปัจจุบันที่ยังเปิดอยู่ ณ `effectiveFrom`; ทริปที่เริ่มก่อนหน้านั้นยังใช้อัตราเดิม ค่าเบิกที่มีอยู่แล้วไม่มีวันเปลี่ยน. 409 `RATE_OVERLAP` ถ้าอัตราใหม่ไม่ได้เริ่มหลังอัตราปัจจุบัน |

ค่าเกณฑ์ GPS ที่เปลี่ยนจะมีผลกับทริปในครั้งถัดไปที่ทริปนั้นถูกคำนวณใหม่ (batch ถัดไปหรือตอน stop); ทริปที่
เสร็จสิ้นแล้วจะไม่ถูกคำนวณใหม่โดยอัตโนมัติ
