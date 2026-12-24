// Local Postgres for development, no install needed: PGlite (Postgres in WebAssembly) over a socket.
// Run `npm run db:local`, then in another terminal: DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm run dev
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

async function main() {
  const db = await PGlite.create(process.env.PGLITE_DIR ?? "./.pglite");
  const port = Number(process.env.PORT ?? 5432);
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1" });
  await server.start();
  console.log(`Local Postgres ready: postgres://postgres@127.0.0.1:${port}/postgres`);
  process.on("SIGINT", async () => { await server.stop(); await db.close(); process.exit(0); });
}
main();
