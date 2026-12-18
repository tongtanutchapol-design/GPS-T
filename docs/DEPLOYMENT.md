# ติดตั้ง Mileage Tracker ขึ้นเซิร์ฟเวอร์ Debian ที่บ้าน (deploy)

เป้าหมาย: Debian 12 หรือ 13, เครื่อง PC ตั้งโต๊ะ x86-64 ที่มี RAM 8 GB, Docker Engine + Compose plugin,
โดเมนที่ใช้ DNS ของ Cloudflare, เข้าถึงจากอินเทอร์เน็ตผ่าน Cloudflare Tunnel (ไม่ต้องเปิดพอร์ตบนเราเตอร์)

> **สถานะ:** ไฟล์เหล่านี้เขียนและตรวจแบบ static (ตรวจโดยไม่ได้รันจริง) บนเครื่อง Windows ที่ไม่มี Docker:
> รัน `bash -n` กับทุกสคริปต์ และรัน `nginx -t` พร้อมตรวจ header/caching ของ `frontend/nginx.conf` บน
> nginx 1.30.9 ส่วน Compose stack, image, healthcheck และ tunnel **ยังไม่เคย**รันจริง
> การติดตั้งขึ้นเซิร์ฟเวอร์ครั้งแรกให้ทำทีละขั้นตอน และใช้ checklist ใน `docs/DEPLOYMENT_CHECKLIST.md`

