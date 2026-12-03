<p align="center">
  <img src="docs/assets/icon.png" width="88" alt="小芽" />
</p>

<h1 align="center">小芽 · 宝宝手账</h1>

<p align="center">
  <b>中文优先、移动优先、可自托管的宝宝照护手账。</b><br />
  为「凌晨三点也能单手操作」而设计。
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-ef6248.svg"></a>
  <a href="https://github.com/xgd16/baby-records/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/xgd16/baby-records?display_name=tag&sort=semver"></a>
  <img alt="Go 1.25+" src="https://img.shields.io/badge/Go-1.25%2B-00ADD8?logo=go&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=000">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-offline-5A0FC8?logo=pwa&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-self--hosted-003B57?logo=sqlite&logoColor=white">
</p>

<p align="center">
  <b>简体中文</b> · <a href="README.en.md">English</a>
</p>

![小芽 · 今日](docs/screenshots/desktop.webp)

<p align="center"><sub>截图使用全新的演示数据库，不含任何真实家庭数据。</sub></p>

---

## 为什么是小芽

- **数据是自己的**：SQLite 单文件 + 本地照片目录，没有遥测，也没有第三方云端账号。
- **凌晨也能用**：大按钮、单手操作、长按直接记一笔，记错可以撤销。
- **中文优先**：日期、单位、药名和文案都按中文家庭的使用习惯设计。
- **离线可用**：PWA + Service Worker，断网时新记录先在本地排队，联网自动同步。
- **全家一起用**：管理员 / 照护者 / 只读三种角色，相册权限可以单独开关。
- **部署简单**：一个 Go 二进制 + 静态前端，小主机、NAS、树莓派都能跑。
- **开箱即用**：首次启动自动建库；本地开发自带演示数据，部署默认空实例。

## 界面

<p align="center">
  <img src="docs/screenshots/today.webp" width="24%" alt="今日" />
  <img src="docs/screenshots/timeline.webp" width="24%" alt="时间线" />
  <img src="docs/screenshots/stats.webp" width="24%" alt="统计" />
  <img src="docs/screenshots/family.webp" width="24%" alt="家庭" />
</p>
<p align="center">
  <img src="docs/screenshots/album.webp" width="24%" alt="相册" />
  <img src="docs/screenshots/today-night.webp" width="24%" alt="夜间模式" />
</p>

## 功能

| 模块 | 能力 |
| --- | --- |
| **记录** | 喂养、尿布、睡眠、趴趴、泵奶、用药、备注、测量、洗澡 9 类记录；支持修改、回收站和撤销 |
| **计时** | 喂养 / 睡眠 / 趴趴 / 泵奶计时；结束自动转成记录，可按实际结束时间收尾 |
| **AI 快记** | 一句话解析成记录草稿；配置 DeepSeek Key 走模型，未配置时用本地规则兜底 |
| **报表** | 今日 / 昨日 / 7 / 30 / 90 天 / 自定义；喂养、睡眠、尿布、趴趴、泵奶、用药趋势与 CSV 导出 |
| **成长** | WHO 体重 / 身高 / 头围百分位与 Z 分数，早产校正月龄，异常测量值保护 |
| **相册** | 拍摄日期时间轴、搜索、多选、幻灯片、十种版式拼图；服务端自动压缩为 AVIF |
| **家庭** | 三种角色、邀请码、访问到期、相册权限、亲喂量估算开关 |
| **数据** | JSON 导入 / 导出、SQLite 在线备份、完整离线写入队列 |
| **PWA** | 安装到主屏幕、离线 app shell、network-first 缓存、日间 / 夜间模式 |

<details>
<summary><b>完整功能清单</b></summary>

- 登录 + Bearer Token（30 天）
- 页面路由：今日 `/`、时间线 `/timeline`、相册 `/album`、统计 `/stats`、家庭 `/family`
  - 导航栏使用真实链接，支持刷新、深链、浏览器前进/后退和「在新标签页打开」
  - 未知路径回退到今日，`/today` 作为今日的别名；页面标题随路由更新
  - PWA 快捷方式可直接打开时间线 / 统计
