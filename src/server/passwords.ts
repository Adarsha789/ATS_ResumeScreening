/** Password hashing (scrypt from Node's standard library) and strength rules like Django's validators. */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const N = 32768, R = 8, P = 1, KEYLEN = 32;
const MAXMEM = 128 * N * R * 2;

function derive(password: string, salt: Buffer, n = N, r = R, p = P): Promise<Buffer> {
  return new Promise((ok, fail) =>
    scrypt(password.normalize("NFKC"), salt, KEYLEN, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? fail(err) : ok(key))));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await derive(password, Buffer.from(salt, "base64"), Number(n), Number(r), Number(p));
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// The most common passwords (a short list; length and similarity rules catch most of the rest).
const COMMON = new Set(`123456 123456789 12345678 password qwerty123 qwerty1 111111 12345 col123456 123123
1234567 1234 1234567890 000000 555555 666666 123321 654321 7777777 123 d1lakiss777 777777 qwerty abc123
password1 password123 iloveyou 1q2w3e4r 1qaz2wsx qwertyuiop qwerty12 asdfghjkl zxcvbnm monkey dragon
letmein welcome welcome1 admin admin123 administrator football baseball sunshine princess shadow
master superman batman trustno1 starwars passw0rd p@ssw0rd p@ssword whatever freedom michael charlie
jennifer computer internet hello123 hello hellohello loveyou lovely nepal123 kathmandu india123 pakistan
bangladesh changeme changeme123 secret secret123 test1234 testtest 11111111 00000000 88888888 12341234
87654321 abcd1234 aa123456 a1b2c3d4 asdf1234 q1w2e3r4 1q2w3e4r5t zaq12wsx password! iloveyou1`.split(/\s+/));

const tooSimilar = (password: string, value: string) => {
  const p = password.toLowerCase(), v = value.toLowerCase();
  return v.length >= 3 && (p.includes(v) || (p.length >= 3 && v.includes(p)));
};

/** Error messages for a weak password (empty when it is acceptable). */
export function passwordProblems(password: string, user: { email?: string; fullName?: string } = {}): string[] {
  const problems: string[] = [];
  const email = user.email ?? "";
  const attrs: [string, string[]][] = [["email address", [email, email.split("@")[0]]],
    ["full name", [user.fullName ?? "", ...(user.fullName ?? "").split(/\s+/)]]];
  for (const [name, values] of attrs) {
    if (values.some((v) => v && tooSimilar(password, v))) {
      problems.push(`The password is too similar to the ${name}.`);
      break;
    }
  }
  if (password.length < 8) problems.push("This password is too short. It must contain at least 8 characters.");
  if (COMMON.has(password.toLowerCase().trim())) problems.push("This password is too common.");
  if (/^\d+$/.test(password)) problems.push("This password is entirely numeric.");
  return problems;
}
