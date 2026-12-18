# ระบบหาเส้นทาง OSRM (ติดตั้งบนเซิร์ฟเวอร์ของเราเอง)

OSRM ให้ **ค่าประมาณเท่านั้น**: ระยะทางตามถนนและรูปเส้นทาง (route geometry) จากจุดเริ่มทริปถึงจุดสิ้นสุด (หรือถึงปลายทางที่เลือกไว้) รวมถึงชื่อถนนของจุดเริ่มต้น/จุดสิ้นสุด กิโลเมตรจริงและค่าเบิกมาจากจุด GPS ที่ผ่านการตรวจสอบแล้วเท่านั้น และไม่เคยมาจาก OSRM

- Image: `ghcr.io/project-osrm/osrm-backend:v6.0.0` กำหนดเวอร์ชันตายตัว (pin) ไว้ใน `docker-compose.yml`
- โปรไฟล์: car (`/opt/car.lua` ภายใน image) อัลกอริทึม: MLD
- API ที่ backend ใช้: `/route/v1/driving/...` (ค่าประมาณ) และ `/nearest/v1/driving/...` (ชื่อถนน, health check) แอปไม่ได้ใช้ `/table`

## ใช้เวอร์ชันเดียวกันทั้งตอนเตรียมข้อมูลและตอนรัน

ไฟล์ข้อมูลของ OSRM อ่านได้เฉพาะเวอร์ชันที่ build (สร้างชุดข้อมูล) ไฟล์นั้นขึ้นมาเท่านั้น `scripts/osrm-prepare.sh` อ่าน tag ของ image จาก `docker-compose.yml` ทั้งสองจึงตรงกันเสมอ ถ้าเปลี่ยน tag ให้ build dataset ใหม่

## RAM บนเครื่อง 8 GB: ให้วัดจริง อย่าเดาเอาเอง

การให้บริการข้อมูล (`osrm-routed`) ใช้หน่วยความจำน้อยกว่าการ build มาก การ build คือส่วนที่หนัก: `osrm-extract` กับข้อมูลระดับประเทศ (country extract) อาจต้องใช้ RAM หลายเท่าของขนาดไฟล์ `.osm.pbf` **ยังไม่มีใครวัดข้อมูลของประเทศไทยบนเซิร์ฟเวอร์นี้** และไม่ปลอดภัยที่จะสันนิษฐานว่าจะพอใน 8 GB เมื่อรันคู่กับ MySQL และแอป

สคริปต์จึง:
- ไม่ยอมรันขณะที่ stack ทำงานอยู่ (หยุดได้ด้วย: `docker compose down`) หรือให้ใช้เครื่องอื่น
- ตรวจ `MemAvailable` (ต้องการประมาณ 6 GB สำหรับทั้งประเทศ, 3 GB สำหรับพื้นที่ `--bbox`) และพื้นที่ดิสก์ว่าง 10 GB
- เก็บค่าการใช้หน่วยความจำของ container ทุก 5 วินาที และพิมพ์ค่าสูงสุดของแต่ละขั้นตอน
- อธิบาย exit code 137 (ถูก kill เพราะหน่วยความจำไม่พอ)

ค่าเกณฑ์เหล่านี้เป็นแนวทางคร่าว ๆ ให้จดค่าสูงสุดที่วัดได้จากการรันครั้งแรกไว้

## การ build dataset

การติดตั้งนี้ใช้งานเฉพาะในอำเภอเมืองเชียงรายเท่านั้น จึง build เฉพาะพื้นที่นั้น กรอบพื้นที่คือขอบเขตอำเภอตาม OSM (lat 19.62–20.14, lon 99.45–100.03) บวกเพิ่มประมาณ 5 km ทุกด้าน พื้นที่เล็กทำให้การ build และ `osrm-routed` ใช้ทรัพยากรน้อยบนเครื่อง 8 GB

```bash
docker compose down                 # free the RAM (the app is offline while this runs)
bash scripts/osrm-prepare.sh --bbox 99.40,19.57,100.08,20.19 --name chiangrai-mueang
# downloads thailand-latest.osm.pbf (MD5 verified), cuts the box, then extract, partition, customize
# OSRM_DATASET=chiangrai-mueang in .env (the default in .env.example)
bash scripts/deploy.sh
```