- 首次初始化：无默认账号，页面创建管理员和宝宝档案
- 宝宝档案 API；本地开发默认 seed 示例宝宝，部署默认关闭
- 9 类记录的统一数据模型：
  - 喂养、尿布、睡眠、趴趴
  - 泵奶、用药、备注、测量、洗澡
- 今日页：
  - AI 输入条（DeepSeek + 规则兜底）
  - 上次喂养 / 上次尿布 / 上次便便 / 上次睡眠 / 上次洗澡
  - 上次喂养卡片根据最近两周的喂养间隔估算下次喂养时间：用中位数和同时段节奏，漏记一顿不会把估算明显拉偏；显示预计时间、倒计时和常见区间
  - 今日喂养、睡眠、尿布、趴趴统计
  - 快速记录入口；睡眠块点一下开始计时、再点结束，长按可选择开始或结束时间；
    其他快捷块长按可直接记一笔（喂养按上次的奶量和方式，尿布按上次或默认湿，
    趴趴按 15 分钟，可撤销）
  - 洗澡入口显示今天洗了几次，可记录方式、水温、时长和备注
  - 睡眠结束时可把结束时间改成真正醒来的时刻，忘了点结束也不怕
  - 上次喂养卡片支持「按上次再记一笔」，并显示下次喂养估算（最近 14 天间隔、同时段节奏；数据不足时不显示）
  - 最近记录
- 计时器（喂养 / 睡眠 / 趴趴 / 泵奶）：
  - 睡眠在今日页一键开始 / 一键结束，开始时可补选时间（最长 24 小时前）
  - 结束时可按实际醒来的时间收尾，时长自动按所选结束时间计算
  - 喂养 / 趴趴 / 泵奶仍支持开始 / 暂停 / 继续 / 结束，每个宝宝同时只有一个进行中计时器
  - 结束时可补奶量和备注，自动转成对应记录（`source: timer`），睡眠自动判断小睡
- 快速记录面板：9 类记录、默认时间、字段校验
- 用药：药名可从历史用药归纳出的「常用药」中直接选（含剂量和单位），也可输入新药名；保存一次后，新药下次会出现在常用药里。单位支持毫克、毫升、克、国际单位、片、颗、粒、滴、支、袋、勺
- 喂养支持混合喂养：亲喂（左侧 / 右侧 / 双侧）用开始 / 结束时间记录时长，
  另填补充量并选择奶粉或母乳；统计时按母乳、配方奶分别计数和计量
- 时间线：按日期分组、类型筛选、关键词/日期搜索；记录可修改，保存后显示修改时间；删除进入回收站，可恢复或彻底删除
- 相册：
  - 按拍摄日期分组的照片时间轴，支持按日期或备注搜索，三列缩略图，点开全屏查看（左右滑动 / 方向键翻页、删除）
  - 长按进入多选：全选 / 取消全选 / 批量删除，顶部显示已选数量
  - 幻灯片模式：相册工具栏或全屏查看器进入，自动循环播放，可选 3 / 5 / 8 秒间隔；
    空格暂停/继续、方向键或左右滑动翻页，播放时控件自动淡出，照片带轻微缓慢缩放
    （自动尊重系统「减少动态效果」）
  - 快速编排：相册工具栏进入，自动用最近的照片套版；支持九宫格、六宫格、五宫格、
    四宫格、杂志、胶片、拍立得、故事长图、双拼、单张海报十种版式，四种配色；
    也可以先在相册里多选照片再点「编排」；点画面即可单独替换照片，保存为 1080px
    JPEG 或直接调用系统分享
  - 替换照片改为按拍摄日期分组的大图选择器，弹窗内滚动，照片多时也不会挤在一起
  - 桌面端使用双栏编排：左侧大图预览，右侧选版式、配色、文字和保存操作
  - 打开和关闭编排页带淡入 / 上滑过渡，并自动遵循系统「减少动态效果」
  - 上传直接把原图（HEIC / JPEG / PNG / WebP）传上去，客户端不再重编码整张照片，只读 EXIF 拍摄时间并生成 480px 的 JPEG 缩略图给时间轴
  - 服务端先按拍摄日期存原图（`uploads/photos/YYYY/MM/DD/<id>.heic` 等）并立即返回；随后用 `ffmpeg` + SVT-AV1 按原图分辨率在后台转 AVIF（CRF 28、4 线程、绑定 4 个大核、`nice 19`，约 1.5 秒/张 12MP），原子替换成功后才删除原图
  - 只经历一次有损编码（原图 → AVIF），不会出现原图 → JPEG → AVIF 的二次损失；转换失败或体积收益不足 10% 时保留原图。缩略图始终是 `<id>.thumb.jpg`
  - 旧照片仍是 1600px 的 AVIF，不会重新处理
  - 照片列表同样走 `useCached`；照片文件不进 Service Worker 缓存，交给浏览器 HTTP 缓存
