const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // 31 ký tự, bỏ i l o 0 1

/** Mật khẩu tạm 8 ký tự, lấy ngẫu nhiên bằng crypto.getRandomValues (không thiên lệch modulo). */
export function generateTempPassword(): string {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  const buf = new Uint8Array(16);
  while (out.length < 8) {
    crypto.getRandomValues(buf);
    for (const b of buf) {
      if (b < limit && out.length < 8) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}
