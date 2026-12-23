// Packages the 4D object viewer as a single Windows program.
//
// The page is embedded in the exe, served from memory on a private local port,
// and shown in an Edge (or Chrome) app window. Closing the window ends the program.
//
// Build: go build -trimpath -ldflags "-H windowsgui -s -w" -o "dist/4D Viewer.exe" .
package main

import (
	"embed"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

//go:embed icon.ico index.html objects.js renderer.js viewer.js
var page embed.FS

func main() {
	if err := run(); err != nil {
		showError(err.Error())
		os.Exit(1)
	}
}

func run() error {
	browser := findBrowser()
	if browser == "" {
		return fmt.Errorf("The viewer needs Microsoft Edge or Google Chrome, and neither was found.")
	}

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fmt.Errorf("Could not start the viewer: %w", err)
	}
	defer listener.Close()
	go http.Serve(listener, http.FileServerFS(page))

	// A separate, throwaway profile keeps this window apart from the user's own
	// browser, so its process lasts exactly as long as the window.
	profile, err := os.MkdirTemp("", "4d-viewer-")
	if err != nil {
		return fmt.Errorf("Could not create a temporary folder: %w", err)
	}
	defer removeProfile(profile)

	cmd := exec.Command(browser,
		"--app=http://"+listener.Addr().String()+"/",
		"--user-data-dir="+profile,
		"--window-size=1280,820",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-background-mode",
		"--disable-extensions",
		"--disable-sync",
	)
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("Could not open the viewer window: %w", err)
	}
	cmd.Wait() // the browser's exit code says nothing useful here
	return nil
}

func findBrowser() string {
	for _, app := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
		for _, root := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			dir := os.Getenv(root)
			if dir == "" {
				continue
			}
			path := filepath.Join(dir, app)
			if _, err := os.Stat(path); err == nil {
				return path
			}
		}
	}
	return ""
}

// The browser's helper processes can hold files for a moment after it closes.
func removeProfile(dir string) {
	for range 40 {
		if os.RemoveAll(dir) == nil {
			return
		}
		time.Sleep(250 * time.Millisecond)
	}
}

func showError(text string) {
	message, _ := syscall.UTF16PtrFromString(text)
	title, _ := syscall.UTF16PtrFromString("4D object viewer")
	const iconError = 0x10
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(
		0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(title)), iconError)
}