- 统计报表（默认今日，可切昨日 / 7 / 30 / 90 天或自定义日期范围，90 天按周汇总）：
  - 概览：喂养、睡眠、尿布、趴趴合计与日均、按类型拆分的喂养次数与量（母乳/配方奶/强化母乳/辅食，含 ml/g 单位）、每日喂养次数/奶量/睡眠/尿布/趴趴/泵奶趋势、洗澡次数、用药与有记录天数、与上一个等长周期的环比、记录人贡献
  - 「较前一天 / 较上一个周期」支持切换喂养量、喂养次数、睡眠、尿布、趴趴、泵奶，用双折线对比本期与上期；今日按小时累计，多天按天（90 天按周）对比
  - 亲喂奶量估算（家庭页可开关）：只记录了亲喂开始/结束时间、没有填毫升数时，按宝宝月龄和喂养分钟数估算奶量，计入当天与报表；记录表单会即时提示估算值，统计中会标注「含亲喂估算」
  - 喂养：总次数/奶量、每次平均与日均、平均与中位间隔、间隔分布、夜间喂养、24 小时分布、类型/方式分布、已记录时长的平均喂养时长
  - 睡眠：总时长、日均、最长一觉、夜间最长、小睡、夜醒次数、平均入睡/起床、入睡时段分布、夜觉占比
  - 尿布：湿/便/湿+便、日均、每日趋势、颜色分布（附就医提示）
  - 趴趴 / 泵奶 / 用药：各自的每日趋势、时段分布、单次最长/每次平均、用药明细与最近一次
  - 按天聚合的 CSV 导出（带 UTF-8 BOM，Excel 直接打开不乱码）
- 家庭成员与权限：
  - 三种角色：管理员（全部）、照护者（可记录/改档案）、只读（只能看），后端中间件强制
  - 管理员添加成员、改角色、重置密码、设置访问到期、移除成员
  - 相册权限按成员单独开关：创建成员/邀请时选择是否允许查看，默认关闭；管理员始终可以查看
  - 邀请码加入：8 位无歧义字符，可设 1 天 / 7 天 / 长期，登录页自助注册
  - 到期成员无法登录，已登录的 Token 也会被拒绝
- 数据与备份（仅管理员）：
  - 导出 JSON（宝宝档案 + 全部记录 + 成员引用）
  - 导入 JSON：合并（同 ID 更新）或替换（清空后恢复，二次确认）
  - 下载 SQLite 在线备份（`VACUUM INTO` 快照，保留最近 5 份）
- WHO 成长曲线：
  - 体重 / 身高 / 头围三项，按性别使用官方 WHO LMS 参考表（出生–5 岁，按日分辨率内嵌）
  - 百分位（P3–P97 曲线带 + 中位线）与 Z 分数，最新值带正常范围提示
  - 明显异常的测量值（|Z| > 6，例如头围 9.3 cm）会单独提示，不参与曲线范围
    计算，避免一条手误把 WHO 参考带压扁；录入时也会拦截明显的手误/单位错误
  - 出生前（产前）测量保留记录，但不参与出生后 WHO 百分位和曲线
  - 早产宝宝按预产期自动校正月龄，可手动开关
  - 测量记录的增删、性别在成长页或家庭页可直接补填
