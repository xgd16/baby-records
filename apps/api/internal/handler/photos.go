package handler

import (
	"encoding/binary"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"baby-records/api/internal/middleware"
	"baby-records/api/internal/model"
)

const (
	// 原图可能是 iPhone HEIC / 高像素 JPEG，先原样收下再后台转 AVIF。
	maxPhotoBytes        = 64 << 20
	maxThumbBytes        = 3 << 20
	maxPhotoRequestBytes = 72 << 20
	maxPhotoNoteRunes    = 300
)

// 上传错误哨兵，便于在调用处区分缺失和超限。
var (
	errUploadMissing  = errors.New("upload missing")
	errUploadTooLarge = errors.New("upload too large")
)

// ListPhotos 按拍摄时间倒序返回照片，支持 limit/offset 分页或 before 游标。
func (a *API) ListPhotos(c *gin.Context) {
	q := a.db.Model(&model.Photo{})
	if childID := c.Query("child_id"); childID != "" {
		q = q.Where("child_id = ?", childID)
	}
	if before := c.Query("before"); before != "" {
		t, err := time.Parse(time.RFC3339, before)
		if err != nil {
			fail(c, http.StatusBadRequest, "before 需要 RFC3339 时间")
			return
		}
		q = q.Where("taken_at < ?", t.UTC())
	}
	if needle := searchNeedle(c.Query("q")); needle != "" {
		q = q.Where(
			"instr(lower(note), ?) > 0 OR instr(local_date, ?) > 0",
			needle, needle,
		)
	}

	var total int64
	if err := q.Count(&total).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取相册失败")
		return
	}

	limit := 60
	if raw := c.Query("limit"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v > 0 && v <= 200 {
			limit = v
		}
	}
	offset := 0
	if raw := c.Query("offset"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil && v >= 0 {
			offset = v
		}
	}

	var photos []model.Photo
	if err := q.Order("taken_at desc").Order("created_at desc").
		Limit(limit).Offset(offset).Find(&photos).Error; err != nil {
		fail(c, http.StatusInternalServerError, "读取相册失败")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"items":  photos,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

// CreatePhoto 接收原始 HEIC/JPEG/PNG/WebP/AVIF 照片及可选缩略图。
// 原图先落库并立即返回，后台 worker 随后把它转成 AVIF 并移除原图。
// 文件按 uploads/photos/YYYY/MM/DD/ 存放。
func (a *API) CreatePhoto(c *gin.Context) {
	user := middleware.CurrentUser(c)
	if user == nil {
		fail(c, http.StatusUnauthorized, "未登录")
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPhotoRequestBytes)
	if err := c.Request.ParseMultipartForm(4 << 20); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			fail(c, http.StatusRequestEntityTooLarge, "照片太大，请压缩后再试")
			return
		}
		fail(c, http.StatusBadRequest, "照片格式不正确")
		return
	}
	if c.Request.MultipartForm != nil {
		defer c.Request.MultipartForm.RemoveAll()
	}

	childID := strings.TrimSpace(c.PostForm("child_id"))
	if childID == "" {
		fail(c, http.StatusBadRequest, "缺少宝宝")
		return
	}
	var child model.Child
	if err := a.db.First(&child, "id = ?", childID).Error; err != nil {
		fail(c, http.StatusBadRequest, "宝宝不存在")
		return
	}

	takenAt := time.Now().In(a.loc)
	if raw := strings.TrimSpace(c.PostForm("taken_at")); raw != "" {
		t, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			fail(c, http.StatusBadRequest, "拍摄时间格式不正确")
			return
		}
		takenAt = t.In(a.loc)
	}
	if takenAt.After(time.Now().Add(24 * time.Hour)) {
		fail(c, http.StatusBadRequest, "拍摄时间不能在未来")
		return
	}
	if takenAt.Before(time.Date(1900, 1, 1, 0, 0, 0, 0, time.UTC)) {
		fail(c, http.StatusBadRequest, "拍摄时间太早")
		return
	}

	width, height := 0, 0
	if raw := c.PostForm("width"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil {
			width = v
		}
	}
	if raw := c.PostForm("height"); raw != "" {
		if v, err := strconv.Atoi(raw); err == nil {
			height = v
		}
	}
	if width < 0 || width > 20000 || height < 0 || height > 20000 {
		fail(c, http.StatusBadRequest, "照片尺寸不正确")
		return
	}

	note := strings.TrimSpace(c.PostForm("note"))
	if utf8.RuneCountInString(note) > maxPhotoNoteRunes {
		fail(c, http.StatusBadRequest, "备注太长")
		return
	}

	mainData, err := readUploadedFile(c, "photo", maxPhotoBytes)
	if err != nil {
		switch {
		case errors.Is(err, errUploadMissing):
			fail(c, http.StatusBadRequest, "请选择照片")
		case errors.Is(err, errUploadTooLarge):
			fail(c, http.StatusRequestEntityTooLarge, "照片太大，请压缩后再试")
		default:
			fail(c, http.StatusBadRequest, "读取照片失败")
		}
		return
	}
	mainKind, ok := detectPhotoFormat(mainData)
	if !ok {
		fail(c, http.StatusBadRequest, "只接受 HEIC / JPEG / PNG / WebP / AVIF 格式的照片")
		return
	}

	thumbData, err := readUploadedFile(c, "thumb", maxThumbBytes)
	if err != nil && !errors.Is(err, errUploadMissing) {
		if errors.Is(err, errUploadTooLarge) {
			fail(c, http.StatusRequestEntityTooLarge, "缩略图太大")
		} else {
			fail(c, http.StatusBadRequest, "读取缩略图失败")
		}
		return
	}
	thumbKind := mainKind
	if len(thumbData) > 0 {
		thumbKind, ok = detectPhotoFormat(thumbData)
		if !ok {
			fail(c, http.StatusBadRequest, "缩略图格式不正确")
			return
		}
	}

	photoID := uuid.NewString()
	relDir := path.Join("photos", takenAt.Format("2006"), takenAt.Format("01"), takenAt.Format("02"))
	absDir := filepath.Join(a.cfg.UploadDir, filepath.FromSlash(relDir))
	if err := os.MkdirAll(absDir, 0o755); err != nil {
		fail(c, http.StatusInternalServerError, "保存照片失败")
		return
	}

	relPath := path.Join(relDir, photoID+mainKind.Ext)
	relThumbPath := relPath
	if err := writeFileAtomic(filepath.Join(a.cfg.UploadDir, filepath.FromSlash(relPath)), mainData); err != nil {
		slog.Error("write photo", "error", err)
		fail(c, http.StatusInternalServerError, "保存照片失败")
		return
	}
	if len(thumbData) > 0 {
		relThumbPath = path.Join(relDir, photoID+".thumb"+thumbKind.Ext)
		if err := writeFileAtomic(filepath.Join(a.cfg.UploadDir, filepath.FromSlash(relThumbPath)), thumbData); err != nil {
			_ = os.Remove(filepath.Join(a.cfg.UploadDir, filepath.FromSlash(relPath)))
			slog.Error("write photo thumb", "error", err)
			fail(c, http.StatusInternalServerError, "保存照片失败")
			return
		}
	}

	photo := model.Photo{
		ID:        photoID,
		ChildID:   childID,
		TakenAt:   takenAt,
		Path:      relPath,
		ThumbPath: relThumbPath,
		Width:     width,
		Height:    height,
		SizeBytes: int64(len(mainData)),
		Note:      note,
		CreatedBy: user.ID,
	}
	if err := a.db.Create(&photo).Error; err != nil {
		_ = os.Remove(filepath.Join(a.cfg.UploadDir, filepath.FromSlash(relPath)))
		if relThumbPath != relPath {
			_ = os.Remove(filepath.Join(a.cfg.UploadDir, filepath.FromSlash(relThumbPath)))
		}
		fail(c, http.StatusInternalServerError, "保存照片失败")
		return
	}
	// 原图立即返回；后台转换在响应之后进行，不阻塞客户端。
	if a.photoConverter != nil && mainKind.Ext != ".avif" {
		a.photoConverter.Enqueue(photo.ID)
	}
	c.JSON(http.StatusCreated, gin.H{"photo": photo})
}

