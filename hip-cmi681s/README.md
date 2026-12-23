# hip-cmi681s

Node.js SDK แบบ**อ่านอย่างเดียว** สำหรับเครื่องสแกน HIP Series 8 (เช่น CMi681S) ผ่าน TCP พอร์ต 5005 ไม่มี dependency

> **สถานะ:** `ping` `count` และการอ่านรายการ ยืนยันกับ CMi681S จริงแล้ว 2 เครื่อง คนละเฟิร์มแวร์ (23 ธ.ค. 2026) ส่วน `getName` ยังทดสอบกับเครื่องจำลองเท่านั้น
> โครงคำสั่งอ้างอิงจากการแกะเครื่อง I.P.S. R701 ส่วนรูปแบบรายการ (20 และ 32 ไบต์ SDK ตรวจจับเอง) วัดจาก CMi681S โดยตรง ไม่ใช่เอกสารของ HIP

## ลำดับการทดสอบกับเครื่องใหม่

```powershell
node cli.js ping 10.7.86.10 --trace
node cli.js count 10.7.86.10 --trace
```

ถ้า `ping` ไม่ขึ้น `OK` ให้หยุด แปลว่าเครื่องใช้โปรโตคอลอื่น

ถ้าขึ้น `DEVICE_ID` ให้ใส่หมายเลขเครื่องตามที่แจ้ง เช่น `--id 4` หรือ `deviceId: 4` ในโค้ด

## ใช้ในโค้ด

```js
import { HipDevice } from 'hip-cmi681s';

const device = await HipDevice.connect({ host: '10.7.86.10' });
try {
  const records = await device.getRecords();
  // { employeeId, localTime, date, flag, raw }
  const name = await device.getName(records[0].employeeId);
} finally {
  device.close();
}
```

ทุกข้อผิดพลาดเป็น `HipError` และมี `code`: `CONNECT`, `TIMEOUT`, `CLOSED`, `PROTOCOL`, `DEVICE_ID`, `COUNT_LIMIT`
หลังเกิดข้อผิดพลาดต้องเชื่อมต่อใหม่

## ข้อจำกัด

- ไม่มีข้อมูลเข้า/ออก ในข้อมูลที่ตรวจไม่พบไบต์ที่แยกได้ ต้องคำนวณจากเวลาในระบบปลายทาง
- `flag` ยังไม่ยืนยันความหมาย อย่าใช้ตัดสินใจ
- รายการอาจไม่เรียงตามเวลาทั้งหมด อย่าหยุดอ่านเมื่อเจอเวลาเก่า ให้กันซ้ำด้วย เครื่อง + employeeId + localTime
- `employeeId` เป็นข้อความ เพราะเฟิร์มแวร์ใหม่เก็บเป็นตัวอักษร
- ตัวนับเป็น 16 บิต ถ้าได้ 65,535 จะแจ้ง `COUNT_LIMIT` ส่วนเครื่องที่มีรายการเกินนั้น ตัวเลขอาจวนกลับไปเริ่มใหม่โดยตรวจไม่ได้ ควรเทียบจำนวนกับหน้าจอเครื่อง
- ชื่ออ่านได้ 10 ไบต์แรก
- ไม่รองรับเครื่องที่ตั้งรหัสสื่อสาร (Comm Key)
- ไม่มีคำสั่งเขียน ลบ หรือตั้งค่าเครื่อง

อ้างอิงโปรโตคอล: https://nicolabelluti.me/posts/2024/05/studying-a-communication-protocol/
