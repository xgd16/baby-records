// Package photoconvert 在后台把刚上传的原图（HEIC、JPEG、PNG、WebP）转成 AVIF。
// 上传时原样保存原图字节以保持速度快；手机级服务器随后以低优先级、
// 每张几秒的代价转换，并原子替换文件。
package photoconvert

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"gorm.io/gorm"

	"baby-records/api/internal/model"
)

const (
	// queueSize 是待转换队列容量。
	queueSize = 128

	avifPreset = "8"
	// 手机原图可达 3200 万像素（7008x4672）。SVT-AV1 会拒绝其中部分，
	// 全分辨率编码峰值接近 3 GB，足以让这台 5.5 GB 的服务器 OOM。
	// 因此把长边限制在 2560 像素：仍大于 3 倍手机屏幕，视觉上接近 JPEG。
	avifMaxEdge = 2560
	avifCRF     = "28"
	// 单线程 SVT 时每张照片峰值内存约 1 GB；转换是串行的，
	// 更多线程只会增加内存压力。
	svtParams      = "lp=1"
	convertTimeout = 90 * time.Second
)

// Worker 逐张把照片文件转换为 AVIF。
type Worker struct {
	db        *gorm.DB
	root      string
	queue     chan string
	ctx       context.Context
	cancel    context.CancelFunc
	wg        sync.WaitGroup
	startOnce sync.Once
	closeOnce sync.Once
	ffmpeg    string
	nice      string
	taskset   string
	cpus      string
	Enabled   bool
}

// New 探测 ffmpeg 与 libsvtav1 编码器；任一缺失则 worker 保持禁用，
// 上传的照片继续保留原文件。
func New(db *gorm.DB, uploadDir string, enabled bool) *Worker {
	ctx, cancel := context.WithCancel(context.Background())
	root, err := filepath.Abs(uploadDir)
	if err != nil {
		root = uploadDir
	}
	w := &Worker{
		db:     db,
		root:   root,
		queue:  make(chan string, queueSize),
		ctx:    ctx,
		cancel: cancel,
	}
	if !enabled {
		slog.Info("photo avif worker disabled")
		return w
	}

	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		slog.Warn("photo avif worker disabled: ffmpeg not found")
		return w
	}
	if err := exec.Command(ffmpeg, "-hide_banner", "-h", "encoder=libsvtav1").Run(); err != nil {
		slog.Warn("photo avif worker disabled: ffmpeg has no libsvtav1 encoder")
		return w
	}
	w.ffmpeg = ffmpeg
	w.nice, _ = exec.LookPath("nice")
	w.taskset, _ = exec.LookPath("taskset")
	w.cpus = detectBigCPUs()
	w.Enabled = true
	slog.Info("photo avif worker enabled",
		"preset", avifPreset, "crf", avifCRF, "max_edge", avifMaxEdge,
		"svt", svtParams, "big_cpus", w.cpus, "nice", w.nice != "")
	return w
}

// Start 启动队列消费者，并补转 worker 禁用期间或重启前上传的照片。
func (w *Worker) Start() {
	w.startOnce.Do(func() {
		if !w.Enabled {
			return
		}
		w.wg.Add(1)
		go w.loop()
		w.wg.Add(1)
		go w.backfill()
	})
}

// Enqueue 把照片加入转换队列，绝不阻塞 HTTP handler；队列满时保留原图。
func (w *Worker) Enqueue(id string) {
	if !w.Enabled || id == "" {
		return
	}
	select {
	case <-w.ctx.Done():
		return
	default:
	}
	select {
	case w.queue <- id:
	default:
		slog.Warn("photo avif queue full; keeping jpeg", "id", id)
	}
}

// Close 停止接收新任务，并等待当前转换任务退出。
func (w *Worker) Close() {
	w.closeOnce.Do(func() {
		w.cancel()
		w.wg.Wait()
	})
}

// loop 串行消费转换队列。
func (w *Worker) loop() {
	defer w.wg.Done()
	for {
		select {
		case <-w.ctx.Done():
			return
		case id := <-w.queue:
			if err := w.convert(id); err != nil {
				slog.Warn("photo avif convert failed; keeping jpeg", "id", id, "error", err)
			}
		}
	}
}

