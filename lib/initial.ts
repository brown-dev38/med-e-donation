/** The letter shown in an avatar. Skips Thai leading vowels (เ แ โ ใ ไ) so "เจ้าหน้าที่" shows "จ". */
export function nameInitial(name: string) {
  return name.trim().replace(/^[\u0E40-\u0E44]+/, "").charAt(0) || "A";
}