- 家庭：宝宝档案（名字、性别、出生日期/时间、预产期可编辑，显示录入与更新时间）、成员列表、邀请、亲喂量估算开关、数据备份、退出登录
- 交互动效（`motion`，即 Framer Motion）：
  - 底部抽屉弹簧入场、下拉手势关闭、背景渐隐
  - 页面切换的淡入位移，底部导航 / 筛选 chip / 分段控件的滑块位移动画
  - 统计数字滚动、列表增删的 layout 重排、柱状图生长与成长曲线描边
  - 全局跟随系统「减少动态效果」设置
- 表单控件（按屏幕尺寸切换）：
  - 手机（<768px）使用 antd-mobile：Input / TextArea / DatePicker / TimePicker / Picker
  - 平板和电脑（≥768px）使用 antd v6：Input / Input.TextArea / DatePicker / TimePicker / Select
  - 日期和时间在手机上仍是底部滚轮，单位、尿布颜色等也是底部 Picker
  - 组件颜色、圆角、字号同时接到小芽的昼夜色板
- PWA：
  - `manifest.webmanifest` + 192/512/maskable 图标，独立窗口打开
  - Service Worker 预缓存 app shell（HTML + 全部构建资源 + 图标）
  - Service Worker 对 API GET 走 network-first，断网时回退到上次成功的数据
  - 页面数据缓存（不依赖 Service Worker）：
    - `useCached` 先读内存/localStorage，再后台校验，切页面不闪 loading
    - 缓存 summary / 时间线 / 报表 / 成长 / 家庭 / 计时器，带 `updatedAt`
    - 回到前台或网络恢复时自动校验，超过 TTL 才重新请求
    - 登出 / 401 清空整库缓存，避免换账号串数据
  - 离线可记：断网/服务不可用时，新记录先存本机队列，联网自动同步（也可手动同步）
  - 安装提示（Android 原生安装、iOS 添加到主屏幕引导）
  - 版本更新提示：检测到新 Service Worker 时提示刷新
- 夜间模式：默认跟随系统深色 / 浅色模式，也可在「家庭 → 外观」改为跟随时间（20:00–07:00 自动夜间）或固定日间/夜间；顶部按钮手动切换会暂停自动，可随时恢复
- 记录后 Toast + 撤销
- SQLite WAL、UTC 存储、家庭时区 `local_date`
- 请求 ID、结构化日志、CORS、健康检查

</details>

## 技术栈

| 层 | 选型 |
| --- | --- |
| 后端 | Go + Gin + GORM v2 |
| 数据库 | SQLite（`github.com/glebarez/sqlite`，纯 Go，无 cgo） |
| 前端 | Vite 8 · React 19 · TypeScript · Tailwind CSS v4 · antd v6 · antd-mobile · motion |
| 图标 | RemixIcon（`@remixicon/react`） |
| AI | DeepSeek（可选）；无 Key 时使用本地规则解析 |
| HTTPS | 首次启动自动生成随机本地 CA 与服务器证书 |
| 部署 | 单个 Go 二进制 + 静态文件；附带 systemd unit 与 Docker Compose |

## 快速开始

### 环境要求

- Go 1.25+
- Node.js 20.19+ / 22.12+
- 可选：`ffmpeg`（含 `libsvtav1`），用于把上传的照片在后台转成 AVIF；没有时会保留原图

### 一键启动

```bash
git clone https://github.com/xgd16/baby-records.git baby-records
cd baby-records/apps/web && npm install && cd ../..
make dev
```

打开 <http://localhost:3000>。本地开发默认 seed 演示数据：

```
用户名：admin
密码：admin123
```

> 这组账号只用于本地开发。部署到设备时默认是空实例，首次打开会进入初始化页，
> 由你创建管理员和宝宝档案。

### 使用预编译版本

