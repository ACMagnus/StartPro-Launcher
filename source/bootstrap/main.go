// StartPro Launcher 轻量引导器：单个小体积 EXE，首次运行按线上版本清单下载运行时压缩包，
// 校验 SHA-256 后解压缓存；之后直接启动本地缓存，后续版本更新无需重新下载整个启动器。
// 仅依赖 Go 标准库。
package main

import (
	"archive/zip"
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	bootstrapVersion  = "0.2.12"
	defaultParallel   = 8
	maxParallel       = 16
	segmentMinSize    = int64(8 * 1024 * 1024)
	segmentAttempts   = 3
	segmentRetryDelay = 200 * time.Millisecond
	tempStaleAfter    = time.Hour
	payloadStaleAfter = 2 * time.Hour
	// 以下为内置回退版本：线上版本清单不可达时使用，保证离线缓存可启动、已知版本可下载。
	launcherVersion = "1.5.115"
	payloadSize     = int64(105238246)
	payloadSHA256   = "b9905330d01d0a85ac3b01f4dd1a44c11b7e89ad1cf1137a083f09c2b473c1bb"
	payloadTopDir   = "StartPro-Launcher-1.5.115"
	appExeName      = "StartPro Launcher.exe"
	appAsarPath     = "resources/app.asar"
	markerName      = ".startpro-ready"
	lockName        = ".download.lock"
	manifestName    = "last-manifest.json"
	lockStaleAfter  = 30 * time.Minute
	lockWaitLimit   = 15 * time.Minute
	manifestTimeout = 10 * time.Second
	manifestGrace   = 1500 * time.Millisecond
	manifestMaxSize = 64 * 1024
	versionPrefix   = "StartPro-Launcher-"
)

var (
	manifestURL         = "https://acmagnus.github.io/StartPro-Launcher/update.json"
	manifestFallbackURL = "https://raw.githubusercontent.com/ACMagnus/StartPro-Launcher/main/update.json"
	payloadURLs         = []string{
		"https://aka.doubaocdn.com/s/XT8WXefgZW",
		"https://github.com/ACMagnus/StartPro-Launcher/releases/download/v1.5.115/StartPro-Launcher-1.5.115.zip",
	}
)

type releaseManifest struct {
	Version string `json:"version"`
	URL     string `json:"url"`
	SHA256  string `json:"sha256"`
	Size    int64  `json:"size"`
}

type config struct {
	Home                string
	URLs                []string
	Size                int64
	SHA256              string
	TopDir              string
	Version             string
	ExeName             string
	AsarPath            string
	ManifestURL         string
	ManifestFallbackURL string
	Client              *http.Client
	Parallel            int
	NoExtract           bool
}

func defaultConfig() config {
	dialer := &net.Dialer{Timeout: 15 * time.Second, KeepAlive: 30 * time.Second}
	return config{
		ManifestURL:         manifestURL,
		ManifestFallbackURL: manifestFallbackURL,
		URLs:                append([]string(nil), payloadURLs...),
		Size:                payloadSize,
		SHA256:              payloadSHA256,
		TopDir:              payloadTopDir,
		Version:             launcherVersion,
		ExeName:             appExeName,
		AsarPath:            appAsarPath,
		Parallel:            defaultParallel,
		Client: &http.Client{
			Transport: &http.Transport{
				Proxy:                 http.ProxyFromEnvironment,
				DialContext:           dialer.DialContext,
				MaxIdleConns:          16,
				MaxIdleConnsPerHost:   8,
				TLSHandshakeTimeout:   15 * time.Second,
				ResponseHeaderTimeout: 30 * time.Second,
				IdleConnTimeout:       30 * time.Second,
			},
		},
	}
}

func resolveHome(flagDir string) (string, error) {
	if flagDir != "" {
		return filepath.Abs(flagDir)
	}
	if env := strings.TrimSpace(os.Getenv("SPL_BOOTSTRAP_HOME")); env != "" {
		return filepath.Abs(env)
	}
	return defaultHome()
}

// writableDir 确认目录可创建且可写；Windows 默认缓存盘选择用它判断 D 盘是否可用。
func writableDir(dir string) bool {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return false
	}
	f, err := os.CreateTemp(dir, ".write-test-*")
	if err != nil {
		return false
	}
	name := f.Name()
	_ = f.Close()
	_ = os.Remove(name)
	return true
}

func psQuote(v string) string {
	return "'" + strings.ReplaceAll(v, "'", "''") + "'"
}

// systemRootFromEnv 读取 Windows 系统目录，缺省回退到 C:\Windows。
func systemRootFromEnv(getenv func(string) string) string {
	root := strings.TrimSpace(getenv("SystemRoot"))
	if root == "" {
		root = strings.TrimSpace(getenv("WINDIR"))
	}
	if root == "" {
		root = `C:\Windows`
	}
	return strings.TrimRight(root, "\\/")
}

// powerShellCandidates 返回 Windows PowerShell 的系统绝对路径候选（优先 64 位 System32，
// 32 位进程在 64 位系统上回退 Sysnative），避免依赖被精简的 PATH。
func powerShellCandidates(root string) []string {
	root = strings.TrimRight(strings.TrimSpace(root), "\\/")
	if root == "" {
		root = `C:\Windows`
	}
	return []string{
		root + `\System32\WindowsPowerShell\v1.0\powershell.exe`,
		root + `\Sysnative\WindowsPowerShell\v1.0\powershell.exe`,
	}
}

func findPowerShellWith(root string, isFile func(string) bool, lookPath func(string) (string, error)) string {
	for _, p := range powerShellCandidates(root) {
		if isFile(p) {
			return p
		}
	}
	if p, err := lookPath("powershell.exe"); err == nil && strings.TrimSpace(p) != "" {
		return p
	}
	return "powershell.exe"
}

// findPowerShell 优先使用绝对路径定位 PowerShell，PATH 不含 System32 时也能创建桌面快捷方式。
func findPowerShell() string {
	return findPowerShellWith(systemRootFromEnv(os.Getenv), func(p string) bool {
		st, err := os.Stat(p)
		return err == nil && !st.IsDir()
	}, exec.LookPath)
}

