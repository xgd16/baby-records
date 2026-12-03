package tests

import (
	. "baby-records/api/internal/handler"

	"encoding/binary"
	"testing"
)

// isoHeader 构造 ISO 基础媒体文件格式的 ftyp box，用于模拟 AVIF/HEIC 文件头。
func isoHeader(major string, compatible ...string) []byte {
	data := make([]byte, 16+4*len(compatible))
	binary.BigEndian.PutUint32(data[0:4], uint32(len(data)))
	copy(data[4:8], "ftyp")
	copy(data[8:12], major)
	for i, brand := range compatible {
		copy(data[16+i*4:20+i*4], brand)
	}
	return data
}

// avifHeader 构造带 avif 兼容品牌的 ftyp 头。
func avifHeader() []byte {
	return isoHeader("avif", "mif1", "avif")
}

// heicHeader 构造带 heic 兼容品牌的 ftyp 头。
func heicHeader() []byte {
	return isoHeader("heic", "mif1", "heic")
}

// TestDetectPhotoFormat 测试常见图片格式的魔数识别，并覆盖空数据与不完整前缀的拒绝场景。
func TestDetectPhotoFormat(t *testing.T) {
	cases := []struct {
		name   string
		data   []byte
		ext    string
		wanted bool
	}{
		{"jpeg", []byte{0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10}, ".jpg", true},
		{"avif", avifHeader(), ".avif", true},
		{"heic", heicHeader(), ".heic", true},
		{"png", []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}, ".png", true},
		{"webp", []byte("RIFF\x00\x00\x00\x00WEBPVP8 "), ".webp", true},
		{"empty", nil, "", false},
		{"jpeg prefix only", []byte{0xff, 0xd8}, "", false}, // 仅有前缀，不足以判定为 JPEG
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			format, ok := DetectPhotoFormat(tc.data)
			if ok != tc.wanted {
				t.Fatalf("ok = %v, want %v", ok, tc.wanted)
			}
			if format.Ext != tc.ext {
				t.Fatalf("ext = %q, want %q", format.Ext, tc.ext)
			}
		})
	}
}

// TestPhotoContentType 测试按扩展名推断 Content-Type，含缩略图后缀与未知类型回退。
func TestPhotoContentType(t *testing.T) {
	cases := map[string]string{
		"photos/2026/10/29/a.jpg":        "image/jpeg",
		"photos/2026/10/29/a.thumb.jpeg": "image/jpeg",
		"photos/2026/10/29/a.avif":       "image/avif",
		"photos/2026/10/29/a.thumb.avif": "image/avif",
		"photos/2026/10/29/a.heic":       "image/heic",
		"photos/2026/10/29/a.heif":       "image/heif",
		"photos/2026/10/29/a.bin":        "application/octet-stream",
	}
	for rel, want := range cases {
		if got := PhotoContentType(rel); got != want {
			t.Errorf("PhotoContentType(%q) = %q, want %q", rel, got, want)
		}
	}
}