// backfill 查询尚未转换的照片并补入队列。
func (w *Worker) backfill() {
	defer w.wg.Done()
	var ids []string
	if err := w.db.Model(&model.Photo{}).
		Where("path LIKE ? OR path LIKE ? OR path LIKE ? OR path LIKE ? OR path LIKE ? OR path LIKE ?",
			"%.jpg", "%.jpeg", "%.png", "%.webp", "%.heic", "%.heif").
		Pluck("id", &ids).Error; err != nil {
		slog.Warn("photo avif backfill query failed", "error", err)
		return
	}
	if len(ids) == 0 {
		return
	}
	slog.Info("photo avif backfill", "count", len(ids))
	for _, id := range ids {
		// 补转数量可能超过队列容量，这里阻塞等待而不是丢弃任务。
		// 该 goroutine 不依赖 HTTP handler。
		select {
		case <-w.ctx.Done():
			return
		case w.queue <- id:
		}
	}
}

// convert 转换单张照片：先写临时文件，校验通过后再原子替换并更新数据库。
func (w *Worker) convert(id string) error {
	var photo model.Photo
	if err := w.db.First(&photo, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}

	ext := strings.ToLower(filepath.Ext(photo.Path))
	// 已转换或不支持的扩展名直接跳过。
	if ext == ".avif" {
		return nil
	}
	if !isConvertibleExt(ext) {
		return nil
	}
	inAbs, err := w.abs(photo.Path)
	if err != nil {
		return err
	}
	info, err := os.Stat(inAbs)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if !info.Mode().IsRegular() {
		return nil
	}

	outRel := strings.TrimSuffix(photo.Path, filepath.Ext(photo.Path)) + ".avif"
	outAbs, err := w.abs(outRel)
	if err != nil {
		return err
	}

	// 写入目标同目录的临时文件，保证 os.Rename 是同文件系统内的原子操作。
	tmp, err := os.CreateTemp(filepath.Dir(outAbs), ".convert-*.avif")
	if err != nil {
		return err
	}
	tmpAbs := tmp.Name()
	_ = tmp.Close()
	defer os.Remove(tmpAbs)

	started := time.Now()
	if err := w.runFFmpeg(inAbs, tmpAbs); err != nil {
		return err
	}

	outInfo, err := os.Stat(tmpAbs)
	if err != nil {
		return err
	}
	if outInfo.Size() == 0 {
		return errors.New("ffmpeg produced an empty file")
	}
	if !looksLikeAVIF(tmpAbs) {
		return errors.New("ffmpeg output is not AVIF")
	}
	// 只有 AVIF 明显更小时才替换原图（至少节省 10%）。
	if outInfo.Size() >= info.Size()*90/100 {
		slog.Debug("photo avif skipped: no size win",
			"id", photo.ID, "jpeg_bytes", info.Size(), "avif_bytes", outInfo.Size())
		return nil
	}
	if err := os.Chmod(tmpAbs, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmpAbs, outAbs); err != nil {
		return err
	}

	updates := map[string]any{
		"path":       outRel,
		"size_bytes": outInfo.Size(),
	}
	// 没有独立缩略图的上传记录会复用原路径，替换后需同步更新该指针。
	if photo.ThumbPath == photo.Path {
		updates["thumb_path"] = outRel
	}
	res := w.db.Model(&model.Photo{}).
		Where("id = ? AND path = ?", photo.ID, photo.Path).
		Updates(updates)
	if res.Error != nil || res.RowsAffected == 0 {
		_ = os.Remove(outAbs)
		if res.Error != nil {
			return res.Error
		}
		return nil // 记录已被并发删除，无需更新
	}

	if err := os.Remove(inAbs); err != nil && !os.IsNotExist(err) {
		slog.Warn("remove converted jpeg", "id", photo.ID, "error", err)
	}
	slog.Info("photo avif converted",
		"id", photo.ID,
		"jpeg_bytes", info.Size(),
		"avif_bytes", outInfo.Size(),
		"ms", time.Since(started).Milliseconds())
	return nil
}

