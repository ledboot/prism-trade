package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAuthTokenLifecycleAndHealthEndpoint(t *testing.T) {
	auth := NewAuthManager("unit-test-jwt-secret")
	tok, err := auth.IssueToken("user-123", "admin", "admin")
	if err != nil || tok == "" {
		t.Fatalf("issue token failed: %v", err)
	}
	sub, err := auth.ParseToken(tok)
	if err != nil || sub != "user-123" {
		t.Fatalf("parse token failed: sub=%s err=%v", sub, err)
	}

	srv := NewServer(nil, nil, auth, NewWSHub())
	handler := srv.Handler()

	req := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on health, got %d", rec.Code)
	}

	unauthReq := httptest.NewRequest(http.MethodGet, "/api/v1/accounts", nil)
	unauthRec := httptest.NewRecorder()
	handler.ServeHTTP(unauthRec, unauthReq)
	if unauthRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", unauthRec.Code)
	}
}
