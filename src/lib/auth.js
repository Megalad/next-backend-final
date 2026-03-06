import { parse } from "cookie";
import jwt from "jsonwebtoken";

export const JWT_SECRET = process.env.JWT_SECRET || "mydefaultjwtsecret";

export const ROLES = {
  ADMIN: "ADMIN",
  USER: "USER",
};

function extractToken(req) {
  const authorization = req.headers.get("authorization") || "";
  if (authorization.startsWith("Bearer ")) {
    return authorization.slice(7).trim();
  }

  const cookies = req.headers.get("cookie") || "";
  const { token } = parse(cookies);
  return token;
}

export function verifyJWT(req, requiredRole = null) {
  try {
    const token = extractToken(req);
    if (!token) return null;

    const decoded = jwt.verify(token, JWT_SECRET);
    if (requiredRole && decoded.role !== requiredRole) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}
