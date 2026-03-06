// TODO: Students must implement CRUD for Book here, similar to Item.
// Example: GET (list all books), POST (create book)
import { ROLES, verifyJWT } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { ensureIndexes } from "@/lib/ensureIndexes";
import { COLLECTIONS, DB_NAME, getClientPromise } from "@/lib/mongodb";
import { NextResponse } from "next/server";

const BOOK_STATUS = {
  ACTIVE: "ACTIVE",
  DELETED: "DELETED",
};

function normalizeBook(book) {
  return {
    ...book,
    _id: book._id.toString(),
  };
}

export async function OPTIONS() {
  // ...existing code for CORS (see Item)
  return new Response(null, { status: 200, headers: corsHeaders });
}

export async function GET(req) {
    // TODO: Implement list all books

  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const booksCollection = db.collection(COLLECTIONS.BOOKS);

    const { searchParams } = new URL(req.url);
    const title = searchParams.get("title")?.trim();
    const author = searchParams.get("author")?.trim();

    const query = {};
    if (title) {
      query.title = { $regex: title, $options: "i" };
    }
    if (author) {
      query.author = { $regex: author, $options: "i" };
    }

    // Only ADMIN can view deleted books.
    if (decodedUser.role !== ROLES.ADMIN) {
      query.status = BOOK_STATUS.ACTIVE;
    }

    const books = await booksCollection.find(query).sort({ createdAt: -1 }).toArray();
    return NextResponse.json(
      {
        books: books.map(normalizeBook),
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (error) {
    console.error("GET /api/books failed:", error);
    return NextResponse.json(
      {
        message: "Internal server error",
        ...(process.env.NODE_ENV !== "production" ? { detail: String(error?.message || error) } : {}),
      },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function POST(req) {
    // TODO: Implement create a new book
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    if (decodedUser.role !== ROLES.ADMIN) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: corsHeaders });
    }

    const { title, author, quantity, location } = await req.json();
    const normalizedTitle = String(title || "").trim();
    const normalizedAuthor = String(author || "").trim();
    const normalizedLocation = String(location || "").trim();
    const normalizedQuantity = Number(quantity);

    if (
      !normalizedTitle ||
      !normalizedAuthor ||
      !normalizedLocation ||
      !Number.isInteger(normalizedQuantity) ||
      normalizedQuantity < 0
    ) {
      return NextResponse.json(
        { message: "title, author, location and non-negative integer quantity are required" },
        { status: 400, headers: corsHeaders }
      );
    }

    await ensureIndexes();

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const booksCollection = db.collection(COLLECTIONS.BOOKS);

    const result = await booksCollection.insertOne({
      title: normalizedTitle,
      author: normalizedAuthor,
      quantity: normalizedQuantity,
      location: normalizedLocation,
      status: BOOK_STATUS.ACTIVE,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });

    const createdBook = await booksCollection.findOne({ _id: result.insertedId });
    return NextResponse.json(
      {
        message: "Book created",
        book: createdBook ? normalizeBook(createdBook) : null,
      },
      { status: 201, headers: corsHeaders }
    );
  } catch (error) {
    console.error("POST /api/books failed:", error);
    return NextResponse.json(
      {
        message: "Internal server error",
        ...(process.env.NODE_ENV !== "production" ? { detail: String(error?.message || error) } : {}),
      },
      { status: 500, headers: corsHeaders }
    );
  }
}
