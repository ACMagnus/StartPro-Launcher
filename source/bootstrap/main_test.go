package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func buildZip(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func shaHex(b []byte) string {
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}

func testConfig(home string, urls []string, payload []byte) config {
	return config{
		Home:     home,
		URLs:     append([]string(nil), urls...),
		Size:     int64(len(payload)),
		SHA256:   shaHex(payload),
		TopDir:   "StartPro-Launcher-test",
		Version:  "test",
		ExeName:  "StartPro Launcher.exe",
		AsarPath: "resources/app.asar",
		Client:   &http.Client{},
	}
}

func TestEnsureDownloadExtractAndCache(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"StartPro-Launcher-test/StartPro Launcher.exe": "fake-exe",
		"StartPro-Launcher-test/resources/app.asar":    "fake-asar",
		"StartPro-Launcher-test/start.bat":             "@echo off",
		"StartPro-Launcher-test/locales/zh-CN.pak":     "locale",
	})
	var hits int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		_, _ = w.Write(payload)
	}))
	defer srv.Close()
	home := t.TempDir()
	cfg := testConfig(home, []string{srv.URL}, payload)
	var out bytes.Buffer
	dir, err := ensureInstalled(cfg, &out)
	if err != nil {
		t.Fatalf("ensureInstalled failed: %v\n%s", err, out.String())
	}
	if dir != filepath.Join(home, "app-test") {
		t.Fatalf("unexpected dir %q", dir)
	}
	want := map[string]string{
		"StartPro Launcher.exe": "fake-exe",
		"resources/app.asar":    "fake-asar",
		"start.bat":             "@echo off",
		"locales/zh-CN.pak":     "locale",
		".startpro-ready":       cfg.SHA256 + "\n",
	}
	for rel, text := range want {
		got, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(rel)))
		if err != nil {
			t.Fatalf("missing %s: %v", rel, err)
		}
		if string(got) != text {
			t.Fatalf("content mismatch for %s: %q != %q", rel, got, text)
		}
	}
	if atomic.LoadInt32(&hits) != 1 {
		t.Fatalf("expected 1 request, got %d", hits)
	}
	if !isInstalled(cfg) {
		t.Fatal("expected isInstalled true")
	}
	if _, err := ensureInstalled(cfg, &out); err != nil {
		t.Fatalf("second ensureInstalled failed: %v", err)
	}
	if atomic.LoadInt32(&hits) != 1 {
		t.Fatalf("cached launch should not download again, hits=%d", hits)
	}
	if _, err := os.Stat(filepath.Join(home, lockName)); !os.IsNotExist(err) {
		t.Fatalf("lock file should be removed, err=%v", err)
	}
	entries, _ := os.ReadDir(home)
	for _, e := range entries {
		if strings.Contains(e.Name(), ".tmp-") || strings.HasSuffix(e.Name(), ".zip") {
			t.Fatalf("temporary file left behind: %s", e.Name())
		}
	}
}

func TestFallbackToSecondURL(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"StartPro-Launcher-test/StartPro Launcher.exe": "fake-exe",
		"StartPro-Launcher-test/resources/app.asar":    "fake-asar",
	})
	var badHits, goodHits int32
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&badHits, 1)
		http.Error(w, "unavailable", http.StatusServiceUnavailable)
	}))
	defer bad.Close()
	good := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&goodHits, 1)
		_, _ = w.Write(payload)
	}))
	defer good.Close()
	cfg := testConfig(t.TempDir(), []string{bad.URL, good.URL}, payload)
	var out bytes.Buffer
	if _, err := ensureInstalled(cfg, &out); err != nil {
		t.Fatalf("fallback failed: %v\n%s", err, out.String())
	}
	if atomic.LoadInt32(&badHits) < 1 || atomic.LoadInt32(&goodHits) != 1 {
		t.Fatalf("unexpected hits bad=%d good=%d", badHits, goodHits)
	}
	if !strings.Contains(out.String(), "下载失败") || !strings.Contains(out.String(), "源 2/2") {
		t.Fatalf("expected fallback diagnostics in output: %s", out.String())
	}
}

func TestChecksumMismatchRejectsAndCleans(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"StartPro-Launcher-test/StartPro Launcher.exe": "fake-exe",
		"StartPro-Launcher-test/resources/app.asar":    "fake-asar",
	})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(payload)
	}))
	defer srv.Close()
	cfg := testConfig(t.TempDir(), []string{srv.URL}, payload)
	cfg.SHA256 = strings.Repeat("0", 64)
	var out bytes.Buffer
	_, err := ensureInstalled(cfg, &out)
	if err == nil || !strings.Contains(err.Error(), "SHA-256") {
		t.Fatalf("expected sha error, got %v", err)
	}
	if isInstalled(cfg) {
		t.Fatal("must not be installed after checksum failure")
	}
	entries, _ := os.ReadDir(cfg.Home)
	for _, e := range entries {
		if strings.Contains(e.Name(), ".tmp-") || strings.HasSuffix(e.Name(), ".zip") || e.Name() == lockName {
			t.Fatalf("leftover after failure: %s", e.Name())
		}
	}
}

func TestSizeMismatchRejects(t *testing.T) {
	payload := []byte("short")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(payload)
	}))
	defer srv.Close()
	cfg := testConfig(t.TempDir(), []string{srv.URL}, payload)
	cfg.Size = int64(len(payload) + 10)
	var out bytes.Buffer
	if _, err := ensureInstalled(cfg, &out); err == nil || !strings.Contains(err.Error(), "预期") {
		t.Fatalf("expected size error, got %v", err)
	}
}

func TestZipSlipRejected(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"StartPro-Launcher-test/StartPro Launcher.exe": "ok",
		"StartPro-Launcher-test/../evil.txt":           "bad",
	})
	zpath := filepath.Join(t.TempDir(), "bad.zip")
	if err := os.WriteFile(zpath, payload, 0o644); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(t.TempDir(), "out")
	_, err := extractPayload(zpath, target, "StartPro-Launcher-test", nil)
	if err == nil || !strings.Contains(err.Error(), "路径穿越") {
		t.Fatalf("expected zip slip error, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(target), "evil.txt")); !os.IsNotExist(err) {
		t.Fatalf("zip slip wrote outside target: %v", err)
	}
}

