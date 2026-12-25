package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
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