// desktopShortcutScript 生成创建/修复桌面快捷方式的 PowerShell 脚本；结果写入 marker（目标路径、lnk 路径、图标路径三行）。
func desktopShortcutScript(target, icon, work, marker string) string {
	return fmt.Sprintf(`$ErrorActionPreference = 'Stop'
$desktop = [Environment]::GetFolderPath('Desktop')
if ([string]::IsNullOrWhiteSpace($desktop)) { $desktop = Join-Path $env:USERPROFILE 'Desktop' }
New-Item -ItemType Directory -Force -Path $desktop | Out-Null
foreach ($name in @('Pro Start.lnk', 'StartPro.lnk')) {
  $old = Join-Path $desktop $name
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force }
}
$path = Join-Path $desktop 'StartPro Launcher.lnk'
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($path)
$lnk.TargetPath = %s
$lnk.WorkingDirectory = %s
$lnk.Description = 'StartPro Launcher (SPL) - Minecraft Launcher'
$lnk.IconLocation = %s
$lnk.WindowStyle = 1
$lnk.Save()
[IO.File]::WriteAllLines(%s, @(%s, $path, %s), (New-Object Text.UTF8Encoding($false)))
`, psQuote(target), psQuote(work), psQuote(icon+",0"), psQuote(marker), psQuote(target), psQuote(icon))
}

// powershellScriptBytes 给脚本加上 UTF-8 BOM，确保 Windows PowerShell 5.1 按 UTF-8 解析含中文用户名/路径的脚本。
func powershellScriptBytes(script string) []byte {
	out := make([]byte, 0, len(script)+3)
	out = append(out, 0xEF, 0xBB, 0xBF)
	out = append(out, script...)
	return out
}

// shortcutAlreadyValid 通过上次脚本写入的 marker 快速判断快捷方式是否仍指向当前目标与当前版本的图标，且 lnk 存在，
// 避免每次启动都拉起 PowerShell；应用升级到新目录后旧图标路径会随旧版本缓存一起被清理，必须触发重建。
func shortcutAlreadyValid(markerPath, target, icon string) bool {
	data, err := os.ReadFile(markerPath)
	if err != nil {
		return false
	}
	lines := strings.Split(strings.TrimSpace(string(data)), "\n")
	if len(lines) < 3 {
		return false
	}
	gotTarget := strings.TrimSpace(lines[0])
	lnk := strings.TrimSpace(lines[1])
	gotIcon := strings.TrimSpace(lines[2])
	if !strings.EqualFold(filepath.Clean(gotTarget), filepath.Clean(target)) || lnk == "" || gotIcon == "" {
		return false
	}
	if !strings.EqualFold(filepath.Clean(gotIcon), filepath.Clean(icon)) {
		return false
	}
	for _, p := range []string{lnk, icon} {
		st, err := os.Stat(p)
		if err != nil || st.IsDir() {
			return false
		}
	}
	return true
}

func appDir(cfg config) string {
	return filepath.Join(cfg.Home, "app-"+cfg.Version)
}

func isInstalled(cfg config) bool {
	dir := appDir(cfg)
	if st, err := os.Stat(filepath.Join(dir, cfg.ExeName)); err != nil || st.IsDir() || st.Size() == 0 {
		return false
	}
	if st, err := os.Stat(filepath.Join(dir, cfg.AsarPath)); err != nil || st.IsDir() || st.Size() == 0 {
		return false
	}
	marker, err := os.ReadFile(filepath.Join(dir, markerName))
	if err != nil {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(string(marker)), cfg.SHA256)
}

func isValidVersion(v string) bool {
	if v == "" || len(v) > 32 {
		return false
	}
	parts := strings.Split(v, ".")
	if len(parts) < 2 || len(parts) > 3 {
		return false
	}
	for _, p := range parts {
		if p == "" || len(p) > 6 {
			return false
		}
		for _, r := range p {
			if r < '0' || r > '9' {
				return false
			}
		}
	}
	return true
}

func isValidSHA(v string) bool {
	if len(v) != 64 {
		return false
	}
	_, err := hex.DecodeString(v)
	return err == nil
}

func validateManifest(m releaseManifest) (releaseManifest, error) {
	m.Version = strings.TrimSpace(m.Version)
	m.URL = strings.TrimSpace(m.URL)
	m.SHA256 = strings.ToLower(strings.TrimSpace(m.SHA256))
	if !isValidVersion(m.Version) {
		return m, fmt.Errorf("版本号非法：%q", m.Version)
	}
	if !strings.HasPrefix(m.URL, "https://") && !strings.HasPrefix(m.URL, "http://") {
		return m, fmt.Errorf("下载地址非法：%q", m.URL)
	}
	if !isValidSHA(m.SHA256) {
		return m, fmt.Errorf("SHA-256 非法：%q", m.SHA256)
	}
	if m.Size < 1 || m.Size > 2*1024*1024*1024 {
		return m, fmt.Errorf("文件大小非法：%d", m.Size)
	}
	return m, nil
}

func githubFallbackURL(version string) string {
	return fmt.Sprintf("https://github.com/ACMagnus/StartPro-Launcher/releases/download/v%s/StartPro-Launcher-%s.zip", version, version)
}

func manifestToConfig(base config, m releaseManifest) config {
	out := base
	out.Version = m.Version
	out.SHA256 = m.SHA256
	out.Size = m.Size
	out.TopDir = versionPrefix + m.Version
	out.URLs = []string{m.URL}
	gh := githubFallbackURL(m.Version)
	if !strings.EqualFold(gh, m.URL) {
		out.URLs = append(out.URLs, gh)
	}
	// 线上版本恰好与内置版本一致时，额外保留内置镜像作为兜底。
	if m.Version == launcherVersion && strings.EqualFold(m.SHA256, payloadSHA256) && m.Size == payloadSize {
		for _, u := range payloadURLs {
			dup := false
			for _, existing := range out.URLs {
				if existing == u {
					dup = true
					break
				}
			}
			if !dup {
				out.URLs = append(out.URLs, u)
			}
		}
	}
	return out
}

