# API

所有受保护接口都需要 `Authorization: Bearer <token>`。完整的功能说明见 [主 README](../README.md)。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/healthz` | 健康检查 |
| GET | `/ca.crt` | 下载自动生成的本地 CA 根证书（未登录可访问） |
| GET | `/api/v1/auth/setup` | 是否需要初始化（用户表为空） |
| POST | `/api/v1/auth/setup` | 首次初始化管理员和宝宝档案 |
| POST | `/api/v1/auth/login` | 登录，返回 token |
| GET | `/api/v1/me` | 当前用户 |
| GET | `/api/v1/children` | 宝宝列表 |
| POST | `/api/v1/children` | 新建宝宝 |
| GET | `/api/v1/children/:id` | 宝宝详情 |
| GET | `/api/v1/entries` | 记录列表，支持 `child_id/kind/date/limit/offset` |
| POST | `/api/v1/entries` | 新建记录 |
| GET | `/api/v1/entries/:id` | 记录详情 |
| PATCH | `/api/v1/entries/:id` | 更新记录，`updated_at` 即修改时间；`ended_at/amount` 传 `null` 可清空 |
| DELETE | `/api/v1/entries/:id` | 软删除，记录进入回收站 |
| GET | `/api/v1/entries/trash` | 回收站列表，支持 `child_id/limit/offset`，返回 `deleted_at` |
| POST | `/api/v1/entries/:id/restore` | 从回收站恢复 |
| DELETE | `/api/v1/entries/:id/purge` | 彻底删除回收站记录 |
| GET | `/api/v1/summary` | 今日摘要 + 最近记录 + 家庭设置 + 下次喂养估算 + 常用药列表 |
| GET | `/api/v1/settings` | 家庭设置（当前为亲喂估算开关） |
| PATCH | `/api/v1/settings` | 修改家庭设置（管理员/照护者） |
| POST | `/api/v1/ai/parse` | 把一句话解析成记录草稿 |
| PATCH | `/api/v1/children/:id` | 更新宝宝档案（名字、性别、日期） |
| GET | `/api/v1/timers` | 进行中/暂停的计时器，带实时 elapsed |
| POST | `/api/v1/timers` | 开始计时（feeding/sleep/tummy_time/pumping；可传 `started_at` 补记开始时间） |
| POST | `/api/v1/timers/:id/pause` | 暂停 |
| POST | `/api/v1/timers/:id/resume` | 继续 |
| POST | `/api/v1/timers/:id/stop` | 结束并转成记录（可传 `ended_at` 指定实际结束时间） |
| DELETE | `/api/v1/timers/:id` | 放弃计时器 |
| GET | `/api/v1/growth` | WHO 成长数据：测量点 + Z/百分位 + P3–P97 参考曲线；`corrected=auto/true/false` |
| GET | `/api/v1/reports` | 聚合报表：`days=1..365` 或 `from/to=YYYY-MM-DD`（最多 366 天），含每日、喂养、睡眠、尿布、趴趴、泵奶、用药、环比、上期每日曲线、单日按小时曲线、记录人 |
| GET | `/api/v1/reports/export` | 导出按天聚合的 CSV，参数同 `/reports` |
| GET | `/api/v1/family` | 成员列表 + 未使用邀请（管理员） |
| POST | `/api/v1/family/members` | 添加成员（管理员），body 含 `album_access` |
| PATCH | `/api/v1/family/members/:id` | 改角色 / 名字 / 密码 / 相册权限 / 访问到期（管理员） |
| DELETE | `/api/v1/family/members/:id` | 移除成员（管理员） |
| POST | `/api/v1/family/invites` | 生成邀请码（管理员），body 含 `album_access` |
| DELETE | `/api/v1/family/invites/:id` | 撤销邀请（管理员） |
| POST | `/api/v1/auth/accept-invite` | 用邀请码注册并登录（公开） |
| GET | `/api/v1/export` | 导出 JSON（管理员） |
| POST | `/api/v1/import` | 合并/替换导入（管理员） |
| GET | `/api/v1/backup` | 下载 SQLite 快照（管理员） |
| GET | `/api/v1/photos` | 照片列表：`child_id/limit/offset/before`，按拍摄时间倒序 |
| POST | `/api/v1/photos` | 上传原图 HEIC / JPEG / PNG / WebP / AVIF（multipart：`photo`、`thumb`、`child_id`、`taken_at`、`width`、`height`，单张原图上限 64MB） |
| GET | `/api/v1/photos/:id/file` | 原图 / 缩略图，`variant=thumb`，允许 `?token=` |
| DELETE | `/api/v1/photos/:id` | 删除照片和文件 |
| POST | `/api/v1/photos/batch-delete` | 批量删除照片，body `{ids:[...]}`，单次最多 200 张 |

权限规则：管理员 = 全部；照护者 = 读写记录/计时器/宝宝档案；只读 = 仅 GET。写接口对只读成员返回 403。相册是独立权限：未开放的成员看不到相册入口，访问 `/api/v1/photos*`（含照片文件）返回 403；管理员不受此开关限制。升级前已有的账号默认保留相册权限，新建成员和邀请默认关闭。

照片文件按家庭时区的拍摄日期存放，例如 `data/uploads/photos/2026/10/29/<uuid>.avif`（转换完成前短暂保留 `.heic` / `.jpg` 等原图；升级前的照片也是 `.avif`）。数据库只存相对路径，部署时整个 `data/uploads` 目录需要一起备份。

### 记录示例

```bash
curl -X POST http://localhost:8080/api/v1/entries \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "child_id": "<child-id>",
    "kind": "feeding",
    "started_at": "2026-10-29T05:30:00Z",
    "amount": 90,
    "unit": "ml",
    "data": {"type": "formula", "method": "bottle"},
    "note": ""
  }'
```