// PhotoFile 输出原图或缩略图。该路由挂载 AuthQuery，便于 <img> 在查询串里携带 token。
func (a *API) PhotoFile(c *gin.Context) {
	var photo model.Photo
	if err := a.db.First(&photo, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "照片不存在")
		return
	}
	rel := photo.Path
	if c.Query("variant") == "thumb" && photo.ThumbPath != "" {
		rel = photo.ThumbPath
	}
	if rel == "" {
		fail(c, http.StatusNotFound, "照片文件不存在")
		return
	}

	root, err := filepath.Abs(a.cfg.UploadDir)
	if err != nil {
		fail(c, http.StatusInternalServerError, "读取照片失败")
		return
	}
	full, err := filepath.Abs(filepath.Join(a.cfg.UploadDir, filepath.FromSlash(rel)))
	if err != nil || !strings.HasPrefix(full, root+string(os.PathSeparator)) {
		fail(c, http.StatusNotFound, "照片文件不存在")
		return
	}

	f, err := os.Open(full)
	if err != nil {
		fail(c, http.StatusNotFound, "照片文件不存在")
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		fail(c, http.StatusNotFound, "照片文件不存在")
		return
	}

	c.Header("Content-Type", photoContentType(rel))
	c.Header("Cache-Control", "private, max-age=2592000, immutable")
	c.Header("X-Content-Type-Options", "nosniff")
	http.ServeContent(c.Writer, c.Request, info.Name(), info.ModTime(), f)
}

