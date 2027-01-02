package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func testEngine(token string) *Engine {
	return &Engine{startedAt: time.Now(), token: token}
}

func TestHealthMinimalUnauthenticated(t *testing.T) {
	e := testEngine("secret-token")
	rec := httptest.NewRecorder()
	e.authMiddleware(e.handleHealth)(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d", rec.Code)
	}
	body := rec.Body.String()
	for _, leak := range []string{"goVersion", "goroutines", "heapMB", "numCPU", "engine"} {
		if strings.Contains(body, leak) {
			t.Fatalf("unauthenticated /health leaked %q: %s", leak, body)
		}
	}
	var m map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil || m["ok"] != true {
		t.Fatalf("expected minimal ok probe, got %s (%v)", body, err)
	}
}

func TestHealthDetailedWithToken(t *testing.T) {
	e := testEngine("secret-token")
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	req.Header.Set("X-Sakura-Token", "secret-token")
	rec := httptest.NewRecorder()
	e.authMiddleware(e.handleHealth)(rec, req)
	if !strings.Contains(rec.Body.String(), "goVersion") {
		t.Fatalf("authenticated /health should include detail: %s", rec.Body.String())
	}
}

func TestEmptyTokenFailsClosed(t *testing.T) {
	e := testEngine("")
	rec := httptest.NewRecorder()
	e.authMiddleware(e.handlePing)(rec, httptest.NewRequest(http.MethodGet, "/api/ping", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("empty token must not open the API, status = %d", rec.Code)
	}
}

func TestVaultIndexSkipsSymlinks(t *testing.T) {
	base := t.TempDir()
	vault := filepath.Join(base, "vault")
	outside := filepath.Join(base, "outside")
	if err := os.MkdirAll(vault, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(outside, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(vault, "ok.md"), []byte("# OK\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "secret.md"), []byte("# Secret\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "secret.md"), filepath.Join(vault, "link.md")); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	e := testEngine("secret-token")
	e.vaultDir = vault
	req := httptest.NewRequest(http.MethodGet, "/api/vault/index?dir="+vault, nil)
	req.Header.Set("X-Sakura-Token", "secret-token")
	rec := httptest.NewRecorder()
	e.authMiddleware(e.handleVaultIndex)(rec, req)
	body := rec.Body.String()
	if strings.Contains(body, "Secret") || strings.Contains(body, "link.md") {
		t.Fatalf("vault index followed symlink outside vault: %s", body)
	}
	if !strings.Contains(body, "ok.md") {
		t.Fatalf("vault index missing real note: %s", body)
	}
}