func fetchManifest(cfg config, url string) (releaseManifest, error) {
	return fetchManifestContext(context.Background(), cfg, url)
}

func fetchManifestContext(parent context.Context, cfg config, url string) (releaseManifest, error) {
	if cfg.Client == nil {
		cfg.Client = &http.Client{}
	}
	ctx, cancel := context.WithTimeout(parent, manifestTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return releaseManifest{}, err
	}
	req.Header.Set("User-Agent", "StartPro-Bootstrap/"+bootstrapVersion)
	req.Header.Set("Accept", "application/json")
	resp, err := cfg.Client.Do(req)
	if err != nil {
		return releaseManifest{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return releaseManifest{}, fmt.Errorf("HTTP %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, manifestMaxSize+1))
	if err != nil {
		return releaseManifest{}, err
	}
	if len(body) > manifestMaxSize {
		return releaseManifest{}, errors.New("版本清单超过大小限制")
	}
	var m releaseManifest
	if err := json.Unmarshal(body, &m); err != nil {
		return releaseManifest{}, fmt.Errorf("版本清单 JSON 无法解析：%w", err)
	}
	return validateManifest(m)
}

func readCachedManifest(home string) (releaseManifest, error) {
	b, err := os.ReadFile(filepath.Join(home, manifestName))
	if err != nil {
		return releaseManifest{}, err
	}
	var m releaseManifest
	if err := json.Unmarshal(b, &m); err != nil {
		return releaseManifest{}, err
	}
	return validateManifest(m)
}

func writeCachedManifest(home string, m releaseManifest) {
	if home == "" {
		return
	}
	b, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return
	}
	tmp := filepath.Join(home, manifestName+".tmp-"+strconv.Itoa(os.Getpid()))
	if err := os.WriteFile(tmp, append(b, '\n'), 0o644); err != nil {
		return
	}
	if err := os.Rename(tmp, filepath.Join(home, manifestName)); err != nil {
		_ = os.Remove(tmp)
	}
}

func parseVersion(v string) ([3]int, bool) {
	var out [3]int
	if !isValidVersion(v) {
		return out, false
	}
	for i, part := range strings.Split(v, ".") {
		n, err := strconv.Atoi(part)
		if err != nil {
			return out, false
		}
		out[i] = n
	}
	return out, true
}

// compareVersions 返回 -1/0/1 表示 a 小于/等于/大于 b。
func compareVersions(a, b string) (int, bool) {
	av, ok := parseVersion(a)
	if !ok {
		return 0, false
	}
	bv, ok := parseVersion(b)
	if !ok {
		return 0, false
	}
	for i := 0; i < 3; i++ {
		if av[i] < bv[i] {
			return -1, true
		}
		if av[i] > bv[i] {
			return 1, true
		}
	}
	return 0, true
}

// cleanupOldVersions 在目标版本就绪后回收旧版本缓存、残留解压目录与残留压缩包。
// 只删除版本号低于当前目标的 app-<版本>，不会碰比目标更新的缓存，也不会删除尚在有效期内的临时文件。
func cleanupOldVersions(home, keepVersion string, out io.Writer) {
	if out == nil {
		out = io.Discard
	}
	if home == "" {
		return
	}
	entries, err := os.ReadDir(home)
	if err != nil {
		return
	}
	now := time.Now()
	var removed, failed []string
	for _, e := range entries {
		name := e.Name()
		full := filepath.Join(home, name)
		info, infoErr := e.Info()
		if e.IsDir() {
			if strings.HasPrefix(name, "payload-") && strings.HasSuffix(name, ".parts") {
				if infoErr == nil && now.Sub(info.ModTime()) > payloadStaleAfter {
					if err := os.RemoveAll(full); err != nil {
						failed = append(failed, name)
					} else {
						removed = append(removed, name)
					}
				}
				continue
			}
			if !strings.HasPrefix(name, "app-") {
				continue
			}
			ver := strings.TrimPrefix(name, "app-")
			if strings.Contains(ver, ".tmp-") {
				if infoErr == nil && now.Sub(info.ModTime()) > tempStaleAfter {
					if err := os.RemoveAll(full); err != nil {
						failed = append(failed, name)
					} else {
						removed = append(removed, name)
					}
				}
				continue
			}
			if ver == keepVersion {
				continue
			}
			if cmp, ok := compareVersions(ver, keepVersion); ok && cmp < 0 {
				if err := os.RemoveAll(full); err != nil {
					failed = append(failed, name)
				} else {
					removed = append(removed, name)
				}
			}
			continue
		}
		if strings.HasPrefix(name, "payload-") && (strings.HasSuffix(name, ".zip") || strings.Contains(name, ".zip.part")) {
			if infoErr == nil && now.Sub(info.ModTime()) > payloadStaleAfter {
				if err := os.Remove(full); err != nil {
					failed = append(failed, name)
				} else {
					removed = append(removed, name)
				}
			}
		}
	}
	if len(removed) > 0 {
		fmt.Fprintf(out, "已清理旧缓存：%s\n", strings.Join(removed, "、"))
	}
	if len(failed) > 0 {
		fmt.Fprintf(out, "部分旧缓存未能清理（可能正被占用）：%s\n", strings.Join(failed, "、"))
	}
}

// resolveTarget 并行读取线上版本清单与 raw 备用清单，优先采用版本较新的有效结果。
// 两个来源都失败时依次回退到上次成功缓存的清单与内置版本。
func resolveTarget(cfg config, out io.Writer) config {
	if out == nil {
		out = io.Discard
	}
	type source struct {
		name string
		url  string
	}
	var sources []source
	if cfg.ManifestURL != "" {
		sources = append(sources, source{"线上清单", cfg.ManifestURL})
	}
	if cfg.ManifestFallbackURL != "" && cfg.ManifestFallbackURL != cfg.ManifestURL {
		sources = append(sources, source{"备用 raw 清单", cfg.ManifestFallbackURL})
	}
	if len(sources) == 0 {
		return cfg
	}
	if len(sources) == 1 {
		m, err := fetchManifest(cfg, sources[0].url)
		if err == nil {
			return useManifest(cfg, m, sources[0].name, out)
		}
		fmt.Fprintf(out, "线上版本清单获取失败：%v\n", err)
	} else {
		resultCh := make(chan struct {
			idx int
			m   releaseManifest
			err error
		}, len(sources))
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		for i, src := range sources {
			go func(i int, u string) {
				m, err := fetchManifestContext(ctx, cfg, u)
				resultCh <- struct {
					idx int
					m   releaseManifest
					err error
				}{i, m, err}
			}(i, src.url)
		}
		var best releaseManifest
		bestIdx := -1
		errs := make([]error, len(sources))
		done := 0
		var graceTimer *time.Timer
		var grace <-chan time.Time
		for done < len(sources) {
			select {
			case r := <-resultCh:
				done++
				errs[r.idx] = r.err
				if r.err == nil {
					if bestIdx == -1 {
						best, bestIdx = r.m, r.idx
					} else if cmp, ok := compareVersions(r.m.Version, best.Version); ok && cmp > 0 {
						best, bestIdx = r.m, r.idx
					}
					if done < len(sources) && graceTimer == nil {
						graceTimer = time.NewTimer(manifestGrace)
						grace = graceTimer.C
					}
				}
			case <-grace:
				done = len(sources)
			}
		}
		if graceTimer != nil {
			graceTimer.Stop()
		}
		if bestIdx >= 0 {
			if errs[0] != nil {
				fmt.Fprintf(out, "线上版本清单获取失败：%v，已使用%s\n", errs[0], sources[bestIdx].name)
			}
			return useManifest(cfg, best, sources[bestIdx].name, out)
		}
		fmt.Fprintf(out, "线上版本清单获取失败：%v；备用 raw 清单也失败：%v\n", errs[0], errs[1])
	}
	if cached, cacheErr := readCachedManifest(cfg.Home); cacheErr == nil {
		fmt.Fprintf(out, "使用上次缓存的版本清单：%s\n", cached.Version)
		return manifestToConfig(cfg, cached)
	}
	fmt.Fprintf(out, "使用内置回退版本：%s\n", cfg.Version)
	return cfg
}

func useManifest(cfg config, m releaseManifest, sourceName string, out io.Writer) config {
	// 若上次缓存了比线上更新的清单（典型场景：Pages 旧缓存回滚），不回退到旧版本。
	if cached, err := readCachedManifest(cfg.Home); err == nil {
		if cmp, ok := compareVersions(cached.Version, m.Version); ok && cmp > 0 {
			fmt.Fprintf(out, "目标版本：%s（上次缓存的较新清单，线上为 %s）\n", cached.Version, m.Version)
			return manifestToConfig(cfg, cached)
		}
	}
	_ = os.MkdirAll(cfg.Home, 0o755)
	writeCachedManifest(cfg.Home, m)
	if sourceName == "线上清单" {
		fmt.Fprintf(out, "目标版本：%s（线上清单）\n", m.Version)
	} else {
		fmt.Fprintf(out, "目标版本：%s（%s）\n", m.Version, sourceName)
	}
	return manifestToConfig(cfg, m)
}

// ensureInstalled 返回可运行的 app 目录；已缓存则直接返回，否则加锁下载、校验、解压并原子落盘。
func ensureInstalled(cfg config, out io.Writer) (string, error) {
	if out == nil {
		out = io.Discard
	}
	if err := os.MkdirAll(cfg.Home, 0o755); err != nil {
		return "", fmt.Errorf("创建缓存目录失败：%w", err)
	}
	cfg = resolveTarget(cfg, out)
	if isInstalled(cfg) {
		cleanupOldVersions(cfg.Home, cfg.Version, out)
		return appDir(cfg), nil
	}
	release, err := acquireLock(cfg, out)
	if err != nil {
		return "", err
	}
	defer release()
	// 等锁期间另一个进程可能已经装好。
	if isInstalled(cfg) {
		cleanupOldVersions(cfg.Home, cfg.Version, out)
		return appDir(cfg), nil
	}

	finalDir := appDir(cfg)
	tmpDir := fmt.Sprintf("%s.tmp-%d", finalDir, os.Getpid())
	_ = os.RemoveAll(tmpDir)
	defer os.RemoveAll(tmpDir)

	zipPath := filepath.Join(cfg.Home, fmt.Sprintf("payload-%s-%d.zip", cfg.Version, os.Getpid()))
	defer os.Remove(zipPath)

	if err := downloadWithFallback(cfg, zipPath, out); err != nil {
		return "", err
	}
	if cfg.NoExtract {
		return "", nil
	}
	fmt.Fprintln(out, "[2/3] 正在解压运行时…")
	entries, err := extractPayload(zipPath, tmpDir, cfg.TopDir, out)
	if err != nil {
		return "", fmt.Errorf("解压运行时失败：%w", err)
	}
	if err := writeMarker(tmpDir, cfg); err != nil {
		return "", err
	}
	if st, err := os.Stat(filepath.Join(tmpDir, cfg.ExeName)); err != nil || st.IsDir() || st.Size() == 0 {
		return "", fmt.Errorf("运行时压缩包缺少 %s", cfg.ExeName)
	}
	if st, err := os.Stat(filepath.Join(tmpDir, cfg.AsarPath)); err != nil || st.IsDir() || st.Size() == 0 {
		return "", fmt.Errorf("运行时压缩包缺少 %s", cfg.AsarPath)
	}
	fmt.Fprintf(out, "[3/3] 写入缓存（%d 个文件）…\n", entries)
	if err := os.Rename(tmpDir, finalDir); err != nil {
		// 并发启动或杀毒软件短暂占用时，若目标已就绪则直接复用。
		if isInstalled(cfg) {
			return finalDir, nil
		}
		return "", fmt.Errorf("写入缓存失败：%w", err)
	}
	if !isInstalled(cfg) {
		return "", errors.New("运行时写入后自检失败，请删除缓存目录后重试")
	}
	cleanupOldVersions(cfg.Home, cfg.Version, out)
	return finalDir, nil
}

func readLockPID(path string) int {
	b, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(b)))
	if err != nil || pid <= 0 {
		return 0
	}
	return pid
}

