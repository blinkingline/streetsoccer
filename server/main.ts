import { startServer } from "./index";
import { geebFromEnv } from "../vendor/geebkit/seats";
const port = Number(process.env.PORT ?? 8796);
const staticDir = process.env.STATIC_DIR ?? "dist";
const dataDir = process.env.DATA_DIR ?? "data";
startServer({ geeb: geebFromEnv(), port, staticDir, dataDir, host: process.env.HOST ?? "0.0.0.0" })
  .then((s) => console.log(`Street Soccer listening on :${s.port}, serving ${staticDir}, saving games in ${dataDir}`));
