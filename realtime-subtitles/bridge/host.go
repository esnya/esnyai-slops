package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

func pad(s string) []byte {
	b := append([]byte(s), 0)
	for len(b)%4 != 0 {
		b = append(b, 0)
	}
	return b
}

var valid = regexp.MustCompile("^/[a-zA-Z0-9_./-]{1,100}$")

func main() {
	exe, _ := os.Executable()
	file := filepath.Join(filepath.Dir(exe), "Sora-Desk.html")
	if _, err := os.Stat(file); err != nil {
		fmt.Println("Place Sora-Desk.html next to Sora.exe. Press Enter.")
		fmt.Scanln()
		return
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	b := make([]byte, 24)
	if _, err = rand.Read(b); err != nil {
		log.Fatal(err)
	}
	key := hex.EncodeToString(b)
	host := l.Addr().String()
	origin := "http://" + host
	udp, err := net.ListenUDP("udp4", nil)
	if err != nil {
		log.Fatal(err)
	}
	defer udp.Close()
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if r.Host != host {
			http.Error(w, "host", 403)
			return
		}
		if r.Method == "GET" && r.URL.Path == "/" {
			http.ServeFile(w, r, file)
			return
		}
		if r.Method != "POST" || r.URL.Path != "/osc" || r.Header.Get("Origin") != origin || r.Header.Get("X-Sora") != key {
			http.Error(w, "denied", 403)
			return
		}
		var v struct {
			Host, Addr, Text string
			Port             int
		}
		raw, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 16384))
		if e != nil || json.Unmarshal(raw, &v) != nil || v.Port < 1 || v.Port > 65535 || !valid.MatchString(v.Addr) || len(v.Text) == 0 || len(v.Text) > 8192 || strings.ContainsRune(v.Text, 0) {
			http.Error(w, "invalid", 400)
			return
		}
		ip := net.ParseIP(v.Host).To4()
		if ip == nil || ip[0] == 0 || ip[0] >= 224 || ip[3] == 255 {
			http.Error(w, "target", 400)
			return
		}
		pkt := append(append(pad(v.Addr), pad(",s")...), pad(v.Text)...)
		if _, err := udp.WriteToUDP(pkt, &net.UDPAddr{IP: ip, Port: v.Port}); err != nil {
			http.Error(w, "udp", 502)
			return
		}
		w.WriteHeader(204)
	})
	url := origin + "/#" + key
	fmt.Println("Sora / Local CPU. Close this window to stop.\n", url)
	if runtime.GOOS == "windows" {
		launched := false
		for _, root := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
			dir := os.Getenv(root)
			if dir == "" {
				continue
			}
			path := filepath.Join(dir, "Microsoft", "Edge", "Application", "msedge.exe")
			if _, err := os.Stat(path); err == nil && exec.Command(path, "--app="+url, "--disable-gpu").Start() == nil {
				launched = true
				break
			}
		}
		if !launched {
			exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url).Start()
		}
	}
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 8 * time.Second, IdleTimeout: 60 * time.Second}
	log.Fatal(server.Serve(l))
}
