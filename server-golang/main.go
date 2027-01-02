package main

import (
	"crypto/subtle"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

type Engine struct {
	startedAt time.Time
	token     string
	vaultDir  string
	mu        sync.RWMutex
	lastIndex *VaultIndexResponse
}

type HealthResponse struct {
	Status     string  `json:"status"`
	Engine     string  `json:"engine"`
	Version    string  `json:"version"`
	GoVersion  string  `json:"goVersion"`
	OS         string  `json:"os"`
	Arch       string  `json:"arch"`
	NumCPU     int     `json:"numCPU"`
	Goroutines int     `json:"goroutines"`
	UptimeSec  float64 `json:"uptimeSec"`
	HeapMB     float64 `json:"heapMB"`
}

type RankCandidate struct {
	ID         string    `json:"id"`
	Text       string    `json:"text"`
	Embedding  []float64 `json:"embedding,omitempty"`
	Importance float64   `json:"importance"`
	UpdatedAt  int64     `json:"updatedAt"`
}

type RankRequest struct {
	Query          string          `json:"query"`
	QueryEmbedding []float64       `json:"queryEmbedding,omitempty"`
	Candidates     []RankCandidate `json:"candidates"`
	Limit          int             `json:"limit"`
}

type RankResult struct {
	ID       string  `json:"id"`
	Score    float64 `json:"score"`
	Lexical  float64 `json:"lexical"`
	Semantic float64 `json:"semantic"`
	Recency  float64 `json:"recency"`
}

type VaultFileEntry struct {
	Path      string   `json:"path"`
	Name      string   `json:"name"`
	Title     string   `json:"title"`
	Size      int64    `json:"size"`
	Modified  int64    `json:"modified"`
	WikiLinks []string `json:"wikiLinks"`
	Tags      []string `json:"tags"`
}

type VaultIndexResponse struct {
	Root      string           `json:"root"`
	Count     int              `json:"count"`
	IndexedAt int64            `json:"indexedAt"`
	ElapsedMs float64          `json:"elapsedMs"`
	Files     []VaultFileEntry `json:"files"`
}

var (
	tokenRe    = regexp.MustCompile(`[a-z0-9]{2,}`)
	wikiLinkRe = regexp.MustCompile(`\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]`)
	tagRe      = regexp.MustCompile(`(?:^|\s)#([a-zA-Z][a-zA-Z0-9_-]{1,32})`)
)

func tokenize(s string) []string {
	return tokenRe.FindAllString(strings.ToLower(s), -1)
}

func cosineSim(a, b []float64) float64 {
	if len(a) == 0 || len(b) == 0 || len(a) != len(b) {
		return 0
	}
	var dot, na, nb float64
	for i := range a {
		dot += a[i] * b[i]
		na += a[i] * a[i]
		nb += b[i] * b[i]
	}
	if na == 0 || nb == 0 {
		return 0
	}
	v := dot / (math.Sqrt(na) * math.Sqrt(nb))
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return v
}

var loopbackOriginRe = regexp.MustCompile(`^https?://(127\.0\.0\.1|localhost)(:\d+)?$`)

func (e *Engine) hasValidToken(r *http.Request) bool {
	if e.token == "" {
		return false
	}
	got := r.Header.Get("X-Sakura-Token")
	return len(got) == len(e.token) && subtle.ConstantTimeCompare([]byte(got), []byte(e.token)) == 1
}

func (e *Engine) authMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// Allow strict loopback CORS
		origin := r.Header.Get("Origin")
		if origin == "" || loopbackOriginRe.MatchString(origin) || origin == "null" {
			if origin != "" {
				w.Header().Set("Access-Control-Allow-Origin", origin)
			}
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Sakura-Token")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		// /health answers a minimal probe unauthenticated (detail is gated
		// inside the handler). Everything else always requires the token —
		// an empty configured token must fail closed, never open the API.
		if r.URL.Path != "/health" && !e.hasValidToken(r) {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "unauthorized"})
			return
		}
		next(w, r)
	}
}

