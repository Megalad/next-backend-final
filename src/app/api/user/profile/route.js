// REFERENCE: This file is provided as a user registration example.
// Students must implement authentication and role-based logic as required in the exam.
import { verifyJWT } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { ensureRequiredUsers } from "@/lib/ensureIndexes";
import { COLLECTIONS, DB_NAME, getClientPromise } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

export async function OPTIONS() {
  return new Response(null, {
    status: 200,
    headers: corsHeaders,
  });
}

export async function GET(req) {
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    await ensureRequiredUsers();

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const usersCollection = db.collection(COLLECTIONS.USERS);

    const query =
      decodedUser.id && ObjectId.isValid(decodedUser.id)
        ? { _id: new ObjectId(decodedUser.id) }
        : { email: decodedUser.email };

    const profile = await usersCollection.findOne(query, {
      projection: { password: 0 },
    });

    if (!profile) {
      return NextResponse.json({ message: "User not found" }, { status: 404, headers: corsHeaders });
    }

    return NextResponse.json(
      {
        user: {
          ...profile,
          _id: profile._id.toString(),
        },
      },
      {
        status: 200,
        headers: corsHeaders,
      }
    );
  } catch {
    return NextResponse.json({ message: "Internal server error" }, { status: 500, headers: corsHeaders });
  }
}