// staleLock 判断下载锁是否已失效：写入的进程已退出时立即视为过期，避免强杀后下次启动白等 15 分钟；
// 锁文件为空或损坏时给出 5 秒写入窗口，超过 30 分钟则按旧逻辑兜底回收。
func staleLock(path string) bool {
	st, err := os.Stat(path)
	if err != nil {
		return false
	}
	age := time.Since(st.ModTime())
	if age > lockStaleAfter {
		return true
	}
	pid := readLockPID(path)
	if pid <= 0 {
		return age > 5*time.Second
	}
	if pid == os.Getpid() {
		return false
	}
	return !processAlive(pid)
}

func acquireLock(cfg config, out io.Writer) (func(), error) {
	lockPath := filepath.Join(cfg.Home, lockName)
	start := time.Now()
	waiting := false
	for {
		f, err := os.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
		if err == nil {
			_, _ = f.WriteString(strconv.Itoa(os.Getpid()))
			_ = f.Close()
			return func() { _ = os.Remove(lockPath) }, nil
		}
		if !os.IsExist(err) {
			return nil, fmt.Errorf("创建下载锁失败：%w", err)
		}
		if isInstalled(cfg) {
			return func() {}, nil
		}
		if staleLock(lockPath) {
			_ = os.Remove(lockPath)
			continue
		}
		if !waiting {
			fmt.Fprintln(out, "检测到另一个引导器正在下载运行时，等待其完成…")
			waiting = true
		}
		if time.Since(start) > lockWaitLimit {
			return nil, fmt.Errorf("等待其他引导器下载超时（锁文件：%s）", lockPath)
		}
		time.Sleep(time.Second)
	}
}

