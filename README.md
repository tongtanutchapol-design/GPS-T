# Mileage Tracker

Progressive Web App สำหรับบันทึกทริปขับรถด้วย GPS ของโทรศัพท์ เซิร์ฟเวอร์จะคำนวณ **Actual KM** (ระยะทางจริง)
จากจุด GPS ที่ผ่านการตรวจสอบแล้ว และแปลงเป็นค่าเบิกในอัตรา **5.00 THB/km**
ติดตั้งเองบนเซิร์ฟเวอร์ Debian ที่บ้านด้วย Docker Compose และเข้าใช้งานผ่าน Cloudflare Tunnel

> **สถานะ (2026-12-16):** เทสต์อัตโนมัติทั้งหมดผ่านบนเครื่องที่ใช้พัฒนา รวมถึงการทดสอบแบบ end-to-end บนเบราว์เซอร์
> (ดู [docs/TESTING.md](docs/TESTING.md)) แต่ **ยังไม่เคย** ติดตั้งขึ้นเซิร์ฟเวอร์ (deploy) ด้วย Docker,
> ยังไม่เคยรันผ่าน Cloudflare Tunnel, ยังไม่เคยใช้กับชุดข้อมูล OSRM จริง และยังไม่เคยลองกับโทรศัพท์จริง
> อย่าถือว่าพร้อมใช้งานจริง (production) จนกว่าจะทำตาม [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md)
> ครบ

## แอปทำอะไรได้บ้าง

- **ทริป:** เริ่ม, หยุดชั่วคราว, ทำต่อ, จบ และยกเลิกทริปได้ โดยผู้ใช้แต่ละคนมีทริปที่กำลังทำอยู่ได้ครั้งละหนึ่งทริป
  หน้า Trip History มีตัวกรองและช่องค้นหา พร้อมแผนที่แสดงเส้นทางที่บันทึกไว้ ช่วงที่สัญญาณขาดหาย จุดที่ถูกตัดทิ้ง และการเล่นย้อนเส้นทาง
- **GPS:** จุด GPS จะถูกบันทึกไว้ในโทรศัพท์ก่อน (IndexedDB) แล้วจึงอัปโหลดขึ้นไปเป็นชุด ขับรถตอนออฟไลน์ได้
  คิวจะลองส่งใหม่โดยเว้นระยะห่างขึ้นเรื่อยๆ (backoff) และเก็บรายการที่อัปโหลดไม่สำเร็จไว้ให้กดลองใหม่เอง ถ้าแอปถูกปิดระหว่างทริป
  ทริปจะถูกตั้งสถานะเป็น INTERRUPTED และกลับมาทำงานต่อเมื่อเริ่มติดตามตำแหน่งอีกครั้ง
- **Actual KM:** ระยะทางแบบ Haversine ที่คิดจากจุดที่ผ่านเกณฑ์ คำนวณโดยฝั่งเซิร์ฟเวอร์ (backend) จุดที่ความแม่นยำต่ำ,
  จุดซ้ำ, จุดที่ความเร็วเป็นไปไม่ได้, จุดที่ตำแหน่งลอยเคลื่อน (drift) หรือจุดที่เวลา (timestamp) ผิดพลาด จะถูกเก็บไว้พร้อมเหตุผลแต่ไม่นำมานับ
  ช่วงที่ GPS ขาดหายจะไม่ถูกเติมด้วยจุดที่แต่งขึ้นเองเด็ดขาด
- **Estimated KM (ระยะทางโดยประมาณ, ไม่ใช้คิดเงิน):** ระยะทางตามเส้นทางจาก OSRM ที่ติดตั้งเอง แสดงแยกต่างหาก
  และ **ไม่มีวัน** ถูกนำมาใช้คิดเงิน
- **ชื่อสถานที่:** จุดเริ่มต้น/จุดสิ้นสุดแสดงเป็นถนน ตำบล และอำเภอ จาก Longdo Map เมื่อตั้งค่าคีย์ไว้ (ไม่บังคับ)
  ถ้าไม่ได้ตั้งจะแสดงถนนที่ใกล้ที่สุดจาก OSRM
- **ค่าเบิก:** หนึ่งรายการต่อหนึ่งทริป คิดจาก Actual KM × อัตรา ด้วยทศนิยมแบบแม่นยำ พร้อมเก็บอัตราที่ใช้ไว้ (rate snapshot),
  บันทึกประวัติการเปลี่ยนแปลง (audit log), ใบเสร็จ (JPEG/PNG/WebP/PDF) และสถานะ DRAFT / RECORDED / CANCELLED
