//go:build !windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
)

func defaultHome() (string, error) {
	base, err := os.UserCacheDir()
	if err != nil || strings.TrimSpace(base) == "" {
		return "", errors.New("无法确定本地缓存目录，请用 -dir 指定目录")
	}
	return filepath.Join(base, "StartPro Bootstrap"), nil
}

func ensureDesktopEntry(cfg config, appPath string) error {
	return nil
}
