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
	"strings"
	"syscall"
	"time"
	"unsafe"
)

//go:embed icon.ico index.html bubbles.js human-data.js human.js nets.js objects.js renderer.js slicer.js viewer.js walk.js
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
	// browser, so its processes last exactly as long as the window.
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
	cmd.Env = withoutCompatLayer(os.Environ())
	job := joinJob()
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("Could not open the viewer window: %w", err)
	}
	cmd.Wait() // the browser's exit code says nothing useful here
	waitForOthers(job)
	return nil
}

// Windows sets __COMPAT_LAYER when a new exe is first opened from Explorer.
// Edge restarts itself if it inherits that, which delays the window.
func withoutCompatLayer(env []string) []string {
	var kept []string
	for _, v := range env {
		if !strings.HasPrefix(strings.ToUpper(v), "__COMPAT_LAYER=") {
			kept = append(kept, v)
		}
	}
	return kept
}

var kernel32 = syscall.NewLazyDLL("kernel32.dll")

// joinJob puts this program in a new job object, which every process it starts
// then belongs to, as do the processes those start. Returns 0 if that fails.
func joinJob() uintptr {
	job, _, _ := kernel32.NewProc("CreateJobObjectW").Call(0, 0)
	if job == 0 {
		return 0
	}
	self, _ := syscall.GetCurrentProcess()
	if ok, _, _ := kernel32.NewProc("AssignProcessToJobObject").Call(job, uintptr(self)); ok == 0 {
		return 0
	}
	return job
}

// waitForOthers returns once this program is the only one left in the job. The
// first browser process ending is not enough: browsers sometimes restart
// themselves, and the page must stay available to the new process.
func waitForOthers(job uintptr) {
	if job == 0 {
		return
	}
	// JOBOBJECT_BASIC_ACCOUNTING_INFORMATION
	var info struct {
		times                                 [4]int64
		pageFaults, total, active, terminated uint32
	}
	const basicAccounting = 1
	query := kernel32.NewProc("QueryInformationJobObject")
	for {
		ok, _, _ := query.Call(job, basicAccounting, uintptr(unsafe.Pointer(&info)), unsafe.Sizeof(info), 0)
		if ok == 0 || info.active <= 1 {
			return
		}
		time.Sleep(200 * time.Millisecond)
	}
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