func (e *Engine) handleHealth(w http.ResponseWriter, r *http.Request) {
	// Unauthenticated callers (any local process / web page probing
	// loopback) learn only that something is listening — no versions,
	// OS/arch, CPU, goroutine or heap detail without the session token.
	if !e.hasValidToken(r) {
		_ = json.NewEncoder(w).Encode(map[string]any{"status": "ok", "ok": true})
		return
	}
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	_ = json.NewEncoder(w).Encode(HealthResponse{
		Status:     "ok",
		Engine:     "sakura-go-engine",
		Version:    "1.0.0",
		GoVersion:  runtime.Version(),
		OS:         runtime.GOOS,
		Arch:       runtime.GOARCH,
		NumCPU:     runtime.NumCPU(),
		Goroutines: runtime.NumGoroutine(),
		UptimeSec:  math.Round(time.Since(e.startedAt).Seconds()*100) / 100,
		HeapMB:     math.Round((float64(ms.HeapAlloc)/1024/1024)*100) / 100,
	})
}

func (e *Engine) handlePing(w http.ResponseWriter, _ *http.Request) {
	_ = json.NewEncoder(w).Encode(map[string]any{
		"pong":      true,
		"timestamp": time.Now().UnixMilli(),
		"engine":    "go",
	})
}

func (e *Engine) handleRank(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "method not allowed"})
		return
	}
	var req RankRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 25<<20)).Decode(&req); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "invalid request body"})
		return
	}
	if req.Limit <= 0 || req.Limit > 100 {
		req.Limit = 10
	}

	qTokens := tokenize(req.Query)
	qSet := make(map[string]struct{}, len(qTokens))
	for _, t := range qTokens {
		qSet[t] = struct{}{}
	}
	qLower := strings.ToLower(strings.TrimSpace(req.Query))
	nowMs := float64(time.Now().UnixMilli())

	// Build BM25 document frequency stats
	docCount := len(req.Candidates)
	if docCount == 0 {
		_ = json.NewEncoder(w).Encode(map[string]any{"results": []RankResult{}, "elapsedMs": 0})
		return
	}
	start := time.Now()
	df := make(map[string]int)
	docTokLens := make([]int, docCount)
	docTFs := make([]map[string]int, docCount)
	totalLen := 0

	for i, c := range req.Candidates {
		toks := tokenize(c.Text)
		docTokLens[i] = len(toks)
		totalLen += len(toks)
		tf := make(map[string]int, len(toks))
		for _, t := range toks {
			tf[t]++
		}
		docTFs[i] = tf
		for qt := range qSet {
			if tf[qt] > 0 {
				df[qt]++
			}
		}
	}
	avgLen := float64(totalLen) / float64(docCount)
	if avgLen == 0 {
		avgLen = 1
	}

	const k1 = 1.5
	const b = 0.75
	results := make([]RankResult, 0, docCount)
	maxLex := 0.0

	rawLex := make([]float64, docCount)
	for i, c := range req.Candidates {
		var lex float64
		dl := float64(docTokLens[i])
		for qt := range qSet {
			tf := float64(docTFs[i][qt])
			if tf == 0 {
				continue
			}
			n := float64(df[qt])
			idf := math.Log(1 + (float64(docCount)-n+0.5)/(n+0.5))
			lex += idf * ((tf * (k1 + 1)) / (tf + k1*(1-b+b*(dl/avgLen))))
		}
		if qLower != "" && strings.Contains(strings.ToLower(c.Text), qLower) {
			lex += 1.5
		}
		rawLex[i] = lex
		if lex > maxLex {
			maxLex = lex
		}
	}

	for i, c := range req.Candidates {
		lexNorm := 0.0
		if maxLex > 0 {
			lexNorm = rawLex[i] / maxLex
		}
		sem := cosineSim(req.QueryEmbedding, c.Embedding)
		ageDays := math.Max(0, (nowMs-float64(c.UpdatedAt))/(1000*60*60*24))
		recency := math.Exp(-ageDays / 45.0)
		importance := c.Importance
		if importance < 0 {
			importance = 0
		}
		if importance > 1 {
			importance = 1
		}

		var score float64
		if len(req.QueryEmbedding) > 0 && len(c.Embedding) == len(req.QueryEmbedding) {
			score = sem*0.48 + lexNorm*0.32 + recency*0.10 + importance*0.10
		} else {
			score = lexNorm*0.72 + recency*0.15 + importance*0.13
		}
		if score > 0.02 || qLower == "" {
			results = append(results, RankResult{
				ID:       c.ID,
				Score:    math.Round(score*10000) / 10000,
				Lexical:  math.Round(lexNorm*10000) / 10000,
				Semantic: math.Round(sem*10000) / 10000,
				Recency:  math.Round(recency*10000) / 10000,
			})
		}
	}

	sort.Slice(results, func(i, j int) bool {
		return results[i].Score > results[j].Score
	})
	if len(results) > req.Limit {
		results = results[:req.Limit]
	}

	elapsed := float64(time.Since(start).Microseconds()) / 1000.0
	_ = json.NewEncoder(w).Encode(map[string]any{
		"engine":    "go",
		"results":   results,
		"elapsedMs": math.Round(elapsed*100) / 100,
	})
}

