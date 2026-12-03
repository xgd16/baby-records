/**
 * 把 @jsquash/avif 的单线程编码器复制到 public/avif/。
 *
 * 直接 import 这个包会让 Turbopack 卡在处理 codec.wasm 的 new URL() 上，
 * 而且 3.3MB 的 wasm 也不该进 JS bundle。这里只复制运行所需文件，并去掉
 * 多线程分支（SharedArrayBuffer 在普通页面里通常不可用）。
 *
 * 用法：npm run vendor:avif
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.join(here, "..");
const pkg = path.join(webRoot, "node_modules", "@jsquash", "avif");
const out = path.join(webRoot, "public", "avif");

const mtBranch = `    if (!isRunningInNode() &&
        !isRunningInCloudflareWorker() &&
        (await threads())) {
        const avifEncoder = await import('./codec/enc/avif_enc_mt.js');
        emscriptenModule = initEmscriptenModule(avifEncoder.default, actualModule, actualOptions);
        return emscriptenModule;
    }
`;

await mkdir(path.join(out, "codec", "enc"), { recursive: true });
await copyFile(path.join(pkg, "LICENSE"), path.join(out, "LICENSE"));
await copyFile(path.join(pkg, "meta.js"), path.join(out, "meta.js"));
await copyFile(path.join(pkg, "utils.js"), path.join(out, "utils.js"));
await copyFile(
  path.join(pkg, "codec", "enc", "avif_enc.js"),
  path.join(out, "codec", "enc", "avif_enc.js"),
);
await copyFile(
  path.join(pkg, "codec", "enc", "avif_enc.wasm"),
  path.join(out, "codec", "enc", "avif_enc.wasm"),
);

let encode = await readFile(path.join(pkg, "encode.js"), "utf8");
encode = encode.replace("import { threads } from 'wasm-feature-detect';\n", "");
if (!encode.includes(mtBranch)) {
  throw new Error("encode.js 变了，多线程分支没找到，检查 @jsquash/avif 版本");
}
encode = encode.replace(mtBranch, "");
if (encode.includes("avif_enc_mt") || encode.includes("wasm-feature-detect")) {
  throw new Error("encode.js 仍有打包器无法解析的引用");
}
encode = `/* Vendored from @jsquash/avif 2.1.1 (Apache-2.0), single-threaded. */\n${encode}`;
await writeFile(path.join(out, "encode.js"), encode);

console.log("vendor:avif -> public/avif/encode.js (+ codec/enc/avif_enc.wasm)");