func downloadWithFallback(cfg config, zipPath string, out io.Writer) error {
	if len(cfg.URLs) == 0 {
		return errors.New("没有可用的下载地址")
	}
	if cfg.Client == nil {
		cfg.Client = &http.Client{}
	}
	var lastErr error
	for i, u := range cfg.URLs {
		for attempt := 1; attempt <= 2; attempt++ {
			if attempt == 1 {
				fmt.Fprintf(out, "[1/3] 正在下载运行时（源 %d/%d）：%s\n", i+1, len(cfg.URLs), u)
			} else {
				fmt.Fprintf(out, "[1/3] 重试下载（第 %d 次）：%s\n", attempt, u)
			}
			err := downloadOnce(cfg, u, zipPath, out)
			if err == nil {
				return nil
			}
			lastErr = err
			fmt.Fprintf(out, "\n下载失败：%v\n", err)
			_ = os.Remove(zipPath)
		}
	}
	if lastErr == nil {
		lastErr = errors.New("未知下载错误")
	}
	return fmt.Errorf("运行时下载失败，请检查网络后重试：%w", lastErr)
}

func downloadOnce(cfg config, url, zipPath string, out io.Writer) error {
	if out == nil {
		out = io.Discard
	}
	parts := segmentCount(cfg)
	if parts > 1 && cfg.Size >= segmentMinSize && supportsRange(cfg, url) {
		err := downloadSegmented(cfg, url, zipPath, out)
		if err == nil {
			removeAllPartsDirs(cfg)
			return nil
		}
		fmt.Fprintf(out, "\n分片下载失败（%v），改用单连接重试…\n", err)
		_ = os.Remove(zipPath)
	}
	if err := downloadSingle(cfg, url, zipPath, out); err != nil {
		return err
	}
	removeAllPartsDirs(cfg)
	return nil
}

func shortSHA(v string) string {
	v = strings.ToLower(strings.TrimSpace(v))
	if len(v) > 12 {
		return v[:12]
	}
	return v
}

// segmentCount 返回实际使用的分片数，限制在 2..maxParallel 之间。
func segmentCount(cfg config) int {
	parts := cfg.Parallel
	if parts < 2 {
		return 1
	}
	if parts > maxParallel {
		parts = maxParallel
	}
	return parts
}

// partsDirFor 按内容哈希、文件大小与分片数隔离断点目录，换版本或换并发数时不会错误复用旧分片。
func partsDirFor(cfg config, parts int) string {
	return filepath.Join(cfg.Home, fmt.Sprintf("payload-%s-%d-%d.parts", shortSHA(cfg.SHA256), cfg.Size, parts))
}

// removeAllPartsDirs 删除当前目标载荷的所有分片断点目录（下载成功或校验失败后调用）。
func removeAllPartsDirs(cfg config) {
	if cfg.Home == "" {
		return
	}
	prefix := fmt.Sprintf("payload-%s-%d-", shortSHA(cfg.SHA256), cfg.Size)
	entries, err := os.ReadDir(cfg.Home)
	if err != nil {
		return
	}
	for _, e := range entries {
		name := e.Name()
		if strings.HasPrefix(name, prefix) && strings.HasSuffix(name, ".parts") {
			_ = os.RemoveAll(filepath.Join(cfg.Home, name))
		}
	}
}

func parseContentRange(v string) (start, end, total int64, ok bool) {
	v = strings.TrimSpace(v)
	const prefix = "bytes "
	if len(v) <= len(prefix) || !strings.EqualFold(v[:len(prefix)], prefix) {
		return 0, 0, 0, false
	}
	rest := strings.TrimSpace(v[len(prefix):])
	slash := strings.Index(rest, "/")
	if slash <= 0 {
		return 0, 0, 0, false
	}
	rng, totalStr := rest[:slash], rest[slash+1:]
	dash := strings.Index(rng, "-")
	if dash <= 0 {
		return 0, 0, 0, false
	}
	start, err1 := strconv.ParseInt(rng[:dash], 10, 64)
	end, err2 := strconv.ParseInt(rng[dash+1:], 10, 64)
	total, err3 := strconv.ParseInt(totalStr, 10, 64)
	if err1 != nil || err2 != nil || err3 != nil || start < 0 || end < start || total <= end {
		return 0, 0, 0, false
	}
	return start, end, total, true
}