func (e *Engine) handleVaultIndex(w http.ResponseWriter, r *http.Request) {
	root := r.URL.Query().Get("dir")
	if root == "" {
		root = e.vaultDir
	}
	if root == "" {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "vault directory not specified"})
		return
	}
	absRoot, err := filepath.Abs(root)
	if err == nil {
		if resolved, rerr := filepath.EvalSymlinks(absRoot); rerr == nil {
			absRoot = resolved
		}
	}
	if err != nil {
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": "invalid vault directory"})
		return
	}
	info, err := os.Stat(absRoot)
	if err != nil || !info.IsDir() {
		_ = json.NewEncoder(w).Encode(VaultIndexResponse{
			Root:      absRoot,
			Count:     0,
			IndexedAt: time.Now().UnixMilli(),
			ElapsedMs: 0,
			Files:     []VaultFileEntry{},
		})
		return
	}

	start := time.Now()
	var paths []string
	_ = filepath.WalkDir(absRoot, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			name := d.Name()
			if strings.HasPrefix(name, ".") || name == "node_modules" {
				return filepath.SkipDir
			}
			return nil
		}
		// Never follow symlinks: a link inside the vault must not index
		// Markdown files elsewhere on disk.
		if d.Type()&fs.ModeSymlink != 0 {
			return nil
		}
		if strings.HasSuffix(strings.ToLower(d.Name()), ".md") {
			paths = append(paths, p)
		}
		return nil
	})

	// Parallel parse with bounded worker pool
	workerCount := runtime.NumCPU()
	if workerCount > 8 {
		workerCount = 8
	}
	if workerCount < 2 {
		workerCount = 2
	}
	jobs := make(chan string, len(paths))
	out := make(chan VaultFileEntry, len(paths))
	var wg sync.WaitGroup
	for i := 0; i < workerCount; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for p := range jobs {
				fi, err := os.Stat(p)
				if err != nil {
					continue
				}
				data, err := os.ReadFile(p)
				if err != nil {
					continue
				}
				text := string(data)
				rel, _ := filepath.Rel(absRoot, p)
				rel = filepath.ToSlash(rel)
				base := strings.TrimSuffix(filepath.Base(p), filepath.Ext(p))
				title := base
				for _, line := range strings.Split(text, "\n") {
					trimmed := strings.TrimSpace(line)
					if strings.HasPrefix(trimmed, "# ") {
						title = strings.TrimSpace(strings.TrimPrefix(trimmed, "# "))
						break
					}
				}
				linkSeen := map[string]struct{}{}
				var links []string
				for _, m := range wikiLinkRe.FindAllStringSubmatch(text, -1) {
					target := strings.TrimSpace(m[1])
					if target != "" {
						if _, ok := linkSeen[target]; !ok {
							linkSeen[target] = struct{}{}
							links = append(links, target)
						}
					}
				}
				tagSeen := map[string]struct{}{}
				var tags []string
				for _, m := range tagRe.FindAllStringSubmatch(text, -1) {
					tg := strings.ToLower(strings.TrimSpace(m[1]))
					if tg != "" {
						if _, ok := tagSeen[tg]; !ok {
							tagSeen[tg] = struct{}{}
							tags = append(tags, tg)
						}
					}
				}
				out <- VaultFileEntry{
					Path:      rel,
					Name:      base,
					Title:     title,
					Size:      fi.Size(),
					Modified:  fi.ModTime().UnixMilli(),
					WikiLinks: links,
					Tags:      tags,
				}
			}
		}()
	}
	for _, p := range paths {
		jobs <- p
	}
	close(jobs)
	wg.Wait()
	close(out)

	files := make([]VaultFileEntry, 0, len(paths))
	for entry := range out {
		files = append(files, entry)
	}
	sort.Slice(files, func(i, j int) bool {
		return files[i].Modified > files[j].Modified
	})

	elapsed := float64(time.Since(start).Microseconds()) / 1000.0
	resp := VaultIndexResponse{
		Root:      absRoot,
		Count:     len(files),
		IndexedAt: time.Now().UnixMilli(),
		ElapsedMs: math.Round(elapsed*100) / 100,
		Files:     files,
	}
	e.mu.Lock()
	e.lastIndex = &resp
	e.mu.Unlock()
	_ = json.NewEncoder(w).Encode(resp)
}