func TestUnexpectedTopDirRejected(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"Other/StartPro Launcher.exe": "ok",
	})
	zpath := filepath.Join(t.TempDir(), "bad-top.zip")
	if err := os.WriteFile(zpath, payload, 0o644); err != nil {
		t.Fatal(err)
	}
	_, err := extractPayload(zpath, filepath.Join(t.TempDir(), "out"), "StartPro-Launcher-test", nil)
	if err == nil || !strings.Contains(err.Error(), "意外的顶层路径") {
		t.Fatalf("expected top-dir error, got %v", err)
	}
}

func TestInvalidMarkerNotInstalled(t *testing.T) {
	home := t.TempDir()
	cfg := testConfig(home, nil, []byte("x"))
	dir := appDir(cfg)
	if err := os.MkdirAll(filepath.Join(dir, "resources"), 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "StartPro Launcher.exe"), []byte("x"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "resources/app.asar"), []byte("x"), 0o644)
	if err := os.WriteFile(filepath.Join(dir, markerName), []byte("stale\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if isInstalled(cfg) {
		t.Fatal("stale marker should not count as installed")
	}
	_ = os.WriteFile(filepath.Join(dir, markerName), []byte(strings.ToUpper(cfg.SHA256)+"\n"), 0o644)
	if !isInstalled(cfg) {
		t.Fatal("marker check should be case-insensitive")
	}
}

func manifestJSON(t *testing.T, m releaseManifest) []byte {
	t.Helper()
	b, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestManifestDiscoveryAndOfflineCacheFallback(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"StartPro-Launcher-9.9.9/StartPro Launcher.exe": strings.Repeat("e", 4096),
		"StartPro-Launcher-9.9.9/resources/app.asar":    strings.Repeat("a", 4096),
	})
	var zipHits, manifestHits int32
	var manifestDown int32
	zipSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&zipHits, 1)
		_, _ = w.Write(payload)
	}))
	defer zipSrv.Close()
	m := releaseManifest{Version: "9.9.9", URL: zipSrv.URL, SHA256: shaHex(payload), Size: int64(len(payload))}
	manifestSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&manifestHits, 1)
		if atomic.LoadInt32(&manifestDown) == 1 {
			http.Error(w, "down", http.StatusServiceUnavailable)
			return
		}
		_, _ = w.Write(manifestJSON(t, m))
	}))
	defer manifestSrv.Close()

	home := t.TempDir()
	cfg := testConfig(home, []string{"http://unused.invalid/zip"}, payload)
	cfg.Version = "0.0.0"
	cfg.TopDir = "StartPro-Launcher-0.0.0"
	cfg.ManifestURL = manifestSrv.URL

	var out bytes.Buffer
	dir, err := ensureInstalled(cfg, &out)
	if err != nil {
		t.Fatalf("manifest install failed: %v\n%s", err, out.String())
	}
	if dir != filepath.Join(home, "app-9.9.9") {
		t.Fatalf("expected app-9.9.9, got %q", dir)
	}
	if atomic.LoadInt32(&zipHits) != 1 {
		t.Fatalf("zip hits=%d, want 1", zipHits)
	}
	if atomic.LoadInt32(&manifestHits) != 1 {
		t.Fatalf("manifest hits=%d, want 1", manifestHits)
	}
	if !strings.Contains(out.String(), "线上清单") {
		t.Fatalf("expected online manifest note: %s", out.String())
	}
	if _, err := os.Stat(filepath.Join(home, manifestName)); err != nil {
		t.Fatalf("manifest cache missing: %v", err)
	}
	if _, err := ensureInstalled(cfg, &out); err != nil {
		t.Fatalf("second call failed: %v", err)
	}
	if atomic.LoadInt32(&zipHits) != 1 {
		t.Fatalf("second call should reuse extracted app, zip hits=%d", zipHits)
	}

	// 线上清单不可用时，使用上次缓存清单并直接命中本地缓存。
	atomic.StoreInt32(&manifestDown, 1)
	out.Reset()
	dir2, err := ensureInstalled(cfg, &out)
	if err != nil {
		t.Fatalf("offline cache fallback failed: %v\n%s", err, out.String())
	}
	if dir2 != dir {
		t.Fatalf("offline dir=%q, want %q", dir2, dir)
	}
	if !strings.Contains(out.String(), "使用上次缓存的版本清单：9.9.9") {
		t.Fatalf("expected cached manifest note: %s", out.String())
	}
	if atomic.LoadInt32(&zipHits) != 1 {
		t.Fatalf("offline fallback redownloaded payload, hits=%d", zipHits)
	}
}

