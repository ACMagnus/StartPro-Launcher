//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

var (
	kernel32            = syscall.NewLazyDLL("kernel32.dll")
	procSetConsoleCP    = kernel32.NewProc("SetConsoleCP")
	procSetConsoleOutCP = kernel32.NewProc("SetConsoleOutputCP")
	procSetConsoleTitle = kernel32.NewProc("SetConsoleTitleW")
)

func initConsole() {
	// 让 Windows 控制台按 UTF-8 显示中文进度与错误提示。
	_, _, _ = procSetConsoleCP.Call(65001)
	_, _, _ = procSetConsoleOutCP.Call(65001)
	title, err := syscall.UTF16PtrFromString("StartPro 轻量引导器")
	if err == nil && title != nil {
		_, _, _ = procSetConsoleTitle.Call(uintptr(unsafe.Pointer(title)))
	}
}
