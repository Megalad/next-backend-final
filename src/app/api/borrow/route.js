import { ROLES, verifyJWT } from "@/lib/auth";
import corsHeaders from "@/lib/cors";
import { COLLECTIONS, DB_NAME, getClientPromise } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

const REQUEST_STATUS = {
  INIT: "INIT",
  CLOSE_NO_AVAILABLE_BOOK: "CLOSE-NO-AVAILABLE-BOOK",
  ACCEPTED: "ACCEPTED",
  CANCEL_ADMIN: "CANCEL-ADMIN",
  CANCEL_USER: "CANCEL-USER",
};

function normalizeRequest(record) {
  return {
    ...record,
    _id: record._id.toString(),
    userId: record.userId.toString(),
    bookId: record.bookId.toString(),
  };
}

function canTransition(from, to, actorRole) {
  if (actorRole === ROLES.ADMIN) {
    if (to === REQUEST_STATUS.ACCEPTED) {
      return from === REQUEST_STATUS.INIT;
    }
    if (to === REQUEST_STATUS.CANCEL_ADMIN) {
      return [REQUEST_STATUS.INIT, REQUEST_STATUS.ACCEPTED].includes(from);
    }
    return false;
  }

  if (actorRole === ROLES.USER) {
    return to === REQUEST_STATUS.CANCEL_USER && [REQUEST_STATUS.INIT, REQUEST_STATUS.ACCEPTED].includes(from);
  }

  return false;
}

export async function OPTIONS() {
  // ...existing code for CORS (see Item)

  return new Response(null, { status: 200, headers: corsHeaders });
}

export async function GET(req) {
  // TODO: Implement list existing request
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const borrowCollection = db.collection(COLLECTIONS.BORROWS);

    const query =
      decodedUser.role === ROLES.ADMIN ? {} : { userId: new ObjectId(decodedUser.id) };

    const requests = await borrowCollection.find(query).sort({ createdAt: -1 }).toArray();

    return NextResponse.json(
      {
        borrows: requests.map(normalizeRequest),
      },
      { status: 200, headers: corsHeaders }
    );
  } catch {
    return NextResponse.json({ message: "Internal server error" }, { status: 500, headers: corsHeaders });
  }
}

export async function POST(req) {
  // TODO: Implement create a new request
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    if (decodedUser.role !== ROLES.USER) {
      return NextResponse.json(
        { message: "Only USER accounts can create borrowing requests" },
        { status: 403, headers: corsHeaders }
      );
    }

    const { bookId, targetDate } = await req.json();
    if (!bookId || !ObjectId.isValid(bookId)) {
      return NextResponse.json({ message: "Invalid bookId" }, { status: 400, headers: corsHeaders });
    }
    if (!targetDate) {
      return NextResponse.json({ message: "targetDate is required" }, { status: 400, headers: corsHeaders });
    }

    const normalizedTargetDate = new Date(targetDate);
    if (Number.isNaN(normalizedTargetDate.getTime())) {
      return NextResponse.json({ message: "Invalid targetDate" }, { status: 400, headers: corsHeaders });
    }

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const booksCollection = db.collection(COLLECTIONS.BOOKS);
    const borrowCollection = db.collection(COLLECTIONS.BORROWS);

    const book = await booksCollection.findOne({ _id: new ObjectId(bookId) });
    if (!book) {
      return NextResponse.json({ message: "Book not found" }, { status: 404, headers: corsHeaders });
    }

    const initialStatus =
      book.status === "ACTIVE" && Number(book.quantity) > 0
        ? REQUEST_STATUS.INIT
        : REQUEST_STATUS.CLOSE_NO_AVAILABLE_BOOK;

    const result = await borrowCollection.insertOne({
      userId: new ObjectId(decodedUser.id),
      userEmail: decodedUser.email,
      username: decodedUser.username,
      bookId: new ObjectId(bookId),
      bookTitle: book.title,
      createdAt: new Date(),
      targetDate: normalizedTargetDate,
      requestStatus: initialStatus,
      updatedAt: new Date(),
      updatedBy: decodedUser.id,
    });

    const created = await borrowCollection.findOne({ _id: result.insertedId });

    return NextResponse.json(
      {
        message: "Borrow request created",
        borrow: created ? normalizeRequest(created) : null,
      },
      { status: 201, headers: corsHeaders }
    );
  } catch {
    return NextResponse.json({ message: "Internal server error" }, { status: 500, headers: corsHeaders });
  }
}

