# 小芽前端

Vite 8 + React 19 + TypeScript + Tailwind CSS v4。

```bash
npm install
npm run dev      # http://localhost:3000，/api 代理到 :8080
npm run build    # tsc --noEmit + vite build，产物在 dist/
npm run preview  # http://localhost:3001，预览 dist/
npm run lint     # oxlint
```

手机端使用 antd-mobile，平板和桌面使用 antd v6，具体在
`components/antd-fields.tsx` 和 `lib/dialog.ts` 里按 768px 断点切换。