func TestInvalidManifestFallsBackToEmbedded(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"StartPro-Launcher-9.9.9/StartPro Launcher.exe": strings.Repeat("e", 4096),
		"StartPro-Launcher-9.9.9/resources/app.asar":    strings.Repeat("a", 4096),
	})
	zipSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(payload)
	}))
	defer zipSrv.Close()
	manifestSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"version":"bad version","url":"ftp://x","sha256":"abc","size":1}`))
	}))
	defer manifestSrv.Close()
	cfg := testConfig(t.TempDir(), []string{zipSrv.URL}, payload)
	cfg.Version = "9.9.9"
	cfg.TopDir = "StartPro-Launcher-9.9.9"
	cfg.ManifestURL = manifestSrv.URL
	var out bytes.Buffer
	dir, err := ensureInstalled(cfg, &out)
	if err != nil {
		t.Fatalf("embedded fallback failed: %v\n%s", err, out.String())
	}
	if dir != filepath.Join(cfg.Home, "app-9.9.9") {
		t.Fatalf("unexpected dir %q", dir)
	}
	if !strings.Contains(out.String(), "使用内置回退版本：9.9.9") {
		t.Fatalf("expected embedded fallback note: %s", out.String())
	}
}

func TestManifestValidationAndFallbackURL(t *testing.T) {
	m := releaseManifest{
		Version: "9.9.9",
		URL:     "https://aka.doubaocdn.com/s/example",
		SHA256:  strings.Repeat("a", 64),
		Size:    4096,
	}
	cfg := manifestToConfig(config{Version: launcherVersion}, m)
	if len(cfg.URLs) < 2 {
		t.Fatalf("expected manifest + GitHub fallback, got %v", cfg.URLs)
	}
	if cfg.URLs[0] != m.URL || cfg.URLs[1] != githubFallbackURL("9.9.9") {
		t.Fatalf("unexpected fallback URLs: %v", cfg.URLs)
	}
	if cfg.TopDir != "StartPro-Launcher-9.9.9" {
		t.Fatalf("unexpected top dir %q", cfg.TopDir)
	}
	badCases := []releaseManifest{
		{Version: "v1.2.3", URL: "https://x", SHA256: strings.Repeat("a", 64), Size: 4096},
		{Version: "9.9.9", URL: "ftp://x", SHA256: strings.Repeat("a", 64), Size: 4096},
		{Version: "9.9.9", URL: "https://x", SHA256: "short", Size: 4096},
		{Version: "9.9.9", URL: "https://x", SHA256: strings.Repeat("a", 64), Size: 0},
	}
	for i, bc := range badCases {
		if _, err := validateManifest(bc); err == nil {
			t.Fatalf("bad manifest case %d should fail: %+v", i, bc)
		}
	}
}

func testManifest(version string) releaseManifest {
	return releaseManifest{
		Version: version,
		URL:     "https://example.invalid/StartPro-Launcher-" + version + ".zip",
		SHA256:  strings.Repeat("a", 64),
		Size:    4096,
	}
}

func TestResolveTargetUsesNewerRawManifestWhenPagesStale(t *testing.T) {
	primarySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(manifestJSON(t, testManifest("1.5.106")))
	}))
	defer primarySrv.Close()
	fallbackSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(manifestJSON(t, testManifest("1.5.108")))
	}))
	defer fallbackSrv.Close()
	home := t.TempDir()
	cfg := testConfig(home, nil, nil)
	cfg.ManifestURL = primarySrv.URL
	cfg.ManifestFallbackURL = fallbackSrv.URL
	var out bytes.Buffer
	target := resolveTarget(cfg, &out)
	if target.Version != "1.5.108" {
		t.Fatalf("expected newer fallback manifest 1.5.108, got %q (%s)", target.Version, out.String())
	}
	if target.URLs[0] != "https://example.invalid/StartPro-Launcher-1.5.108.zip" {
		t.Fatalf("unexpected target urls: %v", target.URLs)
	}
	if !strings.Contains(out.String(), "备用 raw 清单") {
		t.Fatalf("expected fallback source note: %s", out.String())
	}
	cached, err := readCachedManifest(home)
	if err != nil || cached.Version != "1.5.108" {
		t.Fatalf("cache should store newest manifest, got %+v err=%v", cached, err)
	}
}

func TestResolveTargetFallsBackToRawWhenPagesUnavailable(t *testing.T) {
	primarySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "unavailable", http.StatusServiceUnavailable)
	}))
	defer primarySrv.Close()
	fallbackSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(manifestJSON(t, testManifest("1.5.107")))
	}))
	defer fallbackSrv.Close()
	cfg := testConfig(t.TempDir(), nil, nil)
	cfg.ManifestURL = primarySrv.URL
	cfg.ManifestFallbackURL = fallbackSrv.URL
	var out bytes.Buffer
	target := resolveTarget(cfg, &out)
	if target.Version != "1.5.107" || target.TopDir != "StartPro-Launcher-1.5.107" {
		t.Fatalf("expected raw fallback 1.5.107, got %+v (%s)", target, out.String())
	}
	if !strings.Contains(out.String(), "线上版本清单获取失败") || !strings.Contains(out.String(), "已使用备用 raw 清单") {
		t.Fatalf("expected failure + fallback note: %s", out.String())
	}
}

func TestResolveTargetDoesNotWaitLongForHangingPages(t *testing.T) {
	hangSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-time.After(5 * time.Second):
			http.Error(w, "late", http.StatusServiceUnavailable)
		}
	}))
	defer hangSrv.Close()
	fallbackSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(manifestJSON(t, testManifest("1.5.109")))
	}))
	defer fallbackSrv.Close()
	cfg := testConfig(t.TempDir(), nil, nil)
	cfg.ManifestURL = hangSrv.URL
	cfg.ManifestFallbackURL = fallbackSrv.URL
	var out bytes.Buffer
	start := time.Now()
	target := resolveTarget(cfg, &out)
	elapsed := time.Since(start)
	if target.Version != "1.5.109" {
		t.Fatalf("expected fallback 1.5.109, got %q (%s)", target.Version, out.String())
	}
	if elapsed > 3*time.Second {
		t.Fatalf("resolveTarget waited too long for hanging primary: %v", elapsed)
	}
}

func TestResolveTargetKeepsNewerCachedManifestWhenOnlineRollsBack(t *testing.T) {
	primarySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(manifestJSON(t, testManifest("1.5.106")))
	}))
	defer primarySrv.Close()
	fallbackSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusServiceUnavailable)
	}))
	defer fallbackSrv.Close()
	home := t.TempDir()
	writeCachedManifest(home, testManifest("1.5.110"))
	cfg := testConfig(home, nil, nil)
	cfg.ManifestURL = primarySrv.URL
	cfg.ManifestFallbackURL = fallbackSrv.URL
	var out bytes.Buffer
	target := resolveTarget(cfg, &out)
	if target.Version != "1.5.110" {
		t.Fatalf("expected cached newer 1.5.110, got %q (%s)", target.Version, out.String())
	}
	if !strings.Contains(out.String(), "上次缓存的较新清单") {
		t.Fatalf("expected cached newer note: %s", out.String())
	}
}

func timeNowForTest() time.Time { return time.Now() }

func makeBigPayload() []byte {
	size := int(segmentMinSize + 1<<20)
	b := make([]byte, size)
	for i := range b {
		b[i] = byte((i*31 + i>>8) & 0xff)
	}
	return b
}

func parseByteRange(h string, total int64) (int64, int64, bool) {
	if !strings.HasPrefix(h, "bytes=") {
		return 0, 0, false
	}
	parts := strings.SplitN(strings.TrimPrefix(h, "bytes="), "-", 2)
	if len(parts) != 2 {
		return 0, 0, false
	}
	start, err1 := strconv.ParseInt(parts[0], 10, 64)
	end, err2 := strconv.ParseInt(parts[1], 10, 64)
	if err1 != nil || err2 != nil || start < 0 || end < start || end >= total {
		return 0, 0, false
	}
	return start, end, true
}

func rangePayloadServer(payload []byte, hits *int32) *httptest.Server {
	total := int64(len(payload))
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if hits != nil {
			atomic.AddInt32(hits, 1)
		}
		rh := r.Header.Get("Range")
		if rh == "" {
			w.Header().Set("Content-Length", strconv.FormatInt(total, 10))
			_, _ = w.Write(payload)
			return
		}
		start, end, ok := parseByteRange(rh, total)
		if !ok {
			http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		w.Header().Set("Content-Range", "bytes "+strconv.FormatInt(start, 10)+"-"+strconv.FormatInt(end, 10)+"/"+strconv.FormatInt(total, 10))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[start : end+1])
	}))
}

func TestSegmentedDownloadAndChecksum(t *testing.T) {
	payload := makeBigPayload()
	var hits int32
	srv := rangePayloadServer(payload, &hits)
	defer srv.Close()
	cfg := testConfig(t.TempDir(), []string{srv.URL}, payload)
	cfg.Parallel = 4
	zipPath := filepath.Join(cfg.Home, "payload-test.zip")
	var out bytes.Buffer
	if err := downloadOnce(cfg, srv.URL, zipPath, &out); err != nil {
		t.Fatalf("segmented download failed: %v\n%s", err, out.String())
	}
	got, err := os.ReadFile(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("segmented download content mismatch")
	}
	if !strings.Contains(out.String(), "校验通过") || !strings.Contains(out.String(), "进度 100.0%") {
		t.Fatalf("expected checksum and 100%% progress in output: %s", out.String())
	}
	// 1 次探测 + 4 个分片，应为 5 个 Range 请求且没有整文件请求。
	if gotHits := atomic.LoadInt32(&hits); gotHits != 5 {
		t.Fatalf("range requests=%d, want 5", gotHits)
	}
	entries, _ := os.ReadDir(cfg.Home)
	for _, e := range entries {
		if strings.Contains(e.Name(), ".part") {
			t.Fatalf("part file left behind: %s", e.Name())
		}
	}
}

func TestSegmentedChecksumMismatchCleansParts(t *testing.T) {
	payload := makeBigPayload()
	srv := rangePayloadServer(payload, nil)
	defer srv.Close()
	cfg := testConfig(t.TempDir(), []string{srv.URL}, payload)
	cfg.Parallel = 4
	cfg.SHA256 = strings.Repeat("0", 64)
	zipPath := filepath.Join(cfg.Home, "payload-test.zip")
	var out bytes.Buffer
	err := downloadOnce(cfg, srv.URL, zipPath, &out)
	if err == nil || !strings.Contains(err.Error(), "SHA-256") {
		t.Fatalf("expected checksum error, got %v", err)
	}
	entries, _ := os.ReadDir(cfg.Home)
	for _, e := range entries {
		if strings.Contains(e.Name(), ".part") || strings.HasSuffix(e.Name(), ".zip") {
			t.Fatalf("leftover after segmented checksum failure: %s", e.Name())
		}
	}
}

func TestSegmentedFallsBackWhenRangeUnsupported(t *testing.T) {
	payload := makeBigPayload()
	var hits int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		// 故意忽略 Range，始终返回 200 整文件。
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		_, _ = w.Write(payload)
	}))
	defer srv.Close()
	cfg := testConfig(t.TempDir(), []string{srv.URL}, payload)
	cfg.Parallel = 4
	zipPath := filepath.Join(cfg.Home, "payload-test.zip")
	var out bytes.Buffer
	if err := downloadOnce(cfg, srv.URL, zipPath, &out); err != nil {
		t.Fatalf("fallback single download failed: %v\n%s", err, out.String())
	}
	got, err := os.ReadFile(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("fallback content mismatch")
	}
	if atomic.LoadInt32(&hits) < 2 {
		t.Fatalf("expected range probe + single GET, hits=%d", hits)
	}
}

func TestSegmentedErrorFallsBackToSingle(t *testing.T) {
	payload := makeBigPayload()
	total := int64(len(payload))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rh := r.Header.Get("Range")
		if rh == "" {
			w.Header().Set("Content-Length", strconv.FormatInt(total, 10))
			_, _ = w.Write(payload)
			return
		}
		if rh == "bytes=0-0" {
			w.Header().Set("Content-Range", "bytes 0-0/"+strconv.FormatInt(total, 10))
			w.Header().Set("Content-Length", "1")
			w.WriteHeader(http.StatusPartialContent)
			_, _ = w.Write(payload[:1])
			return
		}
		http.Error(w, "range blocked", http.StatusServiceUnavailable)
	}))
	defer srv.Close()
	cfg := testConfig(t.TempDir(), []string{srv.URL}, payload)
	cfg.Parallel = 4
	zipPath := filepath.Join(cfg.Home, "payload-test.zip")
	var out bytes.Buffer
	if err := downloadOnce(cfg, srv.URL, zipPath, &out); err != nil {
		t.Fatalf("fallback after segmented error failed: %v\n%s", err, out.String())
	}
	if !strings.Contains(out.String(), "分片下载失败") || !strings.Contains(out.String(), "改用单连接重试") {
		t.Fatalf("expected segmented fallback diagnostics: %s", out.String())
	}
	got, err := os.ReadFile(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("fallback content mismatch")
	}
	entries, _ := os.ReadDir(cfg.Home)
	for _, e := range entries {
		if strings.Contains(e.Name(), ".part") || e.Name() == lockName {
			t.Fatalf("leftover after fallback: %s", e.Name())
		}
	}
}

func TestSegmentedRetriesFailedPartWithoutFullFallback(t *testing.T) {
	payload := makeBigPayload()
	total := int64(len(payload))
	chunk := (total + 3) / 4
	failStart := 2 * chunk
	var hits, failHits, singleHits int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&hits, 1)
		rh := r.Header.Get("Range")
		if rh == "" {
			atomic.AddInt32(&singleHits, 1)
			http.Error(w, "should not fall back", http.StatusServiceUnavailable)
			return
		}
		start, end, ok := parseByteRange(rh, total)
		if !ok {
			http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		if rh != "bytes=0-0" && start == failStart {
			if atomic.AddInt32(&failHits, 1) == 1 {
				http.Error(w, "temporary shard failure", http.StatusServiceUnavailable)
				return
			}
		}
		w.Header().Set("Content-Range", "bytes "+strconv.FormatInt(start, 10)+"-"+strconv.FormatInt(end, 10)+"/"+strconv.FormatInt(total, 10))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[start : end+1])
	}))
	defer srv.Close()
	cfg := testConfig(t.TempDir(), []string{srv.URL}, payload)
	cfg.Parallel = 4
	zipPath := filepath.Join(cfg.Home, "payload-test.zip")
	var out bytes.Buffer
	if err := downloadOnce(cfg, srv.URL, zipPath, &out); err != nil {
		t.Fatalf("shard retry download failed: %v\n%s", err, out.String())
	}
	got, err := os.ReadFile(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("retry content mismatch")
	}
	if atomic.LoadInt32(&singleHits) != 0 {
		t.Fatalf("should retry failed shard without single fallback, singleHits=%d", singleHits)
	}
	if atomic.LoadInt32(&failHits) != 2 {
		t.Fatalf("failed shard should be attempted twice (1 fail + 1 success), got %d", failHits)
	}
	if strings.Contains(out.String(), "改用单连接") {
		t.Fatalf("unexpected single fallback: %s", out.String())
	}
	if gotHits := atomic.LoadInt32(&hits); gotHits != 6 {
		t.Fatalf("range requests=%d, want 6 (probe + 4 shards + 1 retry)", gotHits)
	}
}

func TestSegmentedResumesPartialPartsAcrossRuns(t *testing.T) {
	payload := makeBigPayload()
	total := int64(len(payload))
	chunk := (total + 3) / 4
	lastStart := 3 * chunk
	// 第一次运行：最后一个分片持续 503，单连接也失败，模拟下载中断。
	failSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rh := r.Header.Get("Range")
		if rh == "" {
			http.Error(w, "offline", http.StatusServiceUnavailable)
			return
		}
		start, end, ok := parseByteRange(rh, total)
		if !ok {
			http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		if rh != "bytes=0-0" && start >= lastStart {
			http.Error(w, "last shard blocked", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Range", "bytes "+strconv.FormatInt(start, 10)+"-"+strconv.FormatInt(end, 10)+"/"+strconv.FormatInt(total, 10))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[start : end+1])
	}))
	defer failSrv.Close()
	home := t.TempDir()
	cfg := testConfig(home, []string{failSrv.URL}, payload)
	cfg.Parallel = 4
	zipPath := filepath.Join(home, "payload-test.zip")
	var firstOut bytes.Buffer
	if err := downloadOnce(cfg, failSrv.URL, zipPath, &firstOut); err == nil {
		t.Fatalf("first run should fail while last shard blocked: %s", firstOut.String())
	}
	partDir := partsDirFor(cfg, 4)
	part0 := filepath.Join(partDir, "part0")
	st, err := os.Stat(part0)
	if err != nil {
		t.Fatalf("first completed shard should be kept for resume: %v", err)
	}
	if st.Size() != chunk {
		t.Fatalf("part0 size=%d, want %d", st.Size(), chunk)
	}
	// 模拟进程被杀时只写了一半的分片，第二次运行应从半截继续。
	truncated := chunk / 2
	if err := os.Truncate(part0, truncated); err != nil {
		t.Fatal(err)
	}
	var resumeStarts []int64
	var resumeMu sync.Mutex
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rh := r.Header.Get("Range")
		start, end, ok := parseByteRange(rh, total)
		if !ok {
			http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		if rh != "bytes=0-0" {
			resumeMu.Lock()
			resumeStarts = append(resumeStarts, start)
			resumeMu.Unlock()
		}
		w.Header().Set("Content-Range", "bytes "+strconv.FormatInt(start, 10)+"-"+strconv.FormatInt(end, 10)+"/"+strconv.FormatInt(total, 10))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[start : end+1])
	}))
	defer srv.Close()
	var out bytes.Buffer
	if err := downloadOnce(cfg, srv.URL, zipPath, &out); err != nil {
		t.Fatalf("resume download failed: %v\n%s", err, out.String())
	}
	got, err := os.ReadFile(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("resumed download content mismatch")
	}
	if len(resumeStarts) != 2 {
		t.Fatalf("expected only truncated shard and missing last shard to be requested, got %v", resumeStarts)
	}
	seen := map[int64]int{}
	for _, start := range resumeStarts {
		seen[start]++
	}
	if seen[truncated] != 1 || seen[lastStart] != 1 {
		t.Fatalf("unexpected resume offsets: %v", resumeStarts)
	}
	if seen[0] != 0 || seen[chunk] != 0 || seen[2*chunk] != 0 {
		t.Fatalf("completed shards should not be re-requested: %v", resumeStarts)
	}
	if _, err := os.Stat(partDir); !os.IsNotExist(err) {
		t.Fatalf("parts dir should be removed after success, err=%v", err)
	}
}

func TestSegmentedResetsPartWhenResumeIgnoresRange(t *testing.T) {
	payload := makeBigPayload()
	total := int64(len(payload))
	chunk := (total + 3) / 4
	home := t.TempDir()
	cfg := testConfig(home, nil, payload)
	cfg.Parallel = 4
	partDir := partsDirFor(cfg, 4)
	if err := os.MkdirAll(partDir, 0o755); err != nil {
		t.Fatal(err)
	}
	// 所有完整分片预先就绪，只让 part0 带半截残片触发续传。
	for i := 0; i < 4; i++ {
		start := int64(i) * chunk
		end := start + chunk
		if end > total {
			end = total
		}
		content := payload[start:end]
		if i == 0 {
			content = content[:chunk/2]
		}
		if err := os.WriteFile(filepath.Join(partDir, fmt.Sprintf("part%d", i)), content, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	var firstResume int32 = 1
	var starts []int64
	var mu sync.Mutex
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rh := r.Header.Get("Range")
		start, end, ok := parseByteRange(rh, total)
		if !ok {
			http.Error(w, "bad range", http.StatusRequestedRangeNotSatisfiable)
			return
		}
		if rh != "bytes=0-0" && start > 0 && atomic.CompareAndSwapInt32(&firstResume, 1, 0) {
			// 模拟服务端忽略 Range：返回 200 整文件，引导器应清残片后重试。
			w.Header().Set("Content-Length", strconv.FormatInt(total, 10))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
			return
		}
		if rh != "bytes=0-0" {
			mu.Lock()
			starts = append(starts, start)
			mu.Unlock()
		}
		w.Header().Set("Content-Range", "bytes "+strconv.FormatInt(start, 10)+"-"+strconv.FormatInt(end, 10)+"/"+strconv.FormatInt(total, 10))
		w.Header().Set("Content-Length", strconv.FormatInt(end-start+1, 10))
		w.WriteHeader(http.StatusPartialContent)
		_, _ = w.Write(payload[start : end+1])
	}))
	defer srv.Close()
	zipPath := filepath.Join(home, "payload-test.zip")
	var out bytes.Buffer
	if err := downloadOnce(cfg, srv.URL, zipPath, &out); err != nil {
		t.Fatalf("download after ignored range should recover: %v\n%s", err, out.String())
	}
	got, err := os.ReadFile(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatal("content mismatch after range reset")
	}
	mu.Lock()
	defer mu.Unlock()
	foundZero := false
	for _, start := range starts {
		if start == 0 {
			foundZero = true
		}
	}
	if !foundZero {
		t.Fatalf("expected retry from zero after ignored range, starts=%v", starts)
	}
}

func TestSegmentCountClamps(t *testing.T) {
	cfg := testConfig(t.TempDir(), nil, nil)
	cfg.Parallel = 1
	if got := segmentCount(cfg); got != 1 {
		t.Fatalf("parallel 1 => %d", got)
	}
	cfg.Parallel = defaultParallel
	if got := segmentCount(cfg); got != defaultParallel {
		t.Fatalf("default parallel => %d", got)
	}
	cfg.Parallel = 99
	if got := segmentCount(cfg); got != maxParallel {
		t.Fatalf("parallel 99 => %d", got)
	}
}

func TestContentRangeParsing(t *testing.T) {
	if !contentRangeMatches("bytes 100-199/105213925", 100, 199, 105213925) {
		t.Fatal("valid range should match")
	}
	if contentRangeMatches("bytes 100-200/105213925", 100, 199, 105213925) {
		t.Fatal("end mismatch should not match")
	}
	for _, bad := range []string{"", "bytes 100-199/*", "items 100-199/105213925", "bytes 0-0/0", "bytes x-y/10"} {
		if _, _, _, ok := parseContentRange(bad); ok {
			t.Fatalf("bad content-range should fail: %q", bad)
		}
	}
}

func TestCompareVersions(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"1.5.103", "1.5.104", -1},
		{"1.5.104", "1.5.103", 1},
		{"1.5.104", "1.5.104", 0},
		{"1.5.9", "1.5.10", -1},
		{"1.5", "1.5.0", 0},
		{"1.5.104", "1.6", -1},
	}
	for _, c := range cases {
		got, ok := compareVersions(c.a, c.b)
		if !ok || got != c.want {
			t.Fatalf("compareVersions(%q,%q)=%d,%v want %d", c.a, c.b, got, ok, c.want)
		}
	}
	if _, ok := compareVersions("test", "1.5.104"); ok {
		t.Fatal("non-numeric version should not compare")
	}
}

func TestStaleLockDetectsDeadProcessAndEmptyLock(t *testing.T) {
	home := t.TempDir()
	dead := filepath.Join(home, "dead.lock")
	if err := os.WriteFile(dead, []byte("99999999"), 0o644); err != nil {
		t.Fatal(err)
	}
	if !staleLock(dead) {
		t.Fatal("dead PID lock should be stale immediately")
	}
	alive := filepath.Join(home, "alive.lock")
	if err := os.WriteFile(alive, []byte(strconv.Itoa(os.Getpid())), 0o644); err != nil {
		t.Fatal(err)
	}
	if staleLock(alive) {
		t.Fatal("current process lock must not be stale")
	}
	old := timeNowForTest().Add(-lockStaleAfter - time.Minute)
	_ = os.Chtimes(alive, old, old)
	if !staleLock(alive) {
		t.Fatal("lock older than lockStaleAfter should be reclaimed")
	}
	empty := filepath.Join(home, "empty.lock")
	if err := os.WriteFile(empty, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if staleLock(empty) {
		t.Fatal("fresh empty lock should be kept during write window")
	}
	oldEmpty := timeNowForTest().Add(-6 * time.Second)
	_ = os.Chtimes(empty, oldEmpty, oldEmpty)
	if !staleLock(empty) {
		t.Fatal("empty lock older than 5s should be stale")
	}
}

func TestAcquireLockReplacesDeadProcessLock(t *testing.T) {
	home := t.TempDir()
	lockPath := filepath.Join(home, lockName)
	if err := os.WriteFile(lockPath, []byte("99999999"), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg := testConfig(home, nil, nil)
	var out bytes.Buffer
	start := time.Now()
	release, err := acquireLock(cfg, &out)
	if err != nil {
		t.Fatalf("acquireLock should reclaim dead lock: %v", err)
	}
	if elapsed := time.Since(start); elapsed > 2*time.Second {
		t.Fatalf("reclaiming dead lock waited too long: %v", elapsed)
	}
	if got := readLockPID(lockPath); got != os.Getpid() {
		t.Fatalf("lock PID=%d, want %d", got, os.Getpid())
	}
	release()
	if _, err := os.Stat(lockPath); !os.IsNotExist(err) {
		t.Fatalf("lock should be removed after release: %v", err)
	}
}

func TestCleanupOldVersions(t *testing.T) {
	home := t.TempDir()
	oldTime := timeNowForTest().Add(-3 * time.Hour)
	mkdir := func(name string) string {
		p := filepath.Join(home, name)
		if err := os.MkdirAll(p, 0o755); err != nil {
			t.Fatal(err)
		}
		return p
	}
	mkdir("app-1.5.101")
	mkdir("app-1.5.102")
	mkdir("app-1.5.104") // 当前目标
	mkdir("app-1.5.105") // 比目标更新，必须保留
	staleTmp := mkdir("app-1.5.102.tmp-111")
	mkdir("app-1.5.104.tmp-222")
	staleParts := mkdir("payload-123456789abc-123-4.parts")
	mkdir("payload-fresh.parts")
	mkdir("notes")
	staleZip := filepath.Join(home, "payload-1.5.101-1.zip")
	stalePart := filepath.Join(home, "payload-1.5.101-1.zip.part0")
	freshZip := filepath.Join(home, "payload-1.5.105-2.zip")
	for _, p := range []string{staleZip, stalePart, freshZip} {
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	_ = os.Chtimes(staleTmp, oldTime, oldTime)
	_ = os.Chtimes(staleZip, oldTime, oldTime)
	_ = os.Chtimes(stalePart, oldTime, oldTime)
	_ = os.Chtimes(staleParts, oldTime, oldTime)
	var out bytes.Buffer
	cleanupOldVersions(home, "1.5.104", &out)
	for _, keep := range []string{"app-1.5.104", "app-1.5.105", "app-1.5.104.tmp-222", "notes", "payload-1.5.105-2.zip", "payload-fresh.parts"} {
		if _, err := os.Stat(filepath.Join(home, keep)); err != nil {
			t.Fatalf("%s should be kept: %v", keep, err)
		}
	}
	for _, gone := range []string{"app-1.5.101", "app-1.5.102", "app-1.5.102.tmp-111", "payload-1.5.101-1.zip", "payload-1.5.101-1.zip.part0", "payload-123456789abc-123-4.parts"} {
		if _, err := os.Stat(filepath.Join(home, gone)); !os.IsNotExist(err) {
			t.Fatalf("%s should be removed, err=%v", gone, err)
		}
	}
	if !strings.Contains(out.String(), "app-1.5.102") || !strings.Contains(out.String(), "已清理旧缓存") {
		t.Fatalf("expected cleanup report: %s", out.String())
	}
}

func TestEnsureInstalledCleansOldVersionAfterUpgrade(t *testing.T) {
	payload := buildZip(t, map[string]string{
		"StartPro-Launcher-1.5.104/StartPro Launcher.exe": "fake-exe",
		"StartPro-Launcher-1.5.104/resources/app.asar":    "fake-asar",
	})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		_, _ = w.Write(payload)
	}))
	defer srv.Close()
	home := t.TempDir()
	oldDir := filepath.Join(home, "app-1.5.103")
	if err := os.MkdirAll(oldDir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(oldDir, "StartPro Launcher.exe"), []byte("old"), 0o644)
	cfg := testConfig(home, []string{srv.URL}, payload)
	cfg.Version = "1.5.104"
	cfg.TopDir = "StartPro-Launcher-1.5.104"
	var out bytes.Buffer
	dir, err := ensureInstalled(cfg, &out)
	if err != nil {
		t.Fatalf("upgrade install failed: %v\n%s", err, out.String())
	}
	if dir != filepath.Join(home, "app-1.5.104") {
		t.Fatalf("unexpected dir %q", dir)
	}
	if _, err := os.Stat(oldDir); !os.IsNotExist(err) {
		t.Fatalf("old version dir should be removed, err=%v", err)
	}
	if !strings.Contains(out.String(), "已清理旧缓存：app-1.5.103") {
		t.Fatalf("expected cleanup note: %s", out.String())
	}
}

func TestWritableDir(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "nested", "home")
	if !writableDir(dir) {
		t.Fatal("nested temp dir should be writable")
	}
	blocker := filepath.Join(t.TempDir(), "not-a-dir")
	if err := os.WriteFile(blocker, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if writableDir(blocker) {
		t.Fatal("file path must not be reported as writable dir")
	}
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 0 {
		t.Fatalf("write probe should be removed, entries=%d err=%v", len(entries), err)
	}
}

func TestDesktopShortcutScriptQuotesApostrophes(t *testing.T) {
	target := `D:\StartPro Bootstrap\StartProBootstrap.exe`
	icon := `D:\StartPro Bootstrap\app-1.5.108\StartPro Launcher.exe`
	work := `D:\StartPro Bootstrap`
	marker := `D:\O'Brien\shortcut.txt`
	script := desktopShortcutScript(target, icon, work, marker)
	if !strings.Contains(script, "$lnk.TargetPath = 'D:\\StartPro Bootstrap\\StartProBootstrap.exe'") {
		t.Fatalf("target missing in script:\n%s", script)
	}
	if !strings.Contains(script, "$lnk.WorkingDirectory = 'D:\\StartPro Bootstrap'") {
		t.Fatalf("workdir missing in script:\n%s", script)
	}
	if !strings.Contains(script, "$lnk.IconLocation = 'D:\\StartPro Bootstrap\\app-1.5.108\\StartPro Launcher.exe,0'") {
		t.Fatalf("icon location missing in script:\n%s", script)
	}
	if !strings.Contains(script, "'D:\\O''Brien\\shortcut.txt'") {
		t.Fatalf("apostrophe not escaped for PowerShell:\n%s", script)
	}
	if !strings.Contains(script, "GetFolderPath('Desktop')") || !strings.Contains(script, "WriteAllLines") {
		t.Fatalf("desktop resolution/marker write missing:\n%s", script)
	}
	if !strings.Contains(script, "@('D:\\StartPro Bootstrap\\StartProBootstrap.exe', $path, 'D:\\StartPro Bootstrap\\app-1.5.108\\StartPro Launcher.exe')") {
		t.Fatalf("marker should record target, lnk and icon for later validation:\n%s", script)
	}
}

