//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	stableBootstrapName = "StartProBootstrap.exe"
	preferredCacheHome  = `D:\StartPro Bootstrap`
)

// defaultHome 在 Windows 上优先使用 D 盘（如果 D 盘存在且可写），否则回退到 %LOCALAPPDATA%。
func defaultHome() (string, error) {
	if writableDir(preferredCacheHome) {
		return preferredCacheHome, nil
	}
	base, err := os.UserCacheDir()
	if err != nil || strings.TrimSpace(base) == "" {
		return "", errors.New("无法确定本地缓存目录，请用 -dir 指定目录")
	}
	return filepath.Join(base, "StartPro Bootstrap"), nil
}

// ensureDesktopEntry 把引导器自身复制到缓存根目录作为稳定入口，并在桌面创建/修复快捷方式。
// 仅在默认缓存目录下启用，避免自定义 -dir 启动时丢失参数。
func ensureDesktopEntry(cfg config, appPath string) error {
	def, derr := defaultHome()
	if derr != nil || !strings.EqualFold(filepath.Clean(cfg.Home), filepath.Clean(def)) {
		return nil
	}
	target, copyErr := ensureStableBootstrap(cfg.Home)
	if target == "" {
		return errors.New("无法定位引导器自身路径")
	}
	marker := filepath.Join(cfg.Home, "shortcut.txt")
	icon := filepath.Join(appPath, cfg.ExeName)
	if shortcutAlreadyValid(marker, target, icon) {
		return copyErr
	}
	script := desktopShortcutScript(target, icon, cfg.Home, marker)
	ps1 := filepath.Join(cfg.Home, ".create-shortcut.ps1")
	if err := os.WriteFile(ps1, powershellScriptBytes(script), 0o644); err != nil {
		return err
	}
	defer os.Remove(ps1)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, findPowerShell(), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ps1)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("%v：%s", err, strings.TrimSpace(string(out)))
	}
	if !shortcutAlreadyValid(marker, target, icon) {
		return errors.New("快捷方式脚本执行后未找到 StartPro Launcher.lnk")
	}
	return copyErr
}

func ensureStableBootstrap(home string) (string, error) {
	cur, err := os.Executable()
	if err != nil {
		return "", err
	}
	if resolved, rerr := filepath.EvalSymlinks(cur); rerr == nil {
		cur = resolved
	}
	stable := filepath.Join(home, stableBootstrapName)
	if strings.EqualFold(filepath.Clean(cur), filepath.Clean(stable)) {
		return stable, nil
	}
	if err := copyFileAtomic(cur, stable); err != nil {
		return cur, fmt.Errorf("复制引导器到缓存目录失败：%w", err)
	}
	return stable, nil
}

func copyFileAtomic(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := fmt.Sprintf("%s.tmp-%d", dst, os.Getpid())
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, dst); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}