- **Dashboard และรายงาน:** ตัวเลขรายวัน รายสัปดาห์ (จันทร์–อาทิตย์ ซึ่งเป็นรอบการเบิก) รายเดือน และรายปี แยกตามรถและตามค่าเบิก ทั้งหมดมาจากข้อมูลจริง
  ส่งออกเป็น CSV (เปิดใน Excel ได้) และสั่งพิมพ์ได้
- **PWA:** ติดตั้งได้บน Android และ iOS มีโหมดสว่าง/มืด หน้าจอภาษาไทย (ฟอนต์ Sarabun) แผนที่ Leaflet
  ใช้แผ่นแผนที่ (tiles) จาก OpenStreetMap
- **แจ้งเตือนผ่าน LINE (ไม่บังคับ):** สรุปทริปพร้อมชื่อสถานที่ ระยะ km และค่าเบิก เตือนเมื่อ GPS
  หยุดระหว่างทริป และเมื่อทริปยังไม่จบหลังผ่านไป 3 ชั่วโมง
- **แอป Android (APK):** เว็บเดียวกันนี้ห่อไว้ในแอป native แบบบางๆ ซึ่ง GPS ยังบันทึกต่อได้แม้ปิดหน้าจอ
  ([docs/ANDROID.md](docs/ANDROID.md))

ข้อจำกัดของโทรศัพท์ เช่น iOS หยุด GPS เมื่อปิดหน้าจอ มีคำอธิบายไว้ในแอปที่หน้า
Settings และในหัวข้อ "ข้อจำกัดที่ทราบแล้ว" ด้านล่าง

## เทคโนโลยีที่ใช้

| ส่วน | เทคโนโลยี |
|---|---|
| หน้าเว็บ (frontend) | React 19, Vite 8, TypeScript, Bootstrap 5.3, Leaflet 1.9, IndexedDB (`idb`), Workbox service worker |
| ฝั่งเซิร์ฟเวอร์ (backend) | Node 24, Express 5, TypeScript, Zod, JWT ใน cookie แบบ httpOnly, bcrypt, pino |
| ฐานข้อมูล | MySQL 8.4, migration แบบ SQL ล้วนใน `database/migrations` |
| การหาเส้นทาง (routing) | OSRM v6 (ติดตั้งเอง, ไม่บังคับ) |
| การโฮสต์ (hosting) | Docker Compose: `web` (nginx), `api`, `db`, `osrm`, `cloudflared` |

## โครงสร้างโปรเจกต์

```
backend/            Express API (src/), tests (test/)
frontend/           React PWA (src/), unit tests (test/), browser test (e2e/), nginx config
database/migrations SQL migrations, up and down
scripts/            deploy.sh, backup.sh, restore.sh, osrm-prepare.sh, android-build.sh
docs/               API, deployment, OSRM, checklist, testing report
docker-compose.yml  production stack
.env.example        every setting, explained
```

## รันบนเครื่องตัวเอง (ไม่ใช้ Docker)

ต้องใช้ Node 24 วิธีที่เร็วที่สุดคือใช้ MySQL แบบใช้แล้วทิ้งตัวเดียวกับที่ใช้ในเทสต์ โดย `mysql-memory-server`
จะดาวน์โหลด MySQL 8.4 ในครั้งแรกที่ใช้ **ข้อมูลทั้งหมดจะถูกลบเมื่อเซิร์ฟเวอร์หยุดทำงาน**

```bash
cd backend && npm ci
npx tsx test/e2e-server.ts                         # API on http://127.0.0.1:3100 with a fresh database

# second terminal
cd frontend && npm ci
API_URL=http://127.0.0.1:3100 npm run dev          # open the URL it prints; the first account becomes admin
```

ถ้าใช้ Windows PowerShell ให้ใช้ `$env:API_URL="http://127.0.0.1:3100"; npm run dev`

เบราว์เซอร์อนุญาตให้ใช้ GPS เฉพาะบน `https://` หรือ `localhost` เท่านั้น ถ้าจะลองบนโทรศัพท์
ให้ติดตั้งขึ้นเซิร์ฟเวอร์ (deploy) แล้วเข้าผ่าน tunnel