func TestPowerShellScriptHasUTF8BOM(t *testing.T) {
	script := desktopShortcutScript(
		`C:\Users\城城\AppData\Local\StartPro Bootstrap\StartProBootstrap.exe`,
		`C:\Users\城城\AppData\Local\StartPro Bootstrap\app-1.5.115\StartPro Launcher.exe`,
		`C:\Users\城城\AppData\Local\StartPro Bootstrap`,
		`C:\Users\城城\AppData\Local\StartPro Bootstrap\shortcut.txt`,
	)
	b := powershellScriptBytes(script)
	if !bytes.HasPrefix(b, []byte{0xEF, 0xBB, 0xBF}) {
		t.Fatalf("PowerShell script must start with UTF-8 BOM so Windows PowerShell 5.1 parses non-ASCII paths: % x", b[:min(len(b), 8)])
	}
	if string(b[3:]) != script || !strings.Contains(script, "城城") {
		t.Fatalf("BOM must be prepended without changing script content")
	}
}

func TestPowerShellResolution(t *testing.T) {
	if got := systemRootFromEnv(func(string) string { return "" }); got != `C:\Windows` {
		t.Fatalf("empty root=%q", got)
	}
	if got := systemRootFromEnv(func(k string) string {
		if k == "WINDIR" {
			return `E:\WinNT\`
		}
		return ""
	}); got != `E:\WinNT` {
		t.Fatalf("windir root=%q", got)
	}
	cands := powerShellCandidates(`D:\Win`)
	if len(cands) != 2 || cands[0] != `D:\Win\System32\WindowsPowerShell\v1.0\powershell.exe` || cands[1] != `D:\Win\Sysnative\WindowsPowerShell\v1.0\powershell.exe` {
		t.Fatalf("unexpected candidates: %#v", cands)
	}
	calledLook := false
	got := findPowerShellWith(`D:\Win`, func(p string) bool { return p == cands[1] }, func(string) (string, error) {
		calledLook = true
		return `looked.exe`, nil
	})
	if got != cands[1] || calledLook {
		t.Fatalf("expected existing second candidate, got=%q calledLook=%v", got, calledLook)
	}
	got = findPowerShellWith(`D:\Win`, func(string) bool { return false }, func(name string) (string, error) {
		if name != "powershell.exe" {
			t.Fatalf("unexpected lookup name %q", name)
		}
		return `C:\Custom\powershell.exe`, nil
	})
	if got != `C:\Custom\powershell.exe` {
		t.Fatalf("lookPath fallback=%q", got)
	}
	got = findPowerShellWith(`D:\Win`, func(string) bool { return false }, func(string) (string, error) { return "", errors.New("not found") })
	if got != "powershell.exe" {
		t.Fatalf("final fallback=%q", got)
	}
}

func TestShortcutAlreadyValid(t *testing.T) {
	dir := t.TempDir()
	lnk := filepath.Join(dir, "StartPro Launcher.lnk")
	target := filepath.Join(dir, "StartProBootstrap.exe")
	iconDir := filepath.Join(dir, "app-1.5.115")
	if err := os.MkdirAll(iconDir, 0o755); err != nil {
		t.Fatal(err)
	}
	icon := filepath.Join(iconDir, "StartPro Launcher.exe")
	marker := filepath.Join(dir, "shortcut.txt")
	_ = os.WriteFile(lnk, []byte("lnk"), 0o644)
	_ = os.WriteFile(icon, []byte("exe"), 0o644)
	_ = os.WriteFile(marker, []byte(target+"\r\n"+lnk+"\r\n"+icon+"\r\n"), 0o644)
	if !shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("matching target, existing lnk and current icon should be valid")
	}
	if !shortcutAlreadyValid(marker, strings.ToUpper(target), icon) {
		t.Fatal("target path should compare case-insensitively")
	}
	_ = os.WriteFile(marker, []byte(target+"\n"+lnk+"\n"+strings.ToUpper(icon)+"\n"), 0o644)
	if !shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("recorded icon path should compare case-insensitively")
	}
	_ = os.WriteFile(marker, []byte(target+"\r\n"+lnk+"\r\n"+icon+"\r\n"), 0o644)
	if shortcutAlreadyValid(marker, filepath.Join(dir, "Other.exe"), icon) {
		t.Fatal("different target must be invalid")
	}
	oldIconDir := filepath.Join(dir, "app-1.5.113")
	if err := os.MkdirAll(oldIconDir, 0o755); err != nil {
		t.Fatal(err)
	}
	oldIcon := filepath.Join(oldIconDir, "StartPro Launcher.exe")
	_ = os.WriteFile(oldIcon, []byte("old-exe"), 0o644)
	if shortcutAlreadyValid(marker, target, oldIcon) {
		t.Fatal("icon from previous app version must invalidate the cached shortcut")
	}
	// 升级流程：旧快捷方式 marker 指向 app-1.5.113，清理旧缓存并写入新 marker 后应判定有效。
	_ = os.WriteFile(marker, []byte(target+"\r\n"+lnk+"\r\n"+oldIcon+"\r\n"), 0o644)
	if shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("marker recorded with old version icon must trigger shortcut rebuild")
	}
	_ = os.RemoveAll(oldIconDir)
	_ = os.WriteFile(marker, []byte(target+"\n"+lnk+"\n"+icon+"\n"), 0o644)
	if !shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("rebuilt marker with new version icon should be valid")
	}
	_ = os.Remove(lnk)
	if shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("missing lnk must be invalid")
	}
	_ = os.WriteFile(lnk, []byte("lnk"), 0o644)
	_ = os.Remove(icon)
	if shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("missing icon file must be invalid")
	}
	_ = os.WriteFile(icon, []byte("exe"), 0o644)
	// 0.2.9 及更早版本只写目标与 lnk 两行，升级到 0.2.11 后必须重写一次以补上图标路径。
	_ = os.WriteFile(marker, []byte(target+"\r\n"+lnk+"\r\n"), 0o644)
	if shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("legacy two-line marker without icon must be invalid")
	}
	_ = os.WriteFile(marker, []byte(target+"\n"), 0o644)
	if shortcutAlreadyValid(marker, target, icon) {
		t.Fatal("marker without lnk/icon lines must be invalid")
	}
}

func TestResolveHomeExplicitAndFallback(t *testing.T) {
	t.Setenv("SPL_BOOTSTRAP_HOME", "")
	flagDir := filepath.Join(t.TempDir(), "custom")
	got, err := resolveHome(flagDir)
	if err != nil || got != flagDir {
		t.Fatalf("flag dir: got=%q err=%v", got, err)
	}
	envDir := filepath.Join(t.TempDir(), "envhome")
	t.Setenv("SPL_BOOTSTRAP_HOME", envDir)
	got, err = resolveHome("")
	if err != nil || got != envDir {
		t.Fatalf("env dir: got=%q err=%v", got, err)
	}
	t.Setenv("SPL_BOOTSTRAP_HOME", "")
	cacheRoot := filepath.Join(t.TempDir(), "xdg-cache")
	t.Setenv("XDG_CACHE_HOME", cacheRoot)
	got, err = resolveHome("")
	if err != nil {
		t.Fatalf("fallback home: %v", err)
	}
	want := filepath.Join(cacheRoot, "StartPro Bootstrap")
	if got != want {
		t.Fatalf("fallback home=%q want=%q", got, want)
	}
}