func contentRangeMatches(v string, start, end, total int64) bool {
	s, e, t, ok := parseContentRange(v)
	return ok && s == start && e == end && t == total
}

// supportsRange 通过 1 字节 Range 探测服务器是否支持分段下载。
func supportsRange(cfg config, url string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return false
	}
	req.Header.Set("User-Agent", "StartPro-Bootstrap/"+bootstrapVersion)
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set("Range", "bytes=0-0")
	resp, err := cfg.Client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusPartialContent {
		return false
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 16))
	return contentRangeMatches(resp.Header.Get("Content-Range"), 0, 0, cfg.Size)
}

func hashFile(path string) (int64, string, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, "", err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return 0, "", err
	}
	return n, hex.EncodeToString(h.Sum(nil)), nil
}

// downloadSegmented 用多个并发 Range 请求分别写入独立分片文件，再按顺序合并并校验大小与 SHA-256。
// 每个分片独立重试并保留已写入的前缀；进程中断或单个分片临时失败后，下次运行从断点继续补下缺失字节。
func downloadSegmented(cfg config, url, zipPath string, out io.Writer) error {
	size := cfg.Size
	parts := segmentCount(cfg)
	if cfg.Parallel < 2 || parts < 2 || size < segmentMinSize {
		return errors.New("不满足分片下载条件")
	}
	partDir := partsDirFor(cfg, parts)
	if err := os.MkdirAll(partDir, 0o755); err != nil {
		return fmt.Errorf("创建分片缓存目录失败：%w", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var written atomic.Int64
	var firstErr error
	var errOnce sync.Once
	setErr := func(err error) {
		errOnce.Do(func() {
			firstErr = err
			cancel()
		})
	}
	var wg sync.WaitGroup
	partPaths := make([]string, 0, parts)
	chunk := (size + int64(parts) - 1) / int64(parts)
	resumeBytes := int64(0)
	for i := 0; i < parts; i++ {
		start := int64(i) * chunk
		if start >= size {
			break
		}
		end := start + chunk - 1
		if end >= size {
			end = size - 1
		}
		partPath := filepath.Join(partDir, fmt.Sprintf("part%d", i))
		partPaths = append(partPaths, partPath)
		if st, statErr := os.Stat(partPath); statErr == nil && !st.IsDir() {
			want := end - start + 1
			if st.Size() > 0 && st.Size() <= want {
				resumeBytes += st.Size()
			}
		}
	}
	if resumeBytes > 0 {
		fmt.Fprintf(out, "检测到上次未完成的分片（已有 %.1f MB），继续断点续传…\n", float64(resumeBytes)/1048576)
	}
	for i := 0; i < parts; i++ {
		start := int64(i) * chunk
		if start >= size {
			break
		}
		end := start + chunk - 1
		if end >= size {
			end = size - 1
		}
		partPath := partPaths[i]
		wg.Add(1)
		go func(start, end int64, partPath string) {
			defer wg.Done()
			if err := downloadSegment(ctx, cfg, partPath, url, start, end, size, &written); err != nil {
				setErr(err)
			}
		}(start, end, partPath)
	}
	done := make(chan struct{})
	go func() {
		wg.Wait()
		close(done)
	}()
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	lastReport := int64(-1)
	for running := true; running; {
		select {
		case <-done:
			running = false
		case <-ticker.C:
			cur := written.Load()
			if cur != lastReport {
				lastReport = cur
				printProgress(out, cur, size)
			}
		}
	}
	if firstErr != nil {
		// 保留分片前缀，供本次单连接失败或下次运行断点续传复用。
		return firstErr
	}
	if written.Load() != size {
		return fmt.Errorf("分片下载不完整：得到 %d 字节，预期 %d 字节", written.Load(), size)
	}
	printProgress(out, size, size)
	fmt.Fprintln(out)
	f, err := os.OpenFile(zipPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		_ = f.Close()
		if !ok {
			_ = os.Remove(zipPath)
		}
	}()
	hasher := sha256.New()
	var merged int64
	for _, partPath := range partPaths {
		pf, err := os.Open(partPath)
		if err != nil {
			return err
		}
		n, copyErr := io.Copy(io.MultiWriter(f, hasher), pf)
		closeErr := pf.Close()
		if copyErr != nil {
			return copyErr
		}
		if closeErr != nil {
			return closeErr
		}
		merged += n
	}
	if merged != size {
		removeAllPartsDirs(cfg)
		return fmt.Errorf("分片合并后大小不符：得到 %d 字节，预期 %d 字节", merged, size)
	}
	if err := f.Close(); err != nil {
		return err
	}
	gotSHA := hex.EncodeToString(hasher.Sum(nil))
	want := strings.ToLower(strings.TrimSpace(cfg.SHA256))
	if want == "" {
		return errors.New("引导器未配置 SHA-256 校验值")
	}
	if gotSHA != want {
		removeAllPartsDirs(cfg)
		return fmt.Errorf("SHA-256 校验失败：得到 %s，预期 %s", gotSHA, want)
	}
	fmt.Fprintf(out, "校验通过：%s（%.1f MB）\n", gotSHA[:12]+"…", float64(merged)/1048576)
	ok = true
	removeAllPartsDirs(cfg)
	return nil
}

// downloadSegment 负责单个分片：已有前缀直接复用，失败后按剩余区间续传，最多重试 segmentAttempts 次。
func downloadSegment(ctx context.Context, cfg config, partPath, url string, start, end, size int64, written *atomic.Int64) error {
	wantLen := end - start + 1
	var reported int64
	var lastErr error
	for attempt := 1; attempt <= segmentAttempts; attempt++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		offset := int64(0)
		if st, err := os.Stat(partPath); err == nil {
			if st.IsDir() {
				_ = os.RemoveAll(partPath)
			} else {
				offset = st.Size()
				if offset > wantLen {
					_ = os.Remove(partPath)
					written.Add(-reported)
					reported = 0
					offset = 0
				} else if offset > reported {
					written.Add(offset - reported)
					reported = offset
				}
				if offset == wantLen {
					return nil
				}
			}
		}
		err := downloadSegmentOnce(ctx, cfg, partPath, url, start+offset, end, size, offset, &reported, written)
		if err == nil {
			return nil
		}
		lastErr = err
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if attempt < segmentAttempts {
			timer := time.NewTimer(segmentRetryDelay * time.Duration(attempt))
			select {
			case <-ctx.Done():
				timer.Stop()
				return ctx.Err()
			case <-timer.C:
			}
		}
	}
	return fmt.Errorf("分片 %d-%d 重试 %d 次仍失败：%w", start, end, segmentAttempts, lastErr)
}

func downloadSegmentOnce(ctx context.Context, cfg config, partPath, url string, start, end, size, offset int64, reported *int64, written *atomic.Int64) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "StartPro-Bootstrap/"+bootstrapVersion)
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end))
	resp, err := cfg.Client.Do(req)
	if err != nil {
		return fmt.Errorf("分片 %d-%d 请求失败：%w", start, end, err)
	}
	defer resp.Body.Close()
	resetPart := func() {
		_ = os.Remove(partPath)
		written.Add(-*reported)
		*reported = 0
	}
	if offset > 0 && resp.StatusCode == http.StatusRequestedRangeNotSatisfiable {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 16))
		resetPart()
		return fmt.Errorf("分片 %d-%d 续传位置失效，已清除残片重试", start, end)
	}
	if offset > 0 && resp.StatusCode == http.StatusOK {
		resetPart()
		return fmt.Errorf("分片 %d-%d 服务器忽略 Range，已清除残片重试", start, end)
	}
	if resp.StatusCode != http.StatusPartialContent {
		return fmt.Errorf("分片 %d-%d：HTTP %s", start, end, resp.Status)
	}
	cr := resp.Header.Get("Content-Range")
	if !contentRangeMatches(cr, start, end, size) {
		return fmt.Errorf("分片 %d-%d：Content-Range 不符（%q）", start, end, cr)
	}
	wantLen := end - start + 1
	if resp.ContentLength >= 0 && resp.ContentLength != wantLen {
		return fmt.Errorf("分片 %d-%d：响应长度 %d 与预期 %d 不符", start, end, resp.ContentLength, wantLen)
	}
	flags := os.O_CREATE | os.O_WRONLY
	if offset == 0 {
		flags |= os.O_TRUNC
	} else {
		flags |= os.O_APPEND
	}
	f, err := os.OpenFile(partPath, flags, 0o644)
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	buf := make([]byte, 128*1024)
	var got int64
	for got < wantLen {
		maxRead := int64(len(buf))
		if remain := wantLen - got; remain < maxRead {
			maxRead = remain
		}
		n, readErr := resp.Body.Read(buf[:maxRead])
		if n > 0 {
			if _, werr := f.Write(buf[:n]); werr != nil {
				return fmt.Errorf("分片 %d-%d 写入失败：%w", start, end, werr)
			}
			got += int64(n)
			*reported += int64(n)
			written.Add(int64(n))
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return fmt.Errorf("分片 %d-%d 读取失败：%w", start, end, readErr)
		}
		if err := ctx.Err(); err != nil {
			return err
		}
	}
	if got != wantLen {
		return fmt.Errorf("分片 %d-%d 不完整：得到 %d 字节，预期 %d 字节", start, end, got, wantLen)
	}
	if err := f.Close(); err != nil {
		return err
	}
	return nil
}