// DeletePhoto 删除单张照片及其文件。
func (a *API) DeletePhoto(c *gin.Context) {
	var photo model.Photo
	if err := a.db.First(&photo, "id = ?", c.Param("id")).Error; err != nil {
		fail(c, http.StatusNotFound, "照片不存在")
		return
	}
	if err := a.db.Delete(&photo).Error; err != nil {
		fail(c, http.StatusInternalServerError, "删除照片失败")
		return
	}
	removePhotoFiles(a.cfg.UploadDir, photo)
	c.Status(http.StatusNoContent)
}

// photoDeleteRequest 是批量删除照片的请求。
type photoDeleteRequest struct {
	IDs []string `json:"ids" binding:"required"`
}

// DeletePhotos 一次请求删除多张照片（相册多选）。
func (a *API) DeletePhotos(c *gin.Context) {
	var req photoDeleteRequest
	if err := c.ShouldBindJSON(&req); err != nil || len(req.IDs) == 0 {
		fail(c, http.StatusBadRequest, "请选择要删除的照片")
		return
	}
	if len(req.IDs) > 200 {
		fail(c, http.StatusBadRequest, "一次最多删除 200 张")
		return
	}
	seen := make(map[string]bool, len(req.IDs))
	ids := make([]string, 0, len(req.IDs))
	for _, id := range req.IDs {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		fail(c, http.StatusBadRequest, "请选择要删除的照片")
		return
	}

	var photos []model.Photo
	if err := a.db.Where("id IN ?", ids).Find(&photos).Error; err != nil {
		fail(c, http.StatusInternalServerError, "删除照片失败")
		return
	}
	if len(photos) == 0 {
		c.JSON(http.StatusOK, gin.H{"deleted": 0, "ids": []string{}})
		return
	}
	if err := a.db.Where("id IN ?", ids).Delete(&model.Photo{}).Error; err != nil {
		fail(c, http.StatusInternalServerError, "删除照片失败")
		return
	}
	deletedIDs := make([]string, 0, len(photos))
	for _, photo := range photos {
		deletedIDs = append(deletedIDs, photo.ID)
		removePhotoFiles(a.cfg.UploadDir, photo)
	}
	c.JSON(http.StatusOK, gin.H{"deleted": len(photos), "ids": deletedIDs})
}

// removePhotoFiles 删除照片及其缩略图可能对应的所有文件。
func removePhotoFiles(uploadDir string, photo model.Photo) {
	remove := func(rel string) {
		if rel == "" {
			return
		}
		// 后台转换可能在删除请求的 SELECT 与 DELETE 之间改掉文件扩展名。
		// 这里把所有支持的扩展名都尝试删除，避免竞态留下孤立的原图或 AVIF 文件。
		base := strings.TrimSuffix(rel, filepath.Ext(rel))
		candidates := []string{rel}
		for _, ext := range []string{".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".avif"} {
			if candidate := base + ext; candidate != rel {
				candidates = append(candidates, candidate)
			}
		}
		for _, candidate := range candidates {
			if err := os.Remove(filepath.Join(uploadDir, filepath.FromSlash(candidate))); err != nil && !errors.Is(err, os.ErrNotExist) {
				slog.Warn("remove photo file", "path", candidate, "error", err)
			}
		}
	}
	remove(photo.Path)
	if photo.ThumbPath != photo.Path {
		remove(photo.ThumbPath)
	}
}

