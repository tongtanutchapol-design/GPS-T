/** Honest notice of what a PWA cannot guarantee for GPS tracking. */
export function PwaLimitations() {
  return (
    <div className="card card-body small">
      <div className="fw-semibold mb-2"><i className="bi bi-info-circle me-1" />ข้อจำกัดของ GPS บนเว็บแอป (PWA)</div>
      <ul className="mb-0 ps-3">
        <li><strong>iPhone/iPad:</strong> เมื่อล็อกหน้าจอหรือสลับไปแอปอื่น iOS จะหยุด GPS ของเว็บแอป — เปิดแอปค้างไว้บนหน้าจอระหว่างขับ (แอปพยายามกันหน้าจอดับให้)</li>
        <li><strong>Android:</strong> เบราว์เซอร์อาจหยุด JavaScript เมื่อแอปอยู่เบื้องหลังหรือประหยัดแบตเตอรี่ — ปิดโหมดประหยัดแบตสำหรับเบราว์เซอร์</li>
        <li>ช่วงที่ GPS หยุดจะแสดงเป็น "ช่วงที่ขาดหาย" และ <strong>ไม่ถูกนับระยะทาง</strong> (ระบบไม่เติมข้อมูลเอง)</li>
        <li>ซิงก์เบื้องหลัง (Background Sync) ใช้ได้เฉพาะ Chrome/Android; บน iOS ข้อมูลจะส่งเมื่อเปิดแอปและออนไลน์</li>
        <li>เว็บแอปไม่สามารถรับประกันการติดตามแบบแอป Native ได้</li>
      </ul>
    </div>
  );
}
