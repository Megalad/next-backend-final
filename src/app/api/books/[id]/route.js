// TODO: Students must implement CRUD for Book here, similar to Item.
// Example: GET (get book by id), PATCH (update), DELETE (remove)

// import necessary modules and setup as in Item
import { ROLES, verifyJWT } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { COLLECTIONS, DB_NAME, getClientPromise } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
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

function invalidBookIdResponse() {
  return NextResponse.json({ message: "Invalid book id" }, { status: 400, headers: corsHeaders });
}

export async function OPTIONS() {
  // ...existing code for CORS (see Item)
  return new Response(null, { status: 200, headers: corsHeaders });
}

export async function GET(req, { params }) {
    // TODO: Implement get book by id
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return invalidBookIdResponse();
    }

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const booksCollection = db.collection(COLLECTIONS.BOOKS);
    const book = await booksCollection.findOne({ _id: new ObjectId(id) });

    if (!book) {
      return NextResponse.json({ message: "Book not found" }, { status: 404, headers: corsHeaders });
    }

    if (decodedUser.role !== ROLES.ADMIN && book.status === BOOK_STATUS.DELETED) {
      return NextResponse.json({ message: "Book not found" }, { status: 404, headers: corsHeaders });
    }

    return NextResponse.json({ book: normalizeBook(book) }, { status: 200, headers: corsHeaders });
  } catch {
    return NextResponse.json({ message: "Internal server error" }, { status: 500, headers: corsHeaders });
  }
}

export async function PATCH(req, { params }) {
  // TODO: Implement update book by id
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    if (decodedUser.role !== ROLES.ADMIN) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: corsHeaders });
    }

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return invalidBookIdResponse();
    }

    const payload = await req.json();
    const updates = {};

    if (payload.title !== undefined) {
      updates.title = String(payload.title).trim();
    }
    if (payload.author !== undefined) {
      updates.author = String(payload.author).trim();
    }
    if (payload.location !== undefined) {
      updates.location = String(payload.location).trim();
    }
    if (payload.quantity !== undefined) {
      const normalizedQuantity = Number(payload.quantity);
      if (!Number.isInteger(normalizedQuantity) || normalizedQuantity < 0) {
        return NextResponse.json(
          { message: "quantity must be a non-negative integer" },
          { status: 400, headers: corsHeaders }
        );
      }
      updates.quantity = normalizedQuantity;
    }
    if (payload.status !== undefined) {
      const normalizedStatus = String(payload.status).toUpperCase();
      if (![BOOK_STATUS.ACTIVE, BOOK_STATUS.DELETED].includes(normalizedStatus)) {
        return NextResponse.json({ message: "Invalid status" }, { status: 400, headers: corsHeaders });
      }
      updates.status = normalizedStatus;
      updates.deletedAt = normalizedStatus === BOOK_STATUS.DELETED ? new Date() : null;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ message: "No changes provided" }, { status: 400, headers: corsHeaders });
    }

    updates.updatedAt = new Date();

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const booksCollection = db.collection(COLLECTIONS.BOOKS);

    const existingBook = await booksCollection.findOne({ _id: new ObjectId(id) });
    if (!existingBook) {
      return NextResponse.json({ message: "Book not found" }, { status: 404, headers: corsHeaders });
    }

    await booksCollection.updateOne({ _id: existingBook._id }, { $set: updates });
    const updatedBook = await booksCollection.findOne({ _id: existingBook._id });

    return NextResponse.json(
      { message: "Book updated", book: updatedBook ? normalizeBook(updatedBook) : null },
      { status: 200, headers: corsHeaders }
    );
  } catch {
    return NextResponse.json({ message: "Internal server error" }, { status: 500, headers: corsHeaders });
  }
}

export async function DELETE(req, { params }) {
  // TODO: Implement delete book by id
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    if (decodedUser.role !== ROLES.ADMIN) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: corsHeaders });
    }

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return invalidBookIdResponse();
    }

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const booksCollection = db.collection(COLLECTIONS.BOOKS);

    const existingBook = await booksCollection.findOne({ _id: new ObjectId(id) });
    if (!existingBook) {
      return NextResponse.json({ message: "Book not found" }, { status: 404, headers: corsHeaders });
    }

    if (existingBook.status === BOOK_STATUS.DELETED) {
      return NextResponse.json({ message: "Book already deleted" }, { status: 400, headers: corsHeaders });
    }

    await booksCollection.updateOne(
      { _id: existingBook._id },
      {
        $set: {
          status: BOOK_STATUS.DELETED,
          deletedAt: new Date(),
          updatedAt: new Date(),
        },
      }
    );

    return NextResponse.json({ message: "Book deleted" }, { status: 200, headers: corsHeaders });
  } catch {
    return NextResponse.json({ message: "Internal server error" }, { status: 500, headers: corsHeaders });
  }
}