// readUploadedFile 读取上传字段的第一个文件，超过 max 时返回 errUploadTooLarge。
func readUploadedFile(c *gin.Context, field string, max int64) ([]byte, error) {
	if c.Request.MultipartForm == nil {
		return nil, errUploadMissing
	}
	files := c.Request.MultipartForm.File[field]
	if len(files) == 0 {
		return nil, errUploadMissing
	}
	f, err := files[0].Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > max {
		return nil, errUploadTooLarge
	}
	return data, nil
}

// photoFormat 记录识别出的图片扩展名。
type photoFormat struct {
	Ext string
}

// detectPhotoFormat 根据魔数识别图片格式，绝不信任客户端给的文件名或 Content-Type。
func detectPhotoFormat(data []byte) (photoFormat, bool) {
	switch {
	case isJPEG(data):
		return photoFormat{Ext: ".jpg"}, true
	case isPNG(data):
		return photoFormat{Ext: ".png"}, true
	case isWebP(data):
		return photoFormat{Ext: ".webp"}, true
	case isAVIF(data):
		return photoFormat{Ext: ".avif"}, true
	case isHEIC(data):
		return photoFormat{Ext: ".heic"}, true
	case isHEIF(data):
		return photoFormat{Ext: ".heif"}, true
	default:
		return photoFormat{}, false
	}
}

// isJPEG 通过 JPEG 魔数 FF D8 FF 判断格式。
func isJPEG(data []byte) bool {
	return len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff
}

// isPNG 通过 PNG 文件头判断格式。
func isPNG(data []byte) bool {
	return len(data) >= 8 && string(data[:8]) == "\x89PNG\r\n\x1a\n"
}

// isWebP 通过 RIFF....WEBP 文件头判断格式。
func isWebP(data []byte) bool {
	return len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP"
}

// photoContentType 根据存储照片的扩展名返回 MIME 类型。
// 老相册文件为 .avif；新上传的照片由原图转换而来。
func photoContentType(rel string) string {
	switch strings.ToLower(filepath.Ext(rel)) {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".avif":
		return "image/avif"
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".heic":
		return "image/heic"
	case ".heif":
		return "image/heif"
	default:
		return "application/octet-stream"
	}
}

// ftypBrands 解析 ISO BMFF 文件的 major brand 和 compatible brands。
// HEIC 与 AVIF 共用这个头，需要靠 brand 区分具体格式。
func ftypBrands(data []byte) (string, []string, bool) {
	if len(data) < 16 || string(data[4:8]) != "ftyp" {
		return "", nil, false
	}
	size := int(binary.BigEndian.Uint32(data[:4]))
	if size < 16 || size > len(data) {
		size = len(data)
	}
	ftyp := data[8:size]
	if len(ftyp) < 8 {
		return "", nil, false
	}
	major := string(ftyp[:4])
	brands := make([]string, 0, (len(ftyp)-8)/4)
	for i := 8; i+4 <= len(ftyp); i += 4 {
		brands = append(brands, string(ftyp[i:i+4]))
	}
	return major, brands, true
}

// hasBrand 判断 major brand 或 compatible brands 中是否包含指定的 brand。
func hasBrand(major string, brands []string, wanted ...string) bool {
	for _, brand := range append([]string{major}, brands...) {
		for _, want := range wanted {
			if brand == want {
				return true
			}
		}
	}
	return false
}

// heicBrands 是 iPhone 照片常见的 HEIC brand 列表。
var heicBrands = []string{"heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs"}

// isAVIF 检查 ISO BMFF 的 ftyp box 是否含 avif/avis brand。
func isAVIF(data []byte) bool {
	major, brands, ok := ftypBrands(data)
	return ok && hasBrand(major, brands, "avif", "avis")
}

// isHEIC 检查 iPhone 照片使用的 HEIF brand。
func isHEIC(data []byte) bool {
	major, brands, ok := ftypBrands(data)
	return ok && hasBrand(major, brands, heicBrands...)
}

// isHEIF 识别未声明 HEIC/AVIF brand 的通用 HEIF 文件。
func isHEIF(data []byte) bool {
	major, _, ok := ftypBrands(data)
	return ok && (major == "mif1" || major == "msf1")
}

// writeFileAtomic 先写同目录临时文件再重命名，保证文件写入的原子性。
func writeFileAtomic(dst string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".upload-*")
	if err != nil {
		return err
	}
	name := tmp.Name()
	defer os.Remove(name)
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(name, dst)
}
