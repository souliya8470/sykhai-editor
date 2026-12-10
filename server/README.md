# เซิร์ฟเวอร์เก็บไฟล์ของ Sykhai Editor

เก็บโปรเจกต์ + วิดีโอต้นฉบับ + วิดีโอที่ตัดเสร็จ ไว้ในดิสก์ของคอมเซิร์ฟเวอร์ที่ร้าน (ค่าเริ่มต้น `D:\SykhaiEditor`)

## ติดตั้ง (ทำครั้งเดียว บนคอมเซิร์ฟเวอร์)
1. ติดตั้ง Node.js เวอร์ชัน LTS จาก https://nodejs.org (กด Next ไปเรื่อยๆ)
2. คัดลอกโฟลเดอร์ `server` ไปไว้ที่เครื่อง เช่น `D:\sykhai-server`
3. เปิด `start.bat` ด้วย Notepad ไม่ต้องแก้ไฟล์ — ครั้งแรกที่ดับเบิลคลิก `start.bat` จะถามให้ตั้งรหัสผ่าน (พิมพ์เองในหน้าต่างดำ เก็บในไฟล์ token.txt ข้างๆ)
4. ดับเบิลคลิก `start.bat` — ถ้าขึ้นว่า “พร้อมแล้ว” คือใช้งานได้
5. `start.bat` ตั้งให้เปิดอัตโนมัติทุกครั้งที่ล็อกอิน Windows ให้เอง (Task Scheduler ชื่อ SykhaiEditorServer)

## เชื่อมต่อจาก Mac (แนะนำ: Tailscale ได้ https + ไปทางวงแลนในร้านโดยตรง)
1. ติดตั้ง Tailscale ทั้งบนคอมเซิร์ฟเวอร์และ Mac (ล็อกอินบัญชีเดียวกัน)
2. ใน https://login.tailscale.com/admin/dns เปิด “HTTPS Certificates”
3. บนคอมเซิร์ฟเวอร์ เปิด Command Prompt พิมพ์: `tailscale serve --bg --https=8787 http://localhost:8787`
4. คำสั่งจะแสดงที่อยู่ เช่น `https://ชื่อเครื่อง.xxxx.ts.net:8787` — เอาไปใส่ในโปรแกรมตัดต่อที่ ⚙ ตั้งค่า → เซิร์ฟเวอร์เก็บไฟล์ พร้อมรหัสผ่าน แล้วกด “ทดสอบเชื่อมต่อ”

