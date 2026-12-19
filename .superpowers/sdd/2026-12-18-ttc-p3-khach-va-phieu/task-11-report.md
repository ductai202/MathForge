# Task 11 report
Status: DONE. RED recorded: GuestLinks/qr tests failed on missing modules before implementation. Then GREEN.
Files: GuestLinks.tsx, QrDialog.tsx, lib/qr.ts (lazy import qrcode-generator, EC M, type 0, path output), sidebar KHÁCH + Cài đặt, Layout activeKey, router, Layout test updated, GvLinkKhach.dc.html "Tên link", tests GuestLinks.test.tsx + qr.test.ts.
Notes: API codes mapped in Vietnamese; clipboard failure selects the text and shows manual-copy message; QR encodes origin + /k/code; sidebar "khach" active tested via direct component render since /teacher/guests route belongs to Task 12.
Gate: pnpm -r test && typecheck && web build all pass; web 298 tests, api 316; qrcode in separate 21 kB chunk.
