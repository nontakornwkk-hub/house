# เดินชมบ้านชั้นเดียว 8.90 × 16.00 ม.

เว็บ 3 มิติสำหรับเดินชมบ้าน 4 ห้องนอน 2 ห้องน้ำ สร้างโมเดลใน Blender จากแบบก่อสร้าง แสดงผลด้วย three.js

เปิดดูได้ที่ https://house-gray-ten.vercel.app

## ทำอะไรได้บ้าง

- เดินได้ทุกห้อง: คลิกพื้น กด WASD หรือใช้ปุ่มกลมบนมือถือ มีการชนผนังและขึ้นลงขั้นบันไดจริง
- คลิกห้องบนผังเพื่อเดินไปเอง เส้นทางผ่านประตู ไม่ทะลุผนัง
- เปิดปิดประตูและหน้าต่างได้ทุกบาน แดดที่ส่องเข้าห้องเปลี่ยนตาม
- ผ่าบ้านดูผังจากด้านบน
- เปลี่ยนแสงกลางวัน เย็น กลางคืน
- เปลี่ยนสีผนังรายห้อง พื้น หลังคา อิฐ ไม้ ครัว โซฟา แล้วแชร์เป็นลิงก์

## รันบนเครื่อง

```bash
npm install
npm run dev
```

## โครงสร้าง

| ที่อยู่ | หน้าที่ |
| --- | --- |
| `src/world.js` | โหลดโมเดล วัสดุ แสง ต้นไม้ |
| `src/materials.js` | shader ของ lightmap ภาพสะท้อนตามห้อง และการผ่าบ้าน |
| `src/rig.js` | กล้องสามโหมด การเดินและการชน |
| `src/nav.js` | หาเส้นทางในบ้าน |
| `src/data.js` | ห้อง ผนัง ประตู และชุดสี |
| `public/house/` | โมเดล พื้นผิว และแสงที่อบไว้ |
| `tools/` | ส่งออกจาก Blender และบีบไฟล์ |

## อัปเดตโมเดลจาก Blender

```bash
blender -b --enable-autoexec house.blend -P tools/export_web.py -- out geo
blender -b --enable-autoexec house.blend -P tools/export_web.py -- out tex
blender -b out/bake.blend -P tools/export_web.py -- out sky
blender -b out/bake.blend -P tools/export_web.py -- out bake 4096 96
blender -b out/bake.blend -P tools/export_web.py -- out post 0 0 out/light
node tools/pack_assets.mjs out out/light
```

แบบจำลองนี้ใช้ดูภาพรวมและทดลองสี ไม่ใช่แบบสำหรับก่อสร้าง
