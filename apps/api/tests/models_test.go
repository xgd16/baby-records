package tests

import (
	. "baby-records/api/internal/model"

	"testing"
	"time"
)

// TestEntryBeforeSaveNormalizesUTC 测试保存前钩子把时间统一为 UTC，同时保留本地日期与原始时刻。
func TestEntryBeforeSaveNormalizesUTC(t *testing.T) {
	loc, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	SetLocation(loc)
	defer SetLocation(time.Local)

	start := time.Date(2026, 10, 29, 13, 0, 0, 0, loc)
	end := start.Add(90 * time.Minute)
	entry := Entry{StartedAt: start, EndedAt: &end}
	if err := entry.BeforeSave(nil); err != nil {
		t.Fatal(err)
	}
	if entry.StartedAt.Location() != time.UTC {
		t.Fatalf("started_at location = %v, want UTC", entry.StartedAt.Location())
	}
	if entry.EndedAt == nil || entry.EndedAt.Location() != time.UTC {
		t.Fatalf("ended_at location = %v, want UTC", entry.EndedAt)
	}
	if entry.LocalDate != "2026-10-29" {
		t.Fatalf("local_date = %q, want 2026-10-29", entry.LocalDate)
	}
	if !entry.StartedAt.Equal(start) {
		t.Fatalf("started_at instant changed: %v != %v", entry.StartedAt, start)
	}
}
