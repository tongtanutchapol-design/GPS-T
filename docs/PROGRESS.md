# ความคืบหน้า — Mileage Tracker

อัปเดตล่าสุด: 2026-12-16

## ทำเสร็จและตรวจสอบแล้วบนเครื่องพัฒนา (Windows, Node 24.24.0)

| ส่วน | สถานะ | หลักฐาน |
|---|---|---|
| migration ฐานข้อมูล (12 ไฟล์, up + down) | เสร็จ | รันกับ MySQL 8.4.9 จริงในเทสต์แล้ว |
| API ฝั่งเซิร์ฟเวอร์ (backend) | เสร็จ | `tsc` ไม่มี error; เทสต์ผ่าน 77/77 (unit + integration บน MySQL จริง) |
| แจ้งเตือนผ่าน LINE (สรุปทริป, GPS หาย, ทริปยังไม่จบ) | เสร็จ แต่ยังไม่เคยส่งไป LINE จริง | ใช้เซิร์ฟเวอร์ LINE ปลอมในเทสต์; ต้องมี token ของ LINE OA (docs/DEPLOYMENT.md) |
| PWA ฝั่งหน้าเว็บ (frontend) | เสร็จ | `tsc` ไม่มี error, build ผ่าน, unit test ผ่าน 13/13 |
| แอป Android (บันทึก GPS ได้แม้ปิดหน้าจอ) | build แล้ว แต่ยังไม่ได้รัน | `scripts/android-build.sh` build APK ที่ลงลายเซ็นแล้ว; Java unit test 2/2; ดู docs/ANDROID.md |
| ทดสอบ end-to-end บนเบราว์เซอร์ (สมัคร → ทริป → ออฟไลน์ → sync → ค่าเบิก → รายงาน → reload ตอนออฟไลน์) | เสร็จ | `frontend/e2e/trip.spec.ts` ผ่าน 2 รอบ; เจอและแก้บั๊กไป 2 จุด (ดู docs/TESTING.md) |
| Docker Compose, Dockerfile, nginx, สคริปต์ | เขียนแล้ว | ตรวจ nginx กับ nginx 1.30.9 ตัวจริงแล้ว; เครื่องนี้ไม่ได้ติดตั้ง Docker |
| README, API, การติดตั้งขึ้นเซิร์ฟเวอร์ (deploy), OSRM, checklist, รายงานการทดสอบ | เสร็จ | `README.md`, `docs/` |

## งานที่ยังเหลือ (ต้องใช้ฮาร์ดแวร์ที่เครื่องนี้ไม่มี)

1. บนเซิร์ฟเวอร์ Debian: build image, `scripts/deploy.sh`, Cloudflare Tunnel, ชุดข้อมูล OSRM,
   `scripts/backup.sh` และ `scripts/restore.sh` บนสำเนาสำหรับทดสอบ ทำตาม `docs/DEPLOYMENT_CHECKLIST.md`
2. บนโทรศัพท์จริง: ติดตั้งบน iOS Safari และ Android Chrome, ขับรถจริงแล้วเทียบกับเลขไมล์ (odometer),
   เปิดโหมดเครื่องบินระหว่างขับ
3. แอป Android: build ด้วยที่อยู่เว็บจริง (`MT_SERVER_URL`) เมื่อเซิร์ฟเวอร์พร้อมแล้ว ติดตั้งลงเครื่อง
   แล้วลองทำทริปตอนปิดหน้าจอ (docs/ANDROID.md, "ยังไม่ได้ทดสอบ")
