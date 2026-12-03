package tests

import (
	. "baby-records/api/internal/photoconvert"

	"image"
	"image/color"
	"image/jpeg"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"

	"baby-records/api/internal/model"
)

// TestWorkerConvertsJPEGToAVIF 测试 JPEG 转 AVIF：格式正确、体积更小、数据库同步且原文件被删除。
func TestWorkerConvertsJPEGToAVIF(t *testing.T) {
	root := t.TempDir()
	rel := "photos/2026/10/29/test-photo.jpg"
	abs := filepath.Join(root, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		t.Fatal(err)
	}
	writeGradientJPEG(t, abs, 640, 480)

	db, err := gorm.Open(sqlite.Open("file:"+filepath.Join(t.TempDir(), "test.db")+"?_pragma=busy_timeout(5000)"), &gorm.Config{
		NowFunc: func() time.Time { return time.Now().UTC() },
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.Photo{}); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(abs)
	if err != nil {
		t.Fatal(err)
	}
	photo := model.Photo{
		ID:        "test-photo",
		ChildID:   "child-1",
		TakenAt:   time.Now().UTC(),
		Path:      rel,
		ThumbPath: rel,
		Width:     640,
		Height:    480,
		SizeBytes: info.Size(),
		CreatedBy: "user-1",
	}
	if err := db.Create(&photo).Error; err != nil {
		t.Fatal(err)
	}

	worker := New(db, root, true)
	// 环境缺少 libsvtav1 时跳过，不视为失败。
	if !worker.Enabled {
		t.Skip("ffmpeg with libsvtav1 not available")
	}
	worker.Start()
	defer worker.Close()
	worker.Enqueue(photo.ID)

	deadline := time.Now().Add(20 * time.Second) // 异步转换，最多等待 20 秒
	for {
		if err := db.First(&photo, "id = ?", photo.ID).Error; err != nil {
			t.Fatal(err)
		}
		if strings.HasSuffix(photo.Path, ".avif") {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("photo was not converted, path = %q", photo.Path)
		}
		time.Sleep(50 * time.Millisecond)
	}

	outAbs := filepath.Join(root, filepath.FromSlash(photo.Path))
	outInfo, err := os.Stat(outAbs)
	if err != nil {
		t.Fatalf("converted file: %v", err)
	}
	if !LooksLikeAVIF(outAbs) {
		t.Fatal("converted file is not AVIF")
	}
	// AVIF 文件应小于原 JPEG。
	if outInfo.Size() >= info.Size() {
		t.Fatalf("AVIF is not smaller: jpeg=%d avif=%d", info.Size(), outInfo.Size())
	}
	if photo.SizeBytes != outInfo.Size() {
		t.Fatalf("size_bytes = %d, want %d", photo.SizeBytes, outInfo.Size())
	}
	if photo.ThumbPath != photo.Path {
		t.Fatalf("thumb_path = %q, want %q", photo.ThumbPath, photo.Path)
	}
	if _, err := os.Stat(abs); !os.IsNotExist(err) {
		t.Fatalf("original JPEG still exists: %v", err)
	}
}

// writeGradientJPEG 生成渐变测试图并编码为 JPEG，确保转换有明显可压缩内容。
func writeGradientJPEG(t *testing.T, path string, width, height int) {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			r := uint8(x * 255 / width)
			g := uint8(y * 255 / height)
			b := uint8((x + y) * 255 / (width + height))
			img.SetRGBA(x, y, color.RGBA{R: r, G: g, B: b, A: 255})
		}
	}
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := jpeg.Encode(f, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
}