export async function PATCH(req) {
  try {
    const decodedUser = verifyJWT(req);
    if (!decodedUser) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const { borrowId, requestStatus } = await req.json();
    if (!borrowId || !ObjectId.isValid(borrowId)) {
      return NextResponse.json({ message: "Invalid borrowId" }, { status: 400, headers: corsHeaders });
    }

    const normalizedStatus = String(requestStatus || "").toUpperCase();
    if (!Object.values(REQUEST_STATUS).includes(normalizedStatus)) {
      return NextResponse.json({ message: "Invalid requestStatus" }, { status: 400, headers: corsHeaders });
    }

    if (
      (decodedUser.role === ROLES.USER && normalizedStatus !== REQUEST_STATUS.CANCEL_USER) ||
      (decodedUser.role === ROLES.ADMIN &&
        ![REQUEST_STATUS.ACCEPTED, REQUEST_STATUS.CANCEL_ADMIN].includes(normalizedStatus))
    ) {
      return NextResponse.json({ message: "Forbidden" }, { status: 403, headers: corsHeaders });
    }

    const client = await getClientPromise();
    const db = client.db(DB_NAME);
    const booksCollection = db.collection(COLLECTIONS.BOOKS);
    const borrowCollection = db.collection(COLLECTIONS.BORROWS);

    const query =
      decodedUser.role === ROLES.ADMIN
        ? { _id: new ObjectId(borrowId) }
        : { _id: new ObjectId(borrowId), userId: new ObjectId(decodedUser.id) };

    const currentRequest = await borrowCollection.findOne(query);
    if (!currentRequest) {
      return NextResponse.json({ message: "Borrow request not found" }, { status: 404, headers: corsHeaders });
    }

    if (!canTransition(currentRequest.requestStatus, normalizedStatus, decodedUser.role)) {
      return NextResponse.json(
        { message: "Invalid status transition for your role" },
        { status: 400, headers: corsHeaders }
      );
    }

    const book = await booksCollection.findOne({ _id: currentRequest.bookId });
    if (!book) {
      return NextResponse.json({ message: "Book not found" }, { status: 404, headers: corsHeaders });
    }

    if (normalizedStatus === REQUEST_STATUS.ACCEPTED) {
      const decrement = await booksCollection.updateOne(
        { _id: currentRequest.bookId, status: "ACTIVE", quantity: { $gt: 0 } },
        { $inc: { quantity: -1 }, $set: { updatedAt: new Date() } }
      );
      if (!decrement.modifiedCount) {
        await borrowCollection.updateOne(
          { _id: currentRequest._id },
          {
            $set: {
              requestStatus: REQUEST_STATUS.CLOSE_NO_AVAILABLE_BOOK,
              updatedAt: new Date(),
              updatedBy: decodedUser.id,
            },
          }
        );
        const closedRequest = await borrowCollection.findOne({ _id: currentRequest._id });
        return NextResponse.json(
          {
            message: "Book is no longer available",
            borrow: closedRequest ? normalizeRequest(closedRequest) : null,
          },
          { status: 200, headers: corsHeaders }
        );
      }
    }

    if (
      [REQUEST_STATUS.CANCEL_ADMIN, REQUEST_STATUS.CANCEL_USER].includes(normalizedStatus) &&
      currentRequest.requestStatus === REQUEST_STATUS.ACCEPTED
    ) {
      await booksCollection.updateOne(
        { _id: currentRequest.bookId, status: "ACTIVE" },
        { $inc: { quantity: 1 }, $set: { updatedAt: new Date() } }
      );
    }

    await borrowCollection.updateOne(
      { _id: currentRequest._id },
      {
        $set: {
          requestStatus: normalizedStatus,
          updatedAt: new Date(),
          updatedBy: decodedUser.id,
        },
      }
    );

    const updated = await borrowCollection.findOne({ _id: currentRequest._id });
    return NextResponse.json(
      {
        message: "Borrow request updated",
        borrow: updated ? normalizeRequest(updated) : null,
      },
      { status: 200, headers: corsHeaders }
    );
  } catch {
    return NextResponse.json({ message: "Internal server error" }, { status: 500, headers: corsHeaders });
  }
}
