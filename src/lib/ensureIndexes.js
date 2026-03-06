import bcrypt from "bcrypt";
import { COLLECTIONS, DB_NAME, getClientPromise } from "@/lib/mongodb";

const REQUIRED_USERS = [
  {
    role: "ADMIN",
    email: "admin@test.com",
    username: "admin",
    password: "admin123",
  },
  {
    role: "USER",
    email: "user@test.com",
    username: "user",
    password: "user123",
  },
];

let isSetupDone = false;
let inFlightSetupPromise = null;

export async function ensureIndexes() {
  const client = await getClientPromise();
  const db = client.db(DB_NAME);

  const usersCollection = db.collection(COLLECTIONS.USERS);
  const booksCollection = db.collection(COLLECTIONS.BOOKS);
  const borrowsCollection = db.collection(COLLECTIONS.BORROWS);

  // Cleanup obsolete index from old schema (isbn field is no longer used).
  const bookIndexes = await booksCollection.indexes();
  if (bookIndexes.some((index) => index.name === "isbn_1")) {
    await booksCollection.dropIndex("isbn_1");
  }

  await usersCollection.createIndex({ username: 1 }, { unique: true });
  await usersCollection.createIndex({ email: 1 }, { unique: true });

  await booksCollection.createIndex({ status: 1, title: 1, author: 1 });

  await borrowsCollection.createIndex({ userId: 1, createdAt: -1 });
  await borrowsCollection.createIndex({ requestStatus: 1, createdAt: -1 });
}

async function ensureRequiredUsersInternal() {
  const client = await getClientPromise();
  const db = client.db(DB_NAME);
  const usersCollection = db.collection(COLLECTIONS.USERS);

  for (const requiredUser of REQUIRED_USERS) {
    const existingUser = await usersCollection.findOne({ email: requiredUser.email });
    const passwordHash = await bcrypt.hash(requiredUser.password, 10);

    if (!existingUser) {
      await usersCollection.insertOne({
        email: requiredUser.email,
        username: requiredUser.username,
        role: requiredUser.role,
        password: passwordHash,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      continue;
    }

    const passwordMatches = await bcrypt.compare(requiredUser.password, existingUser.password);
    if (
      existingUser.username !== requiredUser.username ||
      existingUser.role !== requiredUser.role ||
      !passwordMatches
    ) {
      await usersCollection.updateOne(
        { _id: existingUser._id },
        {
          $set: {
            username: requiredUser.username,
            role: requiredUser.role,
            password: passwordHash,
            updatedAt: new Date(),
          },
        }
      );
    }
  }
}

export async function ensureRequiredUsers() {
  if (isSetupDone) return;
  if (inFlightSetupPromise) return inFlightSetupPromise;

  inFlightSetupPromise = (async () => {
    await ensureIndexes();
    await ensureRequiredUsersInternal();
    isSetupDone = true;
  })().finally(() => {
    inFlightSetupPromise = null;
  });

  return inFlightSetupPromise;
}
