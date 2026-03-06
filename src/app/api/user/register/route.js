import { ROLES, verifyJWT } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { COLLECTIONS, DB_NAME, getClientPromise } from "@/lib/mongodb";
import bcrypt from "bcrypt";
import { NextResponse } from "next/server";

function getAuthErrorResponse(req) {
  const decoded = verifyJWT(req);
  if (!decoded) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
  }

  if (decoded.role !== ROLES.ADMIN) {
    return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: corsHeaders });
  }

  return null;
}

export async function OPTIONS() {
  return new Response(null, { status: 200, headers: corsHeaders });
}

export async function POST(req) {
  try {
    const authErrorResponse = getAuthErrorResponse(req);
    if (authErrorResponse) return authErrorResponse;

    const { email, username, password, role } = await req.json();

    if (!email || !password || !username) {
      return NextResponse.json(
        { message: "Missing required fields" },
        { status: 400, headers: corsHeaders }
      );
    }

    const normalizedRole = String(role || ROLES.USER).toUpperCase();
    if (![ROLES.ADMIN, ROLES.USER].includes(normalizedRole)) {
      return NextResponse.json({ message: "Invalid role" }, { status: 400, headers: corsHeaders });
    }

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const usersCollection = db.collection(COLLECTIONS.USERS);

    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedUsername = String(username).trim().toLowerCase();
    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await usersCollection.insertOne({
      email: normalizedEmail,
      username: normalizedUsername,
      password: hashedPassword,
      role: normalizedRole,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return NextResponse.json(
      {
        message: "User registered successfully",
        userId: result.insertedId.toString(),
      },
      {
        status: 201,
        headers: corsHeaders,
      }
    );
  } catch (error) {
    if (error?.code === 11000) {
      return NextResponse.json(
        { message: "Email or username already exists" },
        { status: 409, headers: corsHeaders }
      );
    }

    return NextResponse.json(
      { message: "Internal server error" },
      { status: 500, headers: corsHeaders }
    );
  }
}
