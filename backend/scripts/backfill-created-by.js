import dotenv from "dotenv";
import mongoose from "mongoose";

// Same load order as src/index.js: env before anything reads process.env.
dotenv.config({ path: "./.env" });

/**
 * Backfills `createdBy` from a bare ObjectId to `{ id, name, role }`.
 *
 * Rows written before that change store the creator as a plain ObjectId. Under
 * the current schema those read back as an unusable buffer with no `id`, which
 * makes `createdBy.id` queries miss and strips creators of edit/delete rights
 * on their own records. This rewrites them in place.
 *
 * Safe to re-run: it only touches documents where `createdBy` is still an
 * ObjectId, so a second pass is a no-op.
 *
 *   node backend/scripts/backfill-created-by.js --dry   # report only
 *   node backend/scripts/backfill-created-by.js
 */

const DRY_RUN = process.argv.includes("--dry");
const COLLECTIONS = ["tasks", "projects"];

/** Creators are either an Employee (with a role) or an Admin (always "admin"). */
const loadCreators = async (db, ids) => {
  if (!ids.length) return new Map();

  const [employees, admins] = await Promise.all([
    db
      .collection("employees")
      .find({ _id: { $in: ids } }, { projection: { name: 1, role: 1 } })
      .toArray(),
    db
      .collection("admins")
      .find({ _id: { $in: ids } }, { projection: { name: 1 } })
      .toArray(),
  ]);

  const byId = new Map();
  employees.forEach((e) =>
    byId.set(String(e._id), { name: e.name, role: e.role || null }),
  );
  // Admins win a collision: an id present in both is an admin acting as one.
  admins.forEach((a) => byId.set(String(a._id), { name: a.name, role: "admin" }));
  return byId;
};

const migrateCollection = async (db, name) => {
  const collection = db.collection(name);
  const stale = await collection
    .find({ createdBy: { $type: "objectId" } })
    .project({ createdBy: 1, createdByModel: 1 })
    .toArray();

  if (!stale.length) {
    console.log(`${name}: nothing to migrate`);
    return { converted: 0, orphaned: 0 };
  }

  const ids = [...new Set(stale.map((d) => String(d.createdBy)))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const creators = await loadCreators(db, ids);

  const operations = [];
  let orphaned = 0;

  for (const doc of stale) {
    const creator = creators.get(String(doc.createdBy));
    if (!creator) {
      // The creator's account is gone. Keep the id — it is the half that still
      // drives permissions — and leave the label unknown rather than dropping
      // the record's provenance entirely.
      orphaned++;
    }
    operations.push({
      updateOne: {
        filter: { _id: doc._id },
        update: {
          $set: {
            createdBy: {
              id: doc.createdBy,
              name: creator?.name || "Unknown",
              role:
                creator?.role ??
                (doc.createdByModel === "Admin" ? "admin" : null),
            },
          },
        },
      },
    });
  }

  console.log(
    `${name}: ${operations.length} to convert` +
      (orphaned ? `, ${orphaned} whose creator no longer exists` : ""),
  );

  if (!DRY_RUN) {
    const result = await collection.bulkWrite(operations, { ordered: false });
    console.log(`${name}: ${result.modifiedCount} updated`);
  }

  return { converted: operations.length, orphaned };
};

const run = async () => {
  if (!process.env.MONGODB_URI) {
    throw new Error(
      "MONGODB_URI is not set — run this from the repo root, where .env lives",
    );
  }

  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 8000,
  });
  console.log(
    `Connected to ${mongoose.connection.name}${DRY_RUN ? " (dry run — nothing will be written)" : ""}`,
  );

  try {
    let converted = 0;
    for (const name of COLLECTIONS) {
      const result = await migrateCollection(mongoose.connection.db, name);
      converted += result.converted;
    }
    console.log(
      DRY_RUN
        ? `\nDry run complete: ${converted} document(s) would change.`
        : `\nDone: ${converted} document(s) converted.`,
    );
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((err) => {
  console.error("Backfill failed:", err.message);
  process.exit(1);
});
