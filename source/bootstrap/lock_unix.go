//go:build !windows

package main

import (
	"errors"
	"syscall"
)

// processAlive 通过信号 0 检查进程是否仍存在；EPERM 表示进程存在但属于其他用户。
func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	err := syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}
