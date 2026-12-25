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
	"time"
)

const (
	bootstrapVersion = "0.1.0"
	// 以下为内置回退版本：线上版本清单不可达时使用，保证离线缓存可启动、已知版本可下载。
	launcherVersion = "1.5.103"
	payloadSize     = int64(105213925)
	payloadSHA256   = "d82698f22d0920b6fbf57c343632252f7ddd936648622a6f0867ffbc93d34960"
	payloadTopDir   = "StartPro-Launcher-1.5.103"
	appExeName      = "StartPro Launcher.exe"
	appAsarPath     = "resources/app.asar"
	markerName      = ".startpro-ready"
	lockName        = ".download.lock"
	manifestName    = "last-manifest.json"
	lockStaleAfter  = 30 * time.Minute
	lockWaitLimit   = 15 * time.Minute
	manifestTimeout = 10 * time.Second
	manifestMaxSize = 64 * 1024
	versionPrefix   = "StartPro-Launcher-"
)

var (
	manifestURL = "https://acmagnus.github.io/StartPro-Launcher/update.json"
	payloadURLs = []string{
		"https://aka.doubaocdn.com/s/9CM7V58OZU",
		"https://github.com/ACMagnus/StartPro-Launcher/releases/download/v1.5.103/StartPro-Launcher-1.5.103.zip",
	}
)

type releaseManifest struct {
	Version string `json:"version"`
	URL     string `json:"url"`
	SHA256  string `json:"sha256"`
	Size    int64  `json:"size"`
}

type config struct {
	Home        string
	URLs        []string
	Size        int64
	SHA256      string
	TopDir      string
	Version     string
	ExeName     string
	AsarPath    string
	ManifestURL string
	Client      *http.Client
	NoExtract   bool
}

func defaultConfig() config {
	dialer := &net.Dialer{Timeout: 15 * time.Second, KeepAlive: 30 * time.Second}
	return config{
		ManifestURL: manifestURL,
		URLs:        append([]string(nil), payloadURLs...),
		Size:        payloadSize,
		SHA256:      payloadSHA256,
		TopDir:      payloadTopDir,
		Version:     launcherVersion,
		ExeName:     appExeName,
		AsarPath:    appAsarPath,
		Client: &http.Client{
			Transport: &http.Transport{
				Proxy:                 http.ProxyFromEnvironment,
				DialContext:           dialer.DialContext,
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
	base, err := os.UserCacheDir()
	if err != nil || strings.TrimSpace(base) == "" {
		return "", errors.New("无法确定本地缓存目录，请用 -dir 指定目录")
	}
	return filepath.Join(base, "StartPro Bootstrap"), nil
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
	if cfg.Client == nil {
		cfg.Client = &http.Client{}
	}
	ctx, cancel := context.WithTimeout(context.Background(), manifestTimeout)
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

// resolveTarget 优先读取线上版本清单；失败时依次回退到上次成功缓存的清单与内置版本。
func resolveTarget(cfg config, out io.Writer) config {
	if out == nil {
		out = io.Discard
	}
	if cfg.ManifestURL == "" {
		return cfg
	}
	m, err := fetchManifest(cfg, cfg.ManifestURL)
	if err == nil {
		_ = os.MkdirAll(cfg.Home, 0o755)
		writeCachedManifest(cfg.Home, m)
		fmt.Fprintf(out, "目标版本：%s（线上清单）\n", m.Version)
		return manifestToConfig(cfg, m)
	}
	fmt.Fprintf(out, "线上版本清单获取失败：%v\n", err)
	if cached, cacheErr := readCachedManifest(cfg.Home); cacheErr == nil {
		fmt.Fprintf(out, "使用上次缓存的版本清单：%s\n", cached.Version)
		return manifestToConfig(cfg, cached)
	}
	fmt.Fprintf(out, "使用内置回退版本：%s\n", cfg.Version)
	return cfg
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
		return appDir(cfg), nil
	}
	release, err := acquireLock(cfg, out)
	if err != nil {
		return "", err
	}
	defer release()
	// 等锁期间另一个进程可能已经装好。
	if isInstalled(cfg) {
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
	return finalDir, nil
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
		if st, statErr := os.Stat(lockPath); statErr == nil && time.Since(st.ModTime()) > lockStaleAfter {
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
		dir     = flag.String("dir", "", "缓存目录（默认 %LOCALAPPDATA%\\StartPro Bootstrap）")
		prepare = flag.Bool("prepare", false, "只下载并解压运行时，不启动")
		check   = flag.Bool("check", false, "检查目标版本本地缓存是否就绪，不下载也不启动")
		showVer = flag.Bool("version", false, "显示引导器版本")
	)
	flag.Parse()
	if *showVer {
		fmt.Printf("StartPro Bootstrap %s (fallback payload %s)\n", bootstrapVersion, launcherVersion)
		return
	}
	cfg := defaultConfig()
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
