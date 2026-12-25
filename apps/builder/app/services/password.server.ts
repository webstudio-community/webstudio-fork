import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const minPasswordLength = 10;
export const maxPasswordLength = 200;

const params = { N: 2 ** 15, r: 8, p: 1 };
const keyLength = 32;

const derive = (
  password: string,
  salt: Buffer,
  { N, r, p }: typeof params
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    scrypt(
      password.normalize("NFKC"),
      salt,
      keyLength,
      { N, r, p, maxmem: 256 * N * r },
      (error, key) => (error ? reject(error) : resolve(key))
    );
  });

export const hashPassword = async (password: string) => {
  const salt = randomBytes(16);
  const key = await derive(password, salt, params);
  return [
    "scrypt",
    params.N,
    params.r,
    params.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
};

const sha256 = (value: string) => createHash("sha256").update(value).digest();

export const isSamePassword = (password: string, expected: string) =>
  timingSafeEqual(sha256(password), sha256(expected));

let placeholderHash: Promise<string> | undefined;

/**
 * Without a stored hash, still spend the time of a real check so that response
 * times do not reveal which accounts exist.
 */
export const verifyPassword = async (
  password: string,
  storedHash: string | null | undefined
) => {
  placeholderHash ??= hashPassword(randomBytes(16).toString("hex"));
  const [algorithm, N, r, p, salt, key] = (
    storedHash ?? (await placeholderHash)
  ).split("$");
  if (algorithm !== "scrypt" || salt === undefined || key === undefined) {
    return false;
  }
  const expected = Buffer.from(key, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"), {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return (
    expected.length === actual.length &&
    timingSafeEqual(expected, actual) &&
    storedHash != null
  );
};