ผลลัพธ์: `osrm/data/chiangrai-mueang.osrm.*` ทริปที่ออกนอกกรอบจะไม่ได้ค่าประมาณ (ข้อผิดพลาด `ROUTE_NOT_FOUND`) แต่ Actual KM (ระยะทางจริง) และค่าเบิกของทริปนั้นไม่ได้รับผลกระทบ ถ้าต้องการทั้งประเทศแทน ให้รันสคริปต์โดยไม่ใส่ `--bbox` และตั้ง `OSRM_DATASET=thailand-latest`

ตรวจสอบ:
`curl -fsS http://localhost:8080/api/health` แสดง `"osrm":"up"`

## ถ้าหน่วยความจำไม่พอ

1. **ใช้ข้อมูลเฉพาะภูมิภาค (regional extract)** Geofabrik ไม่มีข้อมูลระดับจังหวัดของประเทศไทย จึงต้องตัดกรอบพื้นที่ (bounding box) เองด้วย osmium (pin ไว้ที่ `iboates/osmium:1.19.0`; ขั้นตอนนี้ยังไม่ได้ทดสอบ):
   ```bash
   bash scripts/osrm-prepare.sh --bbox 99.5,12.5,101.5,14.5 --name central   # minLon,minLat,maxLon,maxLat
   # OSRM_DATASET=central in .env
   ```
   เส้นทางที่ออกนอกกรอบจะล้มเหลวด้วยข้อผิดพลาด `ROUTE_NOT_FOUND` ให้บริการได้ทีละหนึ่งภูมิภาค
2. **build บนเครื่องที่ใหญ่กว่า** (เครื่อง Linux/Windows/Mac ใดก็ได้ที่มี Docker และ RAM 16+ GB) โดยใช้ image tag เดียวกัน จากนั้นคัดลอกไฟล์ `osrm/data/<name>.osrm*` ทุกไฟล์ไปไว้ที่ `osrm/data/` ของเซิร์ฟเวอร์ แล้วตั้ง `OSRM_DATASET` บนเซิร์ฟเวอร์จะรันเฉพาะ `osrm-routed` เท่านั้น
3. **เพิ่ม swap** (ช้า แต่อาจทำให้ build เสร็จได้): `sudo fallocate -l 8G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`
4. **เพิ่ม RAM**

container `osrm` ถูกจำกัดหน่วยความจำไว้ที่ 2.5 GB ใน `docker-compose.yml` ถ้า `osrm-routed` ถูก kill ตอนเริ่มทำงานเมื่อใช้ dataset ทั้งประเทศ ให้เพิ่มค่าจำกัดหลังจากตรวจดู `docker stats` แล้ว

## การอัปเดตข้อมูลแผนที่

OpenStreetMap เปลี่ยนแปลงทุกวัน แต่การประมาณเส้นทางไม่จำเป็นต้องใช้ข้อมูลล่าสุด build ใหม่ทุก ๆ ไม่กี่เดือนก็เพียงพอ ให้ build ด้วยชื่อใหม่ เพื่อให้ dataset ที่กำลังใช้งานอยู่ไม่ถูกแตะต้องจนกว่าจะสลับไปใช้ชุดใหม่:

```bash
bash scripts/osrm-prepare.sh --bbox ... --name central-2027-03     # or on another machine
# edit OSRM_DATASET, then:
docker compose up -d osrm
```

(การ build ทั้งประเทศจะใช้ชื่อ `thailand-latest` เสมอ และเขียนทับไฟล์เดิมในที่เดิม: ให้หยุด `osrm` ก่อน)

## เมื่อ OSRM ล่ม

- `/api/health` ยังตอบ 200 (`"osrm":"down"`); api ยังถือว่าทำงานปกติ (healthy)
- การประมาณเส้นทางจะตอบ 503 `OSRM_UNAVAILABLE` หลังจาก timeout 5 วินาทีและลองใหม่ 2 ครั้ง (`OSRM_TIMEOUT_MS`, `OSRM_RETRIES`) แอปจะแสดง "ประมาณระยะทางไม่ได้"
- ชื่อถนนของจุดเริ่มต้น/จุดสิ้นสุดจะว่างไว้ (ยกเว้นตั้งค่า `LONGDO_API_KEY` ไว้: Longdo จะให้ชื่อถนนแทน)
- การติดตาม GPS ระยะทางจริง ค่าเบิก และรายงาน ไม่ได้รับผลกระทบ

ที่มาของข้อมูล (Attribution): ข้อมูลเส้นทาง © OpenStreetMap contributors (ODbL)