## 1. ติดตั้ง Docker (จาก repository ทางการ)

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"   # log out and in again
docker compose version
```

## 2. นำโค้ดขึ้นเซิร์ฟเวอร์

```bash
sudo mkdir -p /opt/mileage-tracker && sudo chown "$USER": /opt/mileage-tracker
# copy or git clone the repository into /opt/mileage-tracker
cd /opt/mileage-tracker
```

โครงสร้างไฟล์บนเซิร์ฟเวอร์:

| พาธ | คืออะไร | สำรองข้อมูล (backup) โดย |
|---|---|---|
| `docker-compose.yml`, `.env` | นิยาม stack และค่าลับ | คุณเอง (เก็บ `.env` ไว้ใน password manager) |
| Docker volume `mileage-tracker_db_data` | ข้อมูล MySQL | `scripts/backup.sh` (dump) |
| `storage/uploads/` | ไฟล์ใบเสร็จ ซึ่งคอนเทนเนอร์ (container) api เป็นผู้เขียนในฐานะ uid 1000 | `scripts/backup.sh` (tar) |
| `osrm/data/` | ชุดข้อมูล OSRM สร้างใหม่ได้ | ไม่จำเป็น |
| `backups/` | ไฟล์สำรองข้อมูล | คัดลอกออกไปเก็บนอกเครื่อง |

ถ้าไฟล์มาจาก Windows สคริปต์อาจเสียสิทธิ์รัน (executable bit) ไป ให้รันด้วย
`bash scripts/<name>.sh` (ตามตัวอย่างด้านล่าง) หรือสั่ง `chmod +x scripts/*.sh`

## 3. ตั้งค่า

```bash
cp .env.example .env
chmod 600 .env
openssl rand -hex 32                        # -> JWT_SECRET
openssl rand -base64 30 | tr -d '/+='       # -> MYSQL_PASSWORD, and again for MYSQL_ROOT_PASSWORD
nano .env
sudo chown -R 1000:1000 storage/uploads     # the api runs as user "node" (uid 1000)
```

ตัวแปรทุกตัวมีคำอธิบายอยู่ใน `.env.example` ค่า `TILE_URL` / `TILE_ATTRIBUTION` ใช้เลือกผู้ให้บริการ map tile
(ภาพแผนที่) ส่วนเซิร์ฟเวอร์ OpenStreetMap สาธารณะที่เป็นค่าเริ่มต้น ใช้ได้เฉพาะการใช้งานส่วนตัวแบบเบา ๆ ตาม
[นโยบายการใช้ tile ของ OSMF](https://operations.osmfoundation.org/policies/tiles/) เท่านั้น: ห้ามดาวน์โหลดจำนวนมาก (bulk) หรือดาวน์โหลดไว้ใช้ออฟไลน์
(service worker ไม่ cache tile) ถ้าใช้งานหนักกว่านี้ ให้เปลี่ยนไปใช้ผู้ให้บริการเชิงพาณิชย์
หรือ tile server ของคุณเอง โดยเปลี่ยนแค่สองค่านี้เท่านั้น

### ชื่อสถานที่ (Longdo)

เมื่อตั้งค่า `LONGDO_API_KEY` แล้ว api จะถาม Longdo Map เพื่อขอชื่อถนน / ตำบล / อำเภอ (ภาษาไทย) ของจุดเริ่มต้นและ
จุดสิ้นสุดของแต่ละทริป (2 request ต่อทริป ทำที่ฝั่งเซิร์ฟเวอร์) ถ้าไม่ตั้งค่า ชื่อจะมาจาก OSRM
(เฉพาะถนนที่ใกล้ที่สุด) ระยะทางและค่าเบิกไม่ขึ้นกับชื่อเลย

ขีดจำกัดและราคาของ Longdo ตามที่ประกาศไว้เมื่อ 2026-12-16 (ตรวจสอบอีกครั้งก่อนอ้างอิง):

| แผน | ราคา | จำนวน request ของ web service (reverse geocoding, search, routing...) |
|---|---|---|
| Free | 0 | ไม่ถึง 100,000 ครั้งต่อเดือน, ไม่เกิน 5,000 ครั้งต่อวัน และ 60 ครั้งต่อนาที |
| Starter | 8,250 บาท/เดือน | ไม่ถึง 300,000 ครั้งต่อเดือน |
| Basic | 13,750 บาท/เดือน | ไม่ถึง 600,000 ครั้งต่อเดือน |

ปริมาณใช้งานที่คาดไว้: ผู้ใช้ 1 คน ไม่เกิน 5 ทริปต่อวัน = 10 request ต่อวัน ประมาณ 310 ครั้งต่อเดือน
(0.3% ของโควตาฟรีรายเดือน) ถ้าใช้เกินโควตาฟรี Longdo จะหยุดตอบจนถึงเดือนถัดไป
เว้นแต่จะซื้อแผน ระหว่างนั้นแอปจะกลับไปใช้ชื่อจาก OSRM แทน แหล่งที่มา: [ข้อกำหนด API](https://map.longdo.com/api/terms),
[ราคา](https://map.longdo.com/products/pricing)

**สอบถาม Longdo (info@mm.co.th) ก่อนใส่ key** ข้อกำหนดของ Longdo ยังไม่ชัดเจนสำหรับการใช้งานแบบนี้:
- แผนฟรีมีไว้สำหรับบริการที่ "accessible to consumers" (ผู้บริโภคเข้าถึงได้) แต่แอปนี้เป็นแอปภายในบริษัทที่ต้องล็อกอินเท่านั้น
- ข้อ 1.6 ระบุว่าข้อมูลจาก API "must be used exclusively to obtain and display points or
  information on map images provided through the Service" (ต้องใช้เพื่อดึงและแสดงจุดหรือข้อมูลบนภาพแผนที่ที่ให้บริการผ่าน Service เท่านั้น)
  แต่แอปนี้แสดงชื่อคู่กับแผนที่ OpenStreetMap
- ไม่มีข้อไหนบอกว่าเก็บชื่อเหล่านี้ไว้ในฐานข้อมูลและ export เป็น CSV ได้หรือไม่

### การแจ้งเตือนผ่าน LINE (ไม่บังคับ)

เมื่อตั้งค่า `LINE_CHANNEL_ACCESS_TOKEN` แล้ว api จะส่งข้อความเหล่านี้ไปที่ LINE ของเจ้าของทริป:

| เมื่อไร | ข้อความ |
|---|---|
| ทริปถูกหยุด (หลังค้นชื่อสถานที่เสร็จ) | จุดเริ่ม → จุดสิ้นสุด, เวลา, ระยะเวลา, Actual KM (ระยะทางจริง), ค่าเบิกตามอัตราของรถ |
| ทริปที่กำลังบันทึกไม่ได้รับ GPS เป็นเวลา `trip_interrupt_after_seconds` (ค่าเริ่มต้น 10 นาที) | ทริปเปลี่ยนเป็นสถานะ INTERRUPTED แล้ว ให้เปิดแอปเพื่อบันทึกต่อ |
| ทริปที่ยังไม่จบและเริ่มไปแล้วเกิน 3 ชั่วโมง (แจ้งครั้งเดียวต่อทริป) | "ลืมหยุดทริปหรือเปล่า?" |

LINE Notify ปิดบริการไปแล้วเมื่อ 2025-03-31 จึงใช้ LINE Official Account และ Messaging API แทน:

1. สร้าง LINE Official Account แบบฟรี (<https://manager.line.biz>) แล้วเปิดใช้ Messaging API ให้บัญชีนั้น
   ขั้นตอนนี้จะสร้าง channel ใน LINE Developers (<https://developers.line.biz/console/>)
2. ในแท็บ **Messaging API** ของ channel นั้น ให้ออก **channel access token (long-lived)** แล้วใส่ไว้ใน
   `.env` เป็น `LINE_CHANNEL_ACCESS_TOKEN=...` จากนั้นรัน `bash scripts/deploy.sh` ห้าม commit ค่านี้เด็ดขาด
3. ใน **Basic settings** ของ channel ให้คัดลอก **Your user ID** (`U` + 32 ตัวอักษร) แล้ววางใน
   แอปที่ Profile → LINE User ID ผู้ใช้แต่ละคนบันทึก ID ของตัวเอง และข้อความจะส่งถึงเจ้าของทริปเท่านั้น
   ID นี้เป็นของบัญชีที่ดูแล channel ส่วน ID ของคนอื่นต้องใช้ webhook
   ซึ่งแอปนี้ไม่มี
4. เพิ่ม Official Account เป็นเพื่อนใน LINE (QR code อยู่ใน LINE Official Account Manager)
   LINE จะไม่ส่งข้อความถึงคนที่ยังไม่ได้เพิ่มบัญชีนี้เป็นเพื่อน

ค่าใช้จ่าย: แผนฟรีของไทยส่งได้ 300 ข้อความต่อเดือน ผู้ใช้ 1 คนที่มีไม่เกิน 5 ทริปต่อวัน จะส่งสรุปทริป
มากสุดประมาณ 155 ข้อความ บวกคำเตือนอีกไม่กี่ข้อความ ข้อความที่ส่งไม่สำเร็จ (LINE ล่ม, โควตาหมด) จะถูกบันทึก
ลง log โดยไม่เก็บเนื้อความ และจะไม่ส่งซ้ำ ทริปและค่าเบิกไม่ได้รับผลกระทบ

ความเป็นส่วนตัว: สรุปทริปมีชื่อสถานที่ต้นทางและปลายทาง (ผู้ใช้เลือกเอง) LINE จึงได้รับข้อมูลนี้ไปด้วย
ถ้าไม่ต้องการส่งอะไรเลย ให้เว้น token ว่างไว้

## 4. ข้อมูลเส้นทาง (ไม่บังคับ แต่แนะนำ)

สร้างชุดข้อมูล OSRM ก่อนติดตั้งขึ้นเซิร์ฟเวอร์ (deploy) ครั้งแรก ดู `docs/OSRM.md` ถ้าไม่มีชุดข้อมูลนี้ stack ก็ยังรันได้
การประมาณเส้นทางจะตอบว่า "unavailable" ส่วนการติดตาม GPS และค่าเบิกไม่ได้รับผลกระทบ

## 5. ติดตั้งขึ้นเซิร์ฟเวอร์ (deploy)

```bash
bash scripts/deploy.sh
```

สคริปต์จะตรวจ `.env` (ต้องไม่มี `change-me`, ความยาวของค่าลับ JWT, สิทธิ์ของไฟล์), build image, เริ่ม
MySQL, รอจนกว่าจะ healthy, **สั่งรัน migration (ไฟล์ปรับโครงสร้างฐานข้อมูล) เป็นขั้นตอนแยกอย่างชัดเจน**
(`docker compose run --rm --no-deps api node dist/db/migrate.js up`; แอปไม่เปลี่ยน schema
เองเด็ดขาด) จากนั้นเริ่ม `db api web` และเริ่ม `osrm` ถ้ามีชุดข้อมูล และ `cloudflared` ถ้าตั้งค่า token ของ
tunnel ไว้

ตรวจสอบบนเครื่องเซิร์ฟเวอร์โดยตรง:

```bash
docker compose ps                                   # all "healthy" (cloudflared has no healthcheck)
curl -fsS http://localhost:8080/api/health          # {"status":"ok","db":"up","osrm":"up",...}
```

เปิด `http://localhost:8080` (เช่น ผ่าน SSH tunnel: `ssh -L 8080:localhost:8080 server`)
แล้วสมัครสมาชิก: **บัญชีแรกจะเป็นผู้ดูแลระบบ (administrator)** หลังจากนั้นการสมัครจะถูกปิด
เปิดใหม่ได้ใน Admin Settings เมื่อมีคนอื่นต้องการบัญชี

## 6. Cloudflare Tunnel

tunnel เป็นช่องทางเดียวที่เข้าจากอินเทอร์เน็ตได้: ไม่มี port forwarding และไม่เปิดอะไรไว้บนเราเตอร์

1. Cloudflare dashboard -> **Zero Trust** -> **Networks** -> **Tunnels** -> **Create a tunnel**
2. Connector type เลือก **Cloudflared** ตั้งชื่อ **`home-mileage`** tunnel นี้เป็นแบบ remotely-managed
   (จัดการจาก dashboard): route ต่าง ๆ ของ tunnel อยู่ใน dashboard
3. ที่หน้าจอติดตั้ง เลือก **Docker** แล้วคัดลอกเฉพาะ token (ข้อความยาว ๆ ที่อยู่หลัง `--token`)
   ใส่ไว้ใน `.env`: `CLOUDFLARE_TUNNEL_TOKEN=...` ห้าม commit ค่านี้เด็ดขาด
4. เพิ่ม **public hostname** (บางที่เรียกว่า published application route): subdomain `mileage`,
   โดเมนของคุณ, service type **HTTP**, URL **`web:80`** Cloudflare จะสร้าง DNS record ให้เอง
5. รัน `bash scripts/deploy.sh` (หรือ `docker compose up -d cloudflared`)

ตรวจสอบ:

```bash
docker compose logs cloudflared | grep -i "registered tunnel connection"   # should appear (usually 4x)
curl -fsS https://mileage.YOUR_DOMAIN/api/health
```

dashboard ควรแสดงสถานะ tunnel เป็น **HEALTHY** จากนั้นเปิด `https://mileage.YOUR_DOMAIN` บนมือถือ
แล้วติดตั้งเป็นแอป (Android Chrome: "Install app"; iPhone Safari: Share -> "Add to Home Screen")

การตั้งค่า Cloudflare ที่แนะนำสำหรับ hostname นี้:
- SSL/TLS -> Edge certificates -> เปิด **Always Use HTTPS**
- **อย่า**เปิด Rocket Loader หรือ Email Address Obfuscation: ทั้งสองอย่างจะแทรกสคริปต์เข้ามา ซึ่ง
  Content-Security-Policy จะบล็อก
- Caching: โดยค่าเริ่มต้น Cloudflare ไม่ cache JSON ถ้าเพิ่ม cache rule ให้ตั้ง bypass สำหรับ `/api/*`

การแก้ปัญหา:

| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| มี `Unauthorized: Invalid tunnel secret` ใน log | token ใน `.env` ผิด หรือคัดลอกมาไม่ครบ |
| Cloudflare error 502 / 1033 | tunnel ล่ม (`docker compose ps cloudflared`) หรือ service ของ hostname ไม่ใช่ `http://web:80` |
| ล็อกอินสำเร็จแต่ถูกล็อกเอาต์ทันที | เปิดเว็บผ่าน HTTP ธรรมดา: cookie เป็นแบบ `Secure` ให้ใช้ URL แบบ https (หรือ `http://localhost:8080` บนเซิร์ฟเวอร์) |
| ภาพแผนที่ (map tile) ไม่ขึ้น | `TILE_URL` ผิด หรือผู้ให้บริการ tile บล็อกอยู่ ให้ดูที่ console ของเบราว์เซอร์ |
| ผู้ใช้ทุกคนได้ IP เดียวกันในระบบ rate limiting | nginx ไม่ได้รับ `CF-Connecting-IP` request ต้องเข้ามาผ่าน tunnel |

**Cloudflare Access (ไม่บังคับ, เฉพาะส่วน admin)** การล็อกอินของแอปยังมีผลเสมอ Access เป็นด่านเพิ่ม
ไม่ได้มาแทนที่ ถ้าจะวาง Access ไว้หน้า admin API: Zero Trust -> Access ->
Applications -> Self-hosted, โดเมน `mileage.YOUR_DOMAIN`, path `api/admin` พร้อม allow policy
สำหรับอีเมลของคุณเอง เนื่องจากหน้า admin เรียก API นั้นอยู่เบื้องหลัง ให้เปิด
`https://mileage.YOUR_DOMAIN/api/admin/settings` ในเบราว์เซอร์หนึ่งครั้งเพื่อผ่านการล็อกอินของ Access จากนั้นจึงใช้
Admin Settings ได้ตามปกติ อย่าป้องกันทั้ง hostname ด้วย Access เว้นแต่ผู้ใช้ทุกคน (รวมถึงการ sync
เบื้องหลังจากมือถือของพวกเขา) จะผ่านได้ การตั้งค่านี้ยังไม่เคยทดสอบ

## 7. สำรองข้อมูล (backup)

```bash
bash scripts/backup.sh
```

สคริปต์จะเขียนไฟล์ `backups/mileage-db-YYYYmmdd-HHMMSS.sql.gz` (ข้อมูลสอดคล้องกันด้วย `mysqldump --single-transaction`
และรหัสผ่านไม่ปรากฏบน command line ของเครื่อง host เลย) และ `backups/mileage-uploads-YYYYmmdd-HHMMSS.tar.gz` แล้ว
ลบไฟล์สำรองที่เก่ากว่า `BACKUP_KEEP_DAYS` (ค่าเริ่มต้น 14)

ตั้งให้รันทุกวันเวลา 02:00 (`crontab -e` ด้วยผู้ใช้ที่อยู่ในกลุ่ม `docker`):

```
0 2 * * * cd /opt/mileage-tracker && bash scripts/backup.sh >> backups/backup.log 2>&1
```

คัดลอก `backups/` ไปไว้ที่ดิสก์หรือเครื่องอื่น (เช่น ใช้ `rclone` หรือ `rsync`) ไฟล์สำรองที่อยู่บนดิสก์เดียวกัน
จะเสียไปพร้อมกับดิสก์นั้น

## 8. กู้คืน

```bash
bash scripts/restore.sh backups/mileage-db-20261215-020000.sql.gz backups/mileage-uploads-20261215-020000.tar.gz
```

สคริปต์จะตรวจไฟล์ทั้งสอง ให้คุณพิมพ์ `RESTORE` (หรือใส่ `--yes`) **สำรองข้อมูลสถานะปัจจุบันไว้ก่อนเพื่อความปลอดภัย**
หยุด api สร้างฐานข้อมูลใหม่จาก dump แทนที่ `storage/uploads`
(โฟลเดอร์เดิมเก็บไว้เป็น `storage/uploads.before-restore-*`) แล้วเริ่ม api ถ้ามีขั้นตอนไหนล้มเหลว
api จะยังหยุดอยู่ เพื่อไม่ให้ให้บริการฐานข้อมูลที่กู้คืนมาได้แค่ครึ่งเดียว

ทดสอบการกู้คืนอย่างน้อยหนึ่งครั้งหลังติดตั้งเสร็จ: การ dump แล้ว restore กลับมานั้นมีชุดทดสอบของ backend
ครอบคลุมอยู่แล้ว (ใช้ MySQL 8.4 จริง) แต่สคริปต์เหล่านี้ยังไม่เคยรันกับ Docker จริง

## 9. การอัปเดต

```bash
cd /opt/mileage-tracker
bash scripts/backup.sh
# update the files (git pull, or copy the new release)
bash scripts/deploy.sh
```

migration ใหม่จะถูกรันโดย `deploy.sh` ถ้าต้องการย้อนกลับ (roll back) migration ล่าสุด (ข้อมูลในสิ่งที่
migration นั้นสร้างไว้จะถูกลบทิ้ง ให้สำรองข้อมูลก่อน):

```bash
bash scripts/backup.sh
docker compose run --rm --no-deps api node dist/db/migrate.js status
docker compose run --rm --no-deps api node dist/db/migrate.js down --yes
```

image ทุกตัวถูกล็อกเวอร์ชันไว้ (node 24.24.0-alpine, nginx 1.30.9-alpine, mysql 8.4.13, osrm-backend v6.0.0,
cloudflared 2026.12.0) จะอัปเกรดให้ทำอย่างตั้งใจโดยแก้ tag เอง ห้ามใช้ `latest`

## 10. รายการตรวจสอบความปลอดภัย (checklist)

- [ ] `.env` ใช้ค่าที่แข็งแรงและไม่ซ้ำกัน, `chmod 600`, ไม่อยู่ใน git
- [ ] มีแค่ `web` ที่เปิดพอร์ตออกมา และเปิดเฉพาะบน `127.0.0.1` (`docker compose ps` แสดง `127.0.0.1:8080->80`)
      `db` และ `osrm` อยู่บน `data_net` ซึ่งเป็นแบบ `internal` (ภายนอกเข้าไม่ได้เลย)
- [ ] ไม่มี port forwarding บนเราเตอร์ และ `sudo ss -tlnp` ไม่แสดงว่ามีส่วนใดของแอป listen แบบสาธารณะ
- [ ] ปิดการสมัครสมาชิกแล้วหลังจากมีผู้ใช้ชุดแรก (Admin Settings)
- [ ] สำรองข้อมูลทำงานทุกวันและถูกคัดลอกออกไปนอกเครื่อง และได้ทดสอบการกู้คืนแล้วหนึ่งครั้ง
- [ ] อัปเดตความปลอดภัยของ Debian: `sudo apt-get install unattended-upgrades`
- [ ] log ของแอปไม่มี request body (พิกัด GPS) เลย ตรวจได้ด้วย `docker compose logs api`
- [ ] ถ้าตั้งค่า `LONGDO_API_KEY`: Longdo จะได้รับพิกัดต้นทางและปลายทางของทุกทริป ตรวจให้แน่ใจว่า
      พนักงานรับทราบ และ Longdo ยืนยันเงื่อนไขแล้ว (หัวข้อ 3, "ชื่อสถานที่")
- [ ] ถ้าตั้งค่า `LINE_CHANNEL_ACCESS_TOKEN`: LINE จะได้รับสรุปทริปพร้อมชื่อสถานที่ ของผู้ใช้
      ที่บันทึก LINE user ID ไว้ (หัวข้อ 3, "การแจ้งเตือนผ่าน LINE")
- [ ] ข้อมูล GPS คือประวัติตำแหน่ง: ตั้งค่า `gps_retention_days` ใน Admin Settings ถ้าไม่จำเป็นต้องเก็บไว้
      ตลอดไป (ระยะทางของทริปและค่าเบิกยังอยู่ แต่จุดพิกัดดิบของทริปเก่าจะถูกลบ)
