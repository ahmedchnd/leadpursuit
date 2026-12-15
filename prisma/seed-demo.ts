// Loads the clearly labelled FICTIONAL demonstration dataset (`npm run db:demo`).
import { loadDemoData } from "../src/lib/demo";
import { prisma } from "../src/lib/db";

loadDemoData()
  .then((r) => console.log(`[demo] loaded fictional dataset: ${JSON.stringify(r)}`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