不想安装 Go / Node？从 [Releases](https://github.com/xgd16/baby-records/releases) 下载对应平台的压缩包：

| 平台 | 文件 |
| --- | --- |
| Linux x86_64 | `baby-records_*_linux_amd64.tar.gz` |
| Linux ARM64 | `baby-records_*_linux_arm64.tar.gz` |
| macOS Intel | `baby-records_*_darwin_amd64.tar.gz` |
| macOS Apple Silicon | `baby-records_*_darwin_arm64.tar.gz` |
| Windows x86_64 | `baby-records_*_windows_amd64.zip` |

```bash
tar -xzf baby-records_1.0.0_linux_amd64.tar.gz
cd baby-records_1.0.0_linux_amd64
cp .env.example .env
# 至少修改 .env 里的 APP_SECRET
./baby-records
```

访问 `http://<IP>:8095`；首次启动会自动在 `data/tls` 生成 HTTPS 证书。

部署成 systemd 服务（Linux）：

```bash
sudo mkdir -p /opt/baby-records
sudo cp -R . /opt/baby-records/
sudo cp deploy/baby-records.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now baby-records
```

### Docker Compose

需要 Docker 24+ 和 Compose v2。

```bash
cp docker.env.example .env
# 修改 .env 里的 APP_SECRET，例如：openssl rand -hex 32
docker compose up -d --build
```

- 访问 `http://<主机IP>:8095`
- HTTPS：`https://<主机IP>:8443`，证书在命名卷的 `tls/` 下，首次启动自动生成
- 数据（SQLite / 照片 / 证书）保存在命名卷 `baby-records-data`
- 查看日志：`docker compose logs -f`
- 升级：`git pull && docker compose up -d --build`
- 修改端口：编辑 `.env` 里的 `APP_PORT` / `TLS_PORT`

容器以非 root 用户 `app`（UID 10001）运行。如果改用 bind mount
（例如 `./data:/data`），需要先把主机目录交给该 UID：

```bash
mkdir -p data && sudo chown -R 10001:10001 data
```

### 分别启动

```bash
# 终端 1：API
cd apps/api
cp .env.example .env   # 可选；不建也能用默认值
go run ./cmd/api

# 终端 2：Web
cd apps/web
npm run dev
```

想启用 DeepSeek，在 `apps/api/.env` 里填写：

```bash
DEEPSEEK_API_KEY=sk-...
```

### 重置演示数据

```bash
rm -rf apps/api/data
```

## 配置

### 服务

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `APP_ENV` | `development` | `production` 时启用 Gin release 模式 |
| `APP_ADDR` | `:8080` | HTTP 监听地址 |
| `APP_DB` | `data/app.db` | SQLite 数据库路径 |
| `APP_UPLOAD_DIR` | `data/uploads` | 照片上传目录 |
| `APP_WEB_DIR` | 空 | 静态前端目录；为空时由 Vite 提供前端 |
| `APP_TIMEZONE` | `Asia/Shanghai` | 家庭时区，用于把记录归到正确的「当天」 |
| `APP_SECRET` | 开发默认值 | JWT / Token 签名密钥，部署时务必换成足够长的随机串 |
| `APP_SEED_DEMO` | `true` | 是否写入演示数据；正式使用请设为 `false` |
| `APP_ADMIN_USER` / `APP_ADMIN_PASSWORD` | `admin` / `admin123` | 仅开发 seed 使用 |
| `APP_TOKEN_TTL` | `720h` | 登录令牌有效期 |
| `APP_PHOTO_AVIF` | `true` | 是否在后台把 JPEG / PNG 转成 AVIF |

### HTTPS / PWA

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `APP_TLS_ADDR` | 空 | 设为 `:8443` 开启 HTTPS；PWA 离线安装需要 HTTPS |
| `APP_TLS_DIR` | `data/tls` | 自动生成的 CA 与服务器证书目录 |
| `APP_TLS_HOSTS` | 空 | 额外写进证书 SAN 的域名 / IP，逗号分隔 |
| `APP_TLS_CERT` / `APP_TLS_KEY` / `APP_TLS_CA` | 空 | 手动指定证书；设置后跳过自动生成 |

### AI（可选）

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | 空 | 留空时使用本地规则解析 |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | 兼容 DeepSeek 的接口地址 |
| `DEEPSEEK_MODEL` | `deepseek-chat` | 模型名 |

## 部署到局域网设备

小芽在设备上以「静态前端 + Go 单端口」运行，不依赖 Node。设备地址等私有参数放在
`deploy/local.env`（已被 `.gitignore` 忽略，不会进仓库）：

```bash
cp deploy/local.env.example deploy/local.env
# 编辑 deploy/local.env，填入 HOST=root@<设备IP>
SSHPASS='设备 root 密码' ./deploy/deploy-pmos.sh
```

脚本会完成：

1. 构建前端（Vite）和 `linux/arm64` 后端二进制；
2. 上传二进制、静态文件和 systemd unit；
3. 首次部署时生成随机 `APP_SECRET` 和 `baby-records.env`；
4. 重启服务并检查 HTTP / HTTPS 健康状态。

默认部署一个**空实例**：没有账号、没有宝宝、没有示例记录。首次打开会进入初始化页，
由你创建管理员和宝宝档案；初始化只在用户表为空时可用。

- 访问：`http://<设备IP>:8095`
- 离线 PWA：`https://<设备IP>:8443`（需要先安装本地证书，见下一节）
- 数据目录：`data/`（数据库、照片、自动生成的证书）
- 服务管理：`systemctl status baby-records`
- 后续部署只更新二进制和前端，不覆盖设备上的数据和环境变量

## 手机离线打开（HTTPS）

浏览器只在 **HTTPS 或 localhost** 下注册 Service Worker。局域网 HTTP
（`http://<设备IP>:8095`）能在线用，但断网打开桌面图标会黑屏。

服务首次启动时会在 `APP_TLS_DIR`（默认 `data/tls`）**随机生成一套本地 CA 和
服务器证书**，每个部署的证书都不一样，不需要手动生成或上传。服务器证书会自动
带上当前设备的所有局域网 IP、`127.0.0.1` 和主机名，有效期 397 天。

1. 手机浏览器打开 `http://<设备IP>:8095/ca.crt` 下载根证书。
2. iPhone：设置 → 通用 → VPN与设备管理 → 安装；再到 通用 → 关于本机 →
   证书信任设置，打开「完全信任」。
   Android：设置 → 安全 → 加密与凭据 → 安装证书 → CA 证书，选择下载的文件。
3. 打开 `https://<设备IP>:8443`，确认地址栏是安全的；登录后重新
   「添加到主屏幕」。
4. 删除旧的 HTTP 桌面图标。新图标会注册 Service Worker，断网时也能打开。

说明：

- CA 私钥保存在设备的 `data/tls/ca.key`（目录 0700、文件 0600），不会进仓库。
- 设备换 IP / 主机名后重启服务，会自动用同一 CA 重签服务器证书，手机不用重装根证书。
- 删除 `data/tls` 再重启会生成全新的 CA，手机上需要重新安装 `/ca.crt`。
- 想用已有证书：设置 `APP_TLS_CERT` / `APP_TLS_KEY` / `APP_TLS_CA`，服务会跳过自动生成。
- 额外域名或固定 IP 可以加到 `APP_TLS_HOSTS`（逗号分隔），会写进服务器证书 SAN。

## 测试与构建

```bash
make test        # go test（后端测试统一在 apps/api/tests）+ tsc 类型检查
make build-local # 本机平台二进制
make build       # linux/arm64 交叉编译
make lint        # go vet + oxlint

# 本地生成某个平台的发布包（需要先构建 apps/web/dist）
./scripts/package-release.sh 1.0.0 linux amd64
```

推送 `v*` 标签并发布 Release 后，GitHub Actions 会自动构建
Linux / macOS / Windows 的预编译包并上传到 Release。

## 项目结构

```text
baby-records/
├── apps/
│   ├── api/                 # Go API
│   │   ├── cmd/api/         # 入口
│   │   ├── internal/        # ai / auth / config / database / handler / middleware / model / router / tlsgen
│   │   ├── tests/           # 集中式后端测试
│   │   └── data/            # 运行时数据（gitignore）
│   └── web/                 # React + Vite PWA
│       ├── components/      # 今日、时间线、相册、统计、家庭、快速记录、AI
│       ├── lib/             # API client、缓存、格式化、图片处理
│       └── public/          # PWA manifest、Service Worker、图标、AVIF wasm
├── .github/workflows/       # 发布工作流：多平台构建并上传 Release
├── deploy/                  # systemd unit、部署脚本、本地私有配置示例
├── Dockerfile               # 多阶段构建（前端 + Go + 运行镜像）
├── docker-compose.yml       # 一条命令启动，数据放在命名卷
├── docs/                    # 截图、API 文档
├── scripts/                 # 发布打包脚本
├── Makefile
├── LICENSE
└── README.md
```

## 数据与隐私

- 所有记录、宝宝档案和照片都保存在你指定的 `APP_DB` 与 `APP_UPLOAD_DIR` 中。
- 代码不包含遥测、埋点或统计上报，也不会主动连接第三方服务。
- **DeepSeek 是可选的**：只有在配置了 `DEEPSEEK_API_KEY` 并使用「AI 快记」时，
  你输入的记录文字才会发送到你配置的 `DEEPSEEK_BASE_URL`；照片、报表和备份不会上传。
- JSON 导出、SQLite 备份都包含宝宝姓名、家庭记录等隐私信息，请妥善保管。
- HTTPS 的 CA 私钥只在设备的 `data/tls/ca.key`，不要提交到仓库或发给别人。
- README 截图使用全新的演示数据库，不含任何真实家庭数据。

## API

所有受保护接口都需要 `Authorization: Bearer <token>`。完整的接口表、权限规则和请求示例见
**[docs/API.md](docs/API.md)**。

## 当前限制

- DeepSeek 已接入；没有配置 Key 时会自动回退到规则解析，规则只覆盖高频中文句式。
- WHO 成长曲线目前覆盖按年龄的体重 / 身高 / 头围三项；身长别、BMI 曲线未接入。
- 报表目前是聚合视图，支持 CSV 导出，还没有 PDF 版。
- 亲喂奶量估算按宝宝月龄和亲喂分钟数用经验速率推算（约 1.5–5 ml/分钟，单次上限 240 ml），
  个体差异很大，只用于看趋势，不能替代实际摄入或医生判断。
- 离线只支持「新增记录」排队；编辑、删除、计时器、AI 解析和照片上传需要联网。
- 照片导出 / 导入 / SQLite 备份不包含图片文件；照片在 `uploads/photos/`，
  需要和数据库一起备份。
- 照片上传依赖浏览器 WebAssembly；现代 Safari / Chrome 可用，桌面 Chrome 不支持直接解码 HEIC。
- PWA 安装与 Service Worker 需要 HTTPS（localhost 例外）；设备端已提供自动生成的
  `:8443` HTTPS 和证书安装流程。
- `AutoMigrate` 用于快速迭代；破坏性变更前需要备份数据库。
- 单家庭模型，不做多租户。
- Token 存在 localStorage，适合本地自用；后续会改为 HttpOnly Cookie。

## Roadmap

- SSE 实时同步，多设备同时记录不抢数据
- Token 改为 HttpOnly Cookie，降低 XSS 风险
- PDF 报表 / 成长报告
- 照片与数据库的一键打包备份
- 身长别、BMI 等更多 WHO 曲线
- 界面文案国际化（目前 UI 以中文为主）

## License

本项目基于 [MIT License](LICENSE) 开源，Copyright © 2026 xgd。

## 致谢

- 功能灵感来自 [Baby Buddy](https://github.com/babybuddy/babybuddy)
- 成长参考数据来自 [WHO Child Growth Standards](https://www.who.int/tools/child-growth-standards)
- 图标来自 [RemixIcon](https://remixicon.com/)
- 组件与动效：Ant Design、antd-mobile、Tailwind CSS、Motion