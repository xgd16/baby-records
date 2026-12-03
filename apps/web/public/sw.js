/* 小芽 Service Worker：负责应用外壳（app shell）与离线只读缓存。
 * 写操作由应用侧排队（localStorage），联网后再回放；
 * 本 worker 只处理 GET 请求，绝不臆造服务端状态。
 * 每次发布新的 web 构建时都要递增 VERSION，以便刷新外壳缓存。
 */
const VERSION = "v78";
const SHELL_CACHE = `baby-shell-${VERSION}`;
const RUNTIME_CACHE = `baby-runtime-${VERSION}`;
const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-192-opaque.png",
  "/icons/icon-512.png",
  "/icons/icon-512-opaque.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/apple-touch-icon.png",
  "/apple-touch-icon-precomposed.png",
];

// 预缓存 HTML 及其引用的全部构建资源，保证安装后首次访问就能离线启动应用。
async function precache() {
  const cache = await caches.open(SHELL_CACHE);
  // 逐个缓存：某个图标缺失时不要让整批 shell 资源都失败。
  await Promise.all(
    SHELL_ASSETS.map((url) => cache.add(url).catch(() => undefined)),
  );
  try {
    const response = await fetch("/", { cache: "reload" });
    if (!response.ok) return;
    const html = await response.text();
    const urls = new Set();
    const pattern = /(?:src|href)="(\/assets\/[^"]+)"/g;
    let match;
    while ((match = pattern.exec(html)) !== null) urls.add(match[1]);
    await Promise.all(
      [...urls].map((url) => cache.add(url).catch(() => undefined)),
    );
  } catch {
    // 安装期间处于离线状态：运行时缓存会在之后联网时逐步补齐。
  }
}

// install：先完成预缓存，再调用 skipWaiting 让新 worker 尽快接管页面。
self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

// activate：清掉旧版本缓存，只保留当前 VERSION 的两个缓存，再接管已有页面。
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// message：处理页面发来的控制指令（跳过等待、清空接口缓存）。
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
  // 登出 / 401 时由页面调用，避免下一个人读到上一个人的缓存响应。
  if (event.data && event.data.type === "CLEAR_API_CACHE") {
    event.waitUntil(caches.delete(RUNTIME_CACHE));
  }
});

// fetch：只拦截同源 GET 请求，按资源类型选择缓存策略。
// 缓存白名单：/api/v1/ 读接口（排除 backup/export 与照片文件）、页面导航、
// /assets/ 与 /_next/static/ 构建产物、图标及 manifest；其余请求直接放行。
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 接口读请求：优先取最新数据，失败时回落到上一次成功的响应。
  // 导出 / 整库备份 / 照片文件不进缓存：前两者占空间，照片交给浏览器的 HTTP 缓存。
  if (url.pathname.startsWith("/api/v1/")) {
    if (/^\/api\/v1\/(backup|export)(\/|$)/.test(url.pathname)) return;
    if (/^\/api\/v1\/photos\/[^/]+\/file$/.test(url.pathname)) return;
    event.respondWith(networkFirst(event, RUNTIME_CACHE));
    return;
  }

  // 页面导航：联网时取最新 HTML，离线时回退到缓存的应用外壳。
  // 连不上服务器时不要干等浏览器超时，几秒内就回落到缓存的 shell。
  if (request.mode === "navigate") {
    event.respondWith(
      fetchWithTimeout(request, 4000)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => {
          return (
            (await caches.match(request, { ignoreVary: true })) ||
            (await caches.match("/", { ignoreVary: true })) ||
            offlineResponse()
          );
        }),
    );
    return;
  }

  // 构建产物（Vite 的 /assets/，兼容旧的 /_next/static/）必须走缓存，
  // 否则离线时 HTML 能打开、JS/CSS 全 404，页面就是空白的。
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/_next/static/")
  ) {
    event.respondWith(cacheFirst(event, SHELL_CACHE, false));
    return;
  }

  // 图标与 manifest：缓存优先，并在后台校验更新。
  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/apple-touch-icon") ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(cacheFirst(event, SHELL_CACHE));
  }
});

/** 连缓存壳都没有时的兜底页：至少说清楚发生了什么，并给一个重试按钮。 */
function offlineResponse() {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#FFF9F0">
<title>暂时连不上小芽</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100dvh; display: grid; place-items: center;
    padding: 32px 24px; background: #FFF9F0; color: #2B2723;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", sans-serif;
  }
  main { max-width: 320px; text-align: center; }
  .mark {
    width: 72px; height: 72px; margin: 0 auto 20px; border-radius: 24px;
    display: grid; place-items: center; background: #FFE9E1; color: #F27059;
    font-size: 32px;
  }
  h1 { margin: 0 0 8px; font-size: 20px; }
  p { margin: 0 0 24px; font-size: 13px; line-height: 1.7; color: #766C62; }
  button {
    appearance: none; border: 0; border-radius: 999px; padding: 12px 28px;
    background: #F27059; color: #fff; font-size: 14px; font-weight: 600;
  }
  @media (prefers-color-scheme: dark) {
    body { background: #171418; color: #F5EFE8; }
    .mark { background: #2A2328; }
    p { color: #A79E95; }
  }
</style>
</head>
<body>
<main>
  <div class="mark">🌱</div>
  <h1>暂时连不上小芽</h1>
  <p>设备上的服务没有响应。确认设备和手机在同一个网络，服务启动后再试一次。</p>
  <button onclick="location.reload()">重新加载</button>
</main>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

// 网络优先策略：请求成功就更新缓存，失败则读缓存，最后才返回离线错误响应。
async function networkFirst(event, cacheName) {
  const request = event.request;
  try {
    const response = await fetchWithTimeout(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request, { ignoreVary: true });
    if (cached) return cached;
    return new Response(
      JSON.stringify({ error: "离线中，暂时读不到最新数据" }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    );
  }
}

/** 网络卡住（而不是直接断开）时也要能尽快回落到缓存。 */
async function fetchWithTimeout(request, timeoutMs = 5000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// 缓存优先策略：命中即返回，可选后台重新校验；未命中才请求网络并写入缓存。
async function cacheFirst(event, cacheName, revalidate = true) {
  const request = event.request;
  // 服务器可能给静态资源加 `Vary: Origin`，缓存时的请求没有 Origin，
  // 页面带 crossorigin 的请求就会匹配不上；忽略 Vary 才能命中。
  const cached = await caches.match(request, { ignoreVary: true });
  if (cached) {
    if (revalidate) {
      event.waitUntil(
        fetch(request)
          .then((response) => {
            if (response.ok) {
              return caches
                .open(cacheName)
                .then((cache) => cache.put(request, response));
            }
          })
          .catch(() => undefined),
      );
    }
    return cached;
  }
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone());
  }
  return response;
}