func (e *Engine) handleMetrics(w http.ResponseWriter, _ *http.Request) {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	e.mu.RLock()
	var indexedCount int
	var lastIndexAt int64
	if e.lastIndex != nil {
		indexedCount = e.lastIndex.Count
		lastIndexAt = e.lastIndex.IndexedAt
	}
	e.mu.RUnlock()
	_ = json.NewEncoder(w).Encode(map[string]any{
		"engine":       "sakura-go-engine",
		"goVersion":    runtime.Version(),
		"os":           runtime.GOOS,
		"arch":         runtime.GOARCH,
		"numCPU":       runtime.NumCPU(),
		"goroutines":   runtime.NumGoroutine(),
		"heapAllocMB":  math.Round((float64(ms.HeapAlloc)/1024/1024)*100) / 100,
		"sysMB":        math.Round((float64(ms.Sys)/1024/1024)*100) / 100,
		"gcRuns":       ms.NumGC,
		"uptimeSec":    math.Round(time.Since(e.startedAt).Seconds()*100) / 100,
		"indexedNotes": indexedCount,
		"lastIndexAt":  lastIndexAt,
	})
}

func main() {
	port := flag.Int("port", 4188, "Port to bind on 127.0.0.1")
	token := flag.String("token", os.Getenv("SAKURA_API_TOKEN"), "Shared session auth token")
	vaultDir := flag.String("vault", os.Getenv("SAKURA_VAULT_DIR"), "Default vault directory")
	flag.Parse()

	if strings.TrimSpace(*token) == "" {
		log.Fatalf("[sakura-go-engine] refusing to start without a session token (-token or SAKURA_API_TOKEN)")
	}

	engine := &Engine{
		startedAt: time.Now(),
		token:     *token,
		vaultDir:  *vaultDir,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/health", engine.authMiddleware(engine.handleHealth))
	mux.HandleFunc("/api/ping", engine.authMiddleware(engine.handlePing))
	mux.HandleFunc("/api/system/metrics", engine.authMiddleware(engine.handleMetrics))
	mux.HandleFunc("/api/search/rank", engine.authMiddleware(engine.handleRank))
	mux.HandleFunc("/api/vault/index", engine.authMiddleware(engine.handleVaultIndex))

	addr := fmt.Sprintf("127.0.0.1:%d", *port)
	srv := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		WriteTimeout:      30 * time.Second,
	}
	log.Printf("[sakura-go-engine] listening on http://%s (go=%s os=%s/%s)", addr, runtime.Version(), runtime.GOOS, runtime.GOARCH)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("[sakura-go-engine] server error: %v", err)
	}
}