// runFFmpeg 在低优先级、受限 CPU 上调用 ffmpeg 编码单帧 AVIF，并限制耗时。
func (w *Worker) runFFmpeg(in, out string) error {
	ctx, cancel := context.WithTimeout(w.ctx, convertTimeout)
	defer cancel()

	args := []string{
		"-hide_banner", "-loglevel", "error", "-nostdin", "-y",
		"-i", in,
		"-frames:v", "1",
		"-vf", fmt.Sprintf("scale=min(iw\\,%d):min(ih\\,%d):force_original_aspect_ratio=decrease:force_divisible_by=2",
			avifMaxEdge, avifMaxEdge),
		"-map_metadata", "-1",
		"-c:v", "libsvtav1",
		"-preset", avifPreset,
		"-crf", avifCRF,
		"-svtav1-params", svtParams,
		"-pix_fmt", "yuv420p",
		"-f", "avif",
		out,
	}
	// 用 taskset 绑定大核、nice 降低优先级，避免影响服务响应。
	argv := make([]string, 0, len(args)+6)
	if w.taskset != "" && w.cpus != "" {
		argv = append(argv, w.taskset, "-c", w.cpus)
	}
	if w.nice != "" {
		argv = append(argv, w.nice, "-n", "19")
	}
	argv = append(argv, w.ffmpeg)
	argv = append(argv, args...)
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return fmt.Errorf("ffmpeg stopped: %w", ctx.Err())
		}
		msg := strings.TrimSpace(stderr.String())
		// 只保留最后 600 字节 stderr，避免日志过长。
		if len(msg) > 600 {
			msg = msg[len(msg)-600:]
		}
		return fmt.Errorf("ffmpeg: %w: %s", err, msg)
	}
	return nil
}

// detectBigCPUs 返回最大频率集群的 CPU 列表，例如骁龙 845 上的 "4,5,6,7"。
// 拓扑不可读或所有核心频率相同时返回空字符串。
func detectBigCPUs() string {
	paths, err := filepath.Glob("/sys/devices/system/cpu/cpu[0-9]*/cpufreq/cpuinfo_max_freq")
	if err != nil || len(paths) < 2 {
		return ""
	}
	type cpuFreq struct {
		id   int
		freq int64
	}
	cpus := make([]cpuFreq, 0, len(paths))
	var maxFreq int64
	for _, p := range paths {
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		freq, err := strconv.ParseInt(strings.TrimSpace(string(raw)), 10, 64)
		if err != nil || freq <= 0 {
			continue
		}
		name := filepath.Base(filepath.Dir(filepath.Dir(p))) // cpu4
		id, err := strconv.Atoi(strings.TrimPrefix(name, "cpu"))
		if err != nil {
			continue
		}
		cpus = append(cpus, cpuFreq{id: id, freq: freq})
		if freq > maxFreq {
			maxFreq = freq
		}
	}
	var big []int
	for _, c := range cpus {
		if c.freq*100 >= maxFreq*95 {
			big = append(big, c.id)
		}
	}
	if len(big) < 2 || len(big) >= runtime.NumCPU() {
		return ""
	}
	sort.Ints(big)
	parts := make([]string, len(big))
	for i, id := range big {
		parts[i] = strconv.Itoa(id)
	}
	return strings.Join(parts, ",")
}

// isConvertibleExt 判断扩展名是否需要转换。
func isConvertibleExt(ext string) bool {
	switch ext {
	case ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif":
		return true
	default:
		return false
	}
}

// abs 把相对路径解析为上传目录内的绝对路径，拒绝越界路径。
func (w *Worker) abs(rel string) (string, error) {
	full, err := filepath.Abs(filepath.Join(w.root, filepath.FromSlash(rel)))
	if err != nil {
		return "", err
	}
	if full != w.root && !strings.HasPrefix(full, w.root+string(os.PathSeparator)) {
		return "", fmt.Errorf("photo path escapes upload dir: %q", rel)
	}
	return full, nil
}

// looksLikeAVIF 检查 ftyp/avif 魔数，避免截断的 ffmpeg 输出替换掉可用的 JPEG。
func looksLikeAVIF(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	var head [64]byte
	n, err := io.ReadFull(f, head[:])
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return false
	}
	if n < 16 || string(head[4:8]) != "ftyp" {
		return false
	}
	return bytes.Contains(head[8:n], []byte("avif"))
}