(ถ้าเปิดโปรแกรมตัดต่อด้วย http:// ธรรมดาและทดสอบในวงแลน จะใช้ `http://IPของคอมเซิร์ฟเวอร์:8787` ก็ได้ แต่ถ้าเปิดเป็น https:// เบราว์เซอร์จะบล็อก ต้องใช้ที่อยู่ https ของ Tailscale)

## โฟลเดอร์ที่ได้
- `media/` ไฟล์ต้นฉบับ (ชื่อเป็นรหัส) · `projects/` โปรเจกต์ · `out/` วิดีโอที่ตัดเสร็จ (ชื่อจริง เปิดดูได้เลย)
- ควรสำรองโฟลเดอร์ `D:\SykhaiEditor` ไปดิสก์อีกลูก/NAS เป็นระยะ

## ความปลอดภัย
ทุกคำขอต้องมีรหัสผ่าน (`x-token`) ไม่เปิดออกอินเทอร์เน็ตสาธารณะ ถ้าใช้ผ่าน Tailscale มีเฉพาะเครื่องในบัญชีคุณที่เข้าถึงได้

## กล่องรับคลิป + ตัวโหลด TikTok (v1.30)
- `inbox/` คลิปที่เซิร์ฟเวอร์โหลดมาให้ (ชื่อ `<video_id>.mp4`) รอโปรแกรมตัดต่อดึงเข้าลิสต์มีเดีย · ดึงแล้วย้ายไป `inbox/done/`
- `POST /fetch` `{url, id}` — ให้เซิร์ฟเวอร์โหลดคลิป TikTok หนึ่งคลิปด้วย yt-dlp (ดาวน์โหลด yt-dlp.exe ลง `tools` เองครั้งแรก) · `GET /fetch` ดูสถานะ+log
- ชุดอัตโนมัติด้วย N8N ดูโฟลเดอร์ `n8n/`


## Fonts (v1.49+)
The server also answers `GET /fonts/<name>.woff2` (public Lao fonts, no token). It serves `app/fonts/` first; a missing file is pulled once from GitHub (`SK_FONT_URL` to change the source) and cached there. You can also just copy the repo's `fonts` folder into `app/fonts/`.

## VELARIS link (v1.63)
- **Restricted key (method 2):** run `velaris-token.bat` → makes `D:\SykhaiEditor\velaris-token.txt` and opens it in Notepad. Copy it into the VELARIS site as `SYKHAI_TOKEN`. That key can only `PUT/GET /inbox/vl-<job>__<clip>.mp4|mov|m4v|webm` and `GET /out`, `GET /out/vl-*` — everything else returns 403. Delete the file = key revoked. Run the bat again = new key.
- **Pull worker (method 3):** copy `velaris-pull.example.json` to `D:\SykhaiEditor\velaris-pull.json` and fill `url` + `token` (the key VELARIS gives Sykhai). Every 60 s the server calls `GET {url}/api/sykhai/jobs` → `{jobs:[{jobId, files:[{name,size,url?}]}]}`, downloads clips into the inbox as `vl-<jobId>__<name>`, `POST /jobs/<jobId>/ack {files:[…]}`, and uploads finished `out/vl-<jobId>_v###.mp4` with `PUT {url}/api/sykhai/results/<name>` (header `x-job-id`). Status: `GET /velaris` (master token). No file = worker off.

## v2.07 — ล็อกอินด้วยบัญชี Marketing Studio + ใช้นอกร้านโดยพนักงานไม่ต้องลง Tailscale
1. พนักงานเปิด https://editor.touktashop.online แล้วล็อกอินด้วยชื่อ/รหัสเดียวกับ Marketing Studio — โปรแกรมดึงที่อยู่เซิร์ฟเวอร์ + รหัส + คีย์ AI ให้เอง (เก็บใน Supabase ตาราง editor_config เฉพาะที่ฟังก์ชัน editor-api อ่านได้)
2. เจ้าของ (role owner): ⚙ ตั้งค่า → 👥 จัดการสิทธิ์ → ติ๊กว่าใครใช้ได้ + ตั้งที่อยู่เซิร์ฟเวอร์/รหัส/คีย์ (ปุ่ม ⬇ ใช้ค่าจากเครื่องนี้ ดึงค่าที่ใส่ไว้ในเครื่องเจ้าของขึ้นไป)
3. ให้เซิร์ฟเวอร์เข้าได้จากอินเทอร์เน็ตโดยไม่ต้องมี Tailscale ที่เครื่องพนักงาน: บนคอมเซิร์ฟเวอร์ใช้ Tailscale Funnel — `tailscale funnel --bg 8787` (ครั้งแรกอาจให้เปิดสิทธิ์ Funnel ในหน้า admin ของ Tailscale ตามลิงก์ที่คำสั่งแสดง) แล้วตรวจด้วย `tailscale funnel status` ที่อยู่ https://ชื่อเครื่อง.xxxx.ts.net เดิมจะเปิดจากที่ไหนก็ได้ ป้องกันด้วยรหัสผ่านเซิร์ฟเวอร์ (token.txt) อย่างเดียว — ตั้งให้ยาว
4. ตัดสิทธิ์พนักงาน: เอาติ๊กออก + เปลี่ยนรหัสใน token.txt (รีสตาร์ตเซิร์ฟเวอร์) + บันทึกรหัสใหม่ในหน้าจัดการสิทธิ์