ถ้าจะใช้ MySQL 8.4 ของตัวเองแทน: ตั้งค่า `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`,
`JWT_SECRET` (32 ตัวอักษรขึ้นไป) และ `COOKIE_SECURE=false` ในตัวแปรสภาพแวดล้อม (environment) จากนั้นรัน
`npm run migrate:dev` และ `npm run dev` ในโฟลเดอร์ `backend` API จะรอรับที่พอร์ต 3000 ซึ่ง
dev server ของหน้าเว็บ (frontend) จะ proxy ไปให้อยู่แล้วโดยค่าเริ่มต้น

## การทดสอบ

```bash
cd backend  && npm test                                # unit + integration on a real MySQL 8.4
cd frontend && npm test                                # offline queue and sync
cd frontend && npx playwright install chromium         # once
cd frontend && npm run build && npx playwright test    # full trip in a mobile browser
```

ผลการทดสอบและความครอบคลุมของหัวข้อทดสอบที่กำหนดไว้ 20 หัวข้อ: [docs/TESTING.md](docs/TESTING.md)

## ติดตั้งขึ้นเซิร์ฟเวอร์ Debian (deploy)

ขั้นตอนแบบละเอียดอยู่ใน [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) โดยสรุปคือ:

```bash
cp .env.example .env && chmod 600 .env   # fill in passwords, JWT secret, tunnel token
bash scripts/osrm-prepare.sh             # optional: build the routing dataset (docs/OSRM.md)
bash scripts/deploy.sh                   # build, migrate, start
```

มีแค่ nginx ที่เปิดพอร์ตออกมา ที่ `127.0.0.1:8080` ส่วน MySQL, API และ OSRM เข้าถึงจากภายนอกไม่ได้
ทางเข้าจากภายนอกคือ Cloudflare Tunnel `home-mileage` → `http://web:80`

## สำรองและกู้คืนข้อมูล

```bash
bash scripts/backup.sh                         # MySQL dump + uploaded receipts -> backups/
bash scripts/restore.sh backups/mileage-db-<time>.sql.gz [backups/mileage-uploads-<time>.tar.gz]
                                               # checks the archives, takes a safety backup first
```

คัดลอก `backups/` ไปเก็บไว้นอกเครื่องนี้ด้วย รายละเอียด: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) หัวข้อ 7–8

## เอกสาร

- [docs/API.md](docs/API.md): ทุก endpoint พร้อม request และ response
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Docker, Cloudflare Tunnel, การสำรองข้อมูล, ความปลอดภัย
- [docs/OSRM.md](docs/OSRM.md): ชุดข้อมูลเส้นทาง และ RAM บนเครื่อง 8 GB
- [docs/DEPLOYMENT_CHECKLIST.md](docs/DEPLOYMENT_CHECKLIST.md): อะไรตรวจสอบแล้ว และอะไรยังไม่ได้ตรวจ
- [docs/TESTING.md](docs/TESTING.md): รายงานผลการทดสอบ
- [docs/ANDROID.md](docs/ANDROID.md): แอป Android: การ build, การติดตั้ง, การตั้งค่าแบตเตอรี่

## ข้อจำกัดที่ทราบแล้ว

- **ปิดหน้าจอ:** PWA (ทั้งบน iOS และ Android) จะหยุด GPS เมื่อปิดหน้าจอ หรือเมื่อมีแอปอื่นเปิดอยู่ด้านหน้า
  ให้เปิดแอปค้างไว้และเปิดหน้าจอไว้ (แอปจะขอ wake lock ให้) หรือถ้าใช้ Android ให้ใช้
  แอป Android ซึ่งบันทึกได้แม้ปิดหน้าจอ ไม่มีแอปสำหรับ iPhone
- ความแม่นยำของ GPS ขึ้นอยู่กับโทรศัพท์ ควรเทียบทริปจริงสักสองสามครั้งกับเลขไมล์ (odometer) ก่อนจะเชื่อถือตัวเลข
- OSRM สำหรับทั้งประเทศไทยต้องใช้ RAM มากตอนเตรียมข้อมูล บนเครื่อง 8 GB ให้วัดก่อน (docs/OSRM.md) หรือใช้
  พื้นที่ที่เล็กลง ถ้าไม่มี OSRM ทุกอย่างยังใช้งานได้ ยกเว้น Estimated KM
- เซิร์ฟเวอร์ tile สาธารณะของ OpenStreetMap ใช้ได้เฉพาะการใช้งานเบาๆ เท่านั้น ถ้าใช้งานหนักขึ้นให้เปลี่ยน `TILE_URL`
