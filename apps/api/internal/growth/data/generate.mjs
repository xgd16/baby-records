// 从 WHO 儿童生长标准的 LMS 表生成 who_lms.csv。
//
// 数据来源：SunnySeedApp/who-growth-standards（MIT 协议代码，数据为 WHO 官方标准），
// 该项目已把 WHO 官方表格展开到按天粒度：
//   https://github.com/SunnySeedApp/who-growth-standards
// 原始标准：https://www.who.int/tools/child-growth-standards
//
// 用法：node generate.mjs [存放 ts 文件的目录]
// 生成的 who_lms.csv 与本脚本放在同一目录。

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// 第一个参数是包含 wfa/lhfa/hcfa ts 文件的目录，默认当前目录
const dir = process.argv[2] || ".";
// 输出文件固定写在脚本所在目录，便于随源码一起提交
const out = join(dirname(fileURLToPath(import.meta.url)), "who_lms.csv");
// 只保留体重、身长/身高、头围三项，与前端指标一一对应
const wanted = new Set(["wfa", "lhfa", "hcfa"]);

// CSV 表头：指标、性别、日龄、L、M、S（LMS 三参数）
const rows = ["indicator,sex,age_days,l,m,s"];

for (const file of ["wfa.ts", "lhfa.ts", "hcfa.ts"]) {
  const lines = readFileSync(join(dir, file), "utf8").split("\n");

  // 源文件是 TypeScript 常量，逐行解析出元数据与 LMS 数组
  let indicator = "";
  let sex = "";
  let start = 0;
  let step = 1;
  let inLms = false;
  let idx = 0;
  let count = 0;

  for (const line of lines) {
    const trimmed = line.trim();

    // indicator 决定写入 CSV 的哪一列
    const ind = trimmed.match(/^indicator: "(\w+)",$/);
    if (ind) {
      indicator = ind[1];
      continue;
    }
    const sx = trimmed.match(/^sex: "(\w+)",$/);
    if (sx) {
      sex = sx[1];
      continue;
    }
    const st = trimmed.match(/^start: ([\d.]+),$/);
    if (st) {
      start = Number(st[1]);
      continue;
    }
    const sp = trimmed.match(/^step: ([\d.]+),$/);
    if (sp) {
      step = Number(sp[1]);
      continue;
    }
    // 进入 lms: [ ... ] 区块后才开始收集数据点，idx 对应日龄序号
    if (trimmed === "lms: [") {
      inLms = true;
      idx = 0;
      continue;
    }
    if (inLms && trimmed === "],") {
      inLms = false;
      if (wanted.has(indicator)) {
        console.error(`${file}: ${indicator}/${sex} ${count} points`);
      }
      count = 0;
      continue;
    }
    if (!inLms) continue;

    // 每个数据点是 [L, M, S]；日龄 = start + idx * step
    const pts = trimmed.matchAll(/\[\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\]/g);
    for (const p of pts) {
      if (wanted.has(indicator)) {
        const x = start + idx * step;
        rows.push(
          `${indicator},${sex},${x.toFixed(0)},${Number(p[1]).toFixed(4)},${Number(p[2]).toFixed(4)},${Number(p[3]).toFixed(5)}`,
        );
      }
      idx += 1;
      count += 1;
    }
  }
}

writeFileSync(out, rows.join("\n") + "\n");
console.error(`wrote ${out} (${rows.length - 1} rows)`);
