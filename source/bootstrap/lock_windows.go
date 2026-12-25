//go:build windows

package main

import (
	"errors"
	"os"
	"syscall"
)

// processAlive 通过 OpenProcess 检查进程是否仍存在；拒绝访问说明进程存在但权限不同。
func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	p, err := os.FindProcess(pid)
	if err == nil {
		_ = p.Release()
		return true
	}
	return errors.Is(err, syscall.ERROR_ACCESS_DENIED)
}