func downloadSingle(cfg config, url, zipPath string, out io.Writer) error {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "StartPro-Bootstrap/"+bootstrapVersion)
	req.Header.Set("Accept-Encoding", "identity")
	resp, err := cfg.Client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("HTTP %s", resp.Status)
	}
	if cfg.Size > 0 && resp.ContentLength > 0 && resp.ContentLength != cfg.Size {
		return fmt.Errorf("远端文件大小 %d 与预期 %d 不符", resp.ContentLength, cfg.Size)
	}
	f, err := os.OpenFile(zipPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		_ = f.Close()
		if !ok {
			_ = os.Remove(zipPath)
		}
	}()
	hasher := sha256.New()
	var written int64
	buf := make([]byte, 256*1024)
	lastReport := time.Time{}
	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			if cfg.Size > 0 && written+int64(n) > cfg.Size {
				return fmt.Errorf("下载内容超过预期大小 %d 字节", cfg.Size)
			}
			if _, err := f.Write(buf[:n]); err != nil {
				return err
			}
			hasher.Write(buf[:n])
			written += int64(n)
			now := time.Now()
			if now.Sub(lastReport) >= 250*time.Millisecond || (cfg.Size > 0 && written == cfg.Size) {
				lastReport = now
				printProgress(out, written, cfg.Size)
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return readErr
		}
	}
	if cfg.Size == 0 || written != cfg.Size {
		printProgress(out, written, cfg.Size)
	}
	fmt.Fprintln(out)
	if err := f.Close(); err != nil {
		return err
	}
	if cfg.Size > 0 && written != cfg.Size {
		return fmt.Errorf("下载不完整：得到 %d 字节，预期 %d 字节", written, cfg.Size)
	}
	got := hex.EncodeToString(hasher.Sum(nil))
	want := strings.ToLower(strings.TrimSpace(cfg.SHA256))
	if want == "" {
		return errors.New("引导器未配置 SHA-256 校验值")
	}
	if got != want {
		return fmt.Errorf("SHA-256 校验失败：得到 %s，预期 %s", got, want)
	}
	fmt.Fprintf(out, "校验通过：%s（%.1f MB）\n", got[:12]+"…", float64(written)/1048576)
	ok = true
	return nil
}

