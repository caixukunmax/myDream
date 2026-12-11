import { cp, lstat, mkdir } from "@toonflow/file";
import { dirname, resolve } from "node:path";

const projectDirectory = resolve(import.meta.dirname, "../../..");
const dataDirectory = resolve(process.env.TOONFLOW_DATA_DIR ?? resolve(projectDirectory, "data"));
const sourceDirectory = resolve(projectDirectory, "resources/voiceLibrary");
const targetDirectory = resolve(dataDirectory, "assets/voiceLibrary");

try {
  await lstat(targetDirectory);
  throw new Error(`声音库目录已存在，不会覆盖：${targetDirectory}`);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

await mkdir(dirname(targetDirectory), { recursive: true });
await cp(sourceDirectory, targetDirectory, { recursive: true, force: false, errorOnExist: true });
console.log(`声音库已导入：${targetDirectory}`);
