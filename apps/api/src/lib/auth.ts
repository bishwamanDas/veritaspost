import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Role } from "@veritaspost/shared";
import { ApiError } from "./errors";

export const COOKIE_NAME = "vp_session";
const BCRYPT_COST = 12;
const DEV_FALLBACK_SECRET = "dev-only-secret-change-in-production";

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET environment variable is required in production");
  }
  return DEV_FALLBACK_SECRET;
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role },
    getJwtSecret(),
    { expiresIn: "7d" },
  );
}

export function verifyToken(token: string): AuthUser {
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (typeof decoded !== "object" || decoded === null) {
      throw new ApiError(401, "UNAUTHORIZED", "Invalid session token");
    }
    const payload = decoded as Record<string, unknown>;
    const id = typeof payload.sub === "string" ? payload.sub : typeof payload.id === "string" ? payload.id : null;
    const email = typeof payload.email === "string" ? payload.email : null;
    const role = payload.role;
    if (!id || !email || (role !== "CREATOR" && role !== "APPROVER" && role !== "ADMIN")) {
      throw new ApiError(401, "UNAUTHORIZED", "Invalid session token");
    }
    return { id, email, role: role as Role };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(401, "UNAUTHORIZED", "Invalid or expired session token");
  }
}

export function hasRole(user: AuthUser | null | undefined, roles: Role[]): boolean {
  return Boolean(user && roles.includes(user.role));
}