func printProgress(out io.Writer, done, total int64) {
	if total > 0 {
		pct := float64(done) * 100 / float64(total)
		if pct > 100 {
			pct = 100
		}
		fmt.Fprintf(out, "\r  进度 %5.1f%%  %5.1f / %.1f MB", pct, float64(done)/1048576, float64(total)/1048576)
		return
	}
	fmt.Fprintf(out, "\r  已下载 %.1f MB", float64(done)/1048576)
}

// extractPayload 解压已校验的 zip 到 target，剥离固定顶层目录并防止路径穿越。
func extractPayload(zipPath, target, topDir string, out io.Writer) (int, error) {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return 0, err
	}
	defer zr.Close()
	cleanTarget, err := filepath.Abs(target)
	if err != nil {
		return 0, err
	}
	if err := os.MkdirAll(cleanTarget, 0o755); err != nil {
		return 0, err
	}
	prefix := strings.TrimSuffix(strings.ReplaceAll(topDir, "\\", "/"), "/")
	if prefix == "" {
		return 0, errors.New("压缩包顶层目录为空")
	}
	files := 0
	for _, zf := range zr.File {
		name := strings.ReplaceAll(zf.Name, "\\", "/")
		if strings.HasPrefix(name, "/") || strings.Contains(name, "\x00") {
			return files, fmt.Errorf("压缩包包含非法路径：%q", zf.Name)
		}
		for _, part := range strings.Split(name, "/") {
			if part == ".." {
				return files, fmt.Errorf("压缩包包含路径穿越：%q", zf.Name)
			}
		}
		if name == prefix || name == prefix+"/" {
			continue
		}
		if !strings.HasPrefix(name, prefix+"/") {
			return files, fmt.Errorf("压缩包包含意外的顶层路径：%q", zf.Name)
		}
		rel := strings.TrimPrefix(name, prefix+"/")
		if rel == "" {
			continue
		}
		dst := filepath.Join(cleanTarget, filepath.FromSlash(rel))
		relCheck, err := filepath.Rel(cleanTarget, dst)
		if err != nil || relCheck == ".." || strings.HasPrefix(relCheck, ".."+string(filepath.Separator)) || filepath.IsAbs(relCheck) {
			return files, fmt.Errorf("压缩包目标越界：%q", zf.Name)
		}
		if zf.FileInfo().IsDir() || strings.HasSuffix(name, "/") {
			if err := os.MkdirAll(dst, 0o755); err != nil {
				return files, err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			return files, err
		}
		rc, err := zf.Open()
		if err != nil {
			return files, err
		}
		mode := zf.Mode().Perm()
		if mode == 0 {
			mode = 0o644
		}
		f, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, mode)
		if err != nil {
			_ = rc.Close()
			return files, err
		}
		_, copyErr := io.Copy(f, rc)
		closeErr := f.Close()
		_ = rc.Close()
		if copyErr != nil {
			return files, copyErr
		}
		if closeErr != nil {
			return files, closeErr
		}
		files++
	}
	if files == 0 {
		return 0, fmt.Errorf("压缩包内没有找到 %s 目录下的文件", prefix)
	}
	return files, nil
}

func writeMarker(dir string, cfg config) error {
	return os.WriteFile(filepath.Join(dir, markerName), []byte(strings.ToLower(strings.TrimSpace(cfg.SHA256))+"\n"), 0o644)
}

func launchApp(appPath string, args []string, exeName string) error {
	exe := filepath.Join(appPath, exeName)
	cmd := exec.Command(exe, args...)
	cmd.Dir = appPath
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("启动 %s 失败：%w", exeName, err)
	}
	return nil
}

func main() {
	initConsole()
	var (
		dir      = flag.String("dir", "", "缓存目录（默认优先 D:\\StartPro Bootstrap，否则 %LOCALAPPDATA%\\StartPro Bootstrap）")
		prepare  = flag.Bool("prepare", false, "只下载并解压运行时，不启动")
		check    = flag.Bool("check", false, "检查目标版本本地缓存是否就绪，不下载也不启动")
		showVer  = flag.Bool("version", false, "显示引导器版本")
		parallel = flag.Int("parallel", defaultParallel, "下载并发连接数（1 为关闭分片下载）")
	)
	flag.Parse()
	if *showVer {
		fmt.Printf("StartPro Bootstrap %s (fallback payload %s)\n", bootstrapVersion, launcherVersion)
		return
	}
	cfg := defaultConfig()
	if *parallel < 1 {
		cfg.Parallel = 1
	} else {
		cfg.Parallel = *parallel
	}
	home, err := resolveHome(*dir)
	if err == nil {
		cfg.Home = home
	}
	if err == nil && *check {
		target := resolveTarget(cfg, io.Discard)
		if isInstalled(target) {
			fmt.Printf("READY %s\n", appDir(target))
			return
		}
		fmt.Printf("NOT_READY %s\n", appDir(target))
		os.Exit(2)
	}
	if err == nil {
		var appPath string
		appPath, err = ensureInstalled(cfg, os.Stdout)
		if err == nil {
			if *prepare {
				fmt.Printf("PREPARED %s\n", appPath)
				return
			}
			if runtime.GOOS != "windows" {
				err = errors.New("启动功能仅支持 Windows；当前系统可用 -prepare 检查下载与解压")
			} else {
				if shortcutErr := ensureDesktopEntry(cfg, appPath); shortcutErr != nil {
					fmt.Fprintf(os.Stderr, "[提示] 桌面快捷方式未更新：%v\n", shortcutErr)
				}
				fmt.Fprintln(os.Stdout, "启动 StartPro Launcher…")
				err = launchApp(appPath, flag.Args(), cfg.ExeName)
			}
		}
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "\n[错误] %v\n", err)
		fmt.Fprintln(os.Stderr, "按回车键退出…")
		_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
		os.Exit(1)
	}
}
